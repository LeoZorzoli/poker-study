import { describe, expect, it } from 'vitest';
import { decodeText, readHistoryFiles, unzip } from './files';

const enc = new TextEncoder();

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data.slice()])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Zip mínimo, como el que arma cualquier compresor (sin CRC: el lector no lo usa). */
async function makeZip(entries: { name: string; text: string; deflated?: boolean }[]) {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const raw = enc.encode(e.text);
    const data = e.deflated ? await deflate(raw) : raw;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(8, e.deflated ? 8 : 0, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, name.length, true);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(10, e.deflated ? 8 : 0, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, raw.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

describe('archivos', () => {
  it('abre un zip con archivos guardados y comprimidos, y saltea carpetas', async () => {
    const zip = await makeZip([
      { name: 'GG/', text: '' },
      { name: 'GG/mesa 1.txt', text: 'Poker Hand #1'.repeat(50), deflated: true },
      { name: 'GG/mesa 2.txt', text: 'Poker Hand #2' },
    ]);
    const files = await unzip(zip);
    expect(files.map((f) => [f.name, f.bytes.length])).toEqual([
      ['GG/mesa 1.txt', 650],
      ['GG/mesa 2.txt', 13],
    ]);
  });

  it('readHistoryFiles: abre los zip, lee los .txt y descarta el resto', async () => {
    const zip = await makeZip([
      { name: 'a.txt', text: 'mano a', deflated: true },
      { name: 'foto.png', text: 'x' },
    ]);
    const files = await readHistoryFiles([
      { name: 'historial.zip', bytes: zip },
      { name: 'b.TXT', bytes: enc.encode('mano b') },
      { name: 'notas.pdf', bytes: enc.encode('x') },
    ]);
    expect(files).toEqual([
      { name: 'a.txt', text: 'mano a' },
      { name: 'b.TXT', text: 'mano b' },
    ]);
  });

  it('zip dañado: mensaje claro', async () => {
    await expect(unzip(enc.encode('PK\x03\x04 nada más'))).rejects.toThrow('dañado o incompleto');
  });

  it('decodifica UTF-8 con BOM y UTF-16', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode('Hola')]))).toBe('Hola');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x48, 0, 0x6f, 0, 0x6c, 0, 0x61, 0]))).toBe(
      'Hola',
    );
  });
});
