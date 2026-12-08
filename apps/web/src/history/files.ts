/**
 * Lectura de los archivos que sube el usuario: `.txt` sueltos o el `.zip` que descarga GG.
 *
 * El zip se lee a mano (directorio central + DecompressionStream del navegador), sin
 * dependencias: solo hacen falta los métodos "stored" y "deflate", que son los que usan todas
 * las salas.
 */

export interface HistoryFile {
  name: string;
  text: string;
}

/** Texto de un archivo, respetando el BOM de UTF-8 o UTF-16 si lo tiene. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  // TextDecoder ya saca el BOM de UTF-8.
  return new TextDecoder('utf-8').decode(bytes);
}

const u16 = (b: Uint8Array, at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
const u32 = (b: Uint8Array, at: number) => (u16(b, at) | (u16(b, at + 2) << 16)) >>> 0;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data.slice()])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export const isZip = (bytes: Uint8Array) => u32(bytes, 0) === 0x04034b50;

/** Archivos de un zip (sin carpetas). */
export async function unzip(bytes: Uint8Array): Promise<{ name: string; bytes: Uint8Array }[]> {
  // Fin del directorio central: está al final, antes de un comentario opcional.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (u32(bytes, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('El zip está dañado o incompleto.');
  const count = u16(bytes, eocd + 10);
  let at = u32(bytes, eocd + 16);
  if (at === 0xffffffff) throw new Error('El zip es demasiado grande (zip64).');

  const out: { name: string; bytes: Uint8Array }[] = [];
  for (let n = 0; n < count; n++) {
    if (u32(bytes, at) !== 0x02014b50) throw new Error('El zip está dañado.');
    const flags = u16(bytes, at + 8);
    const method = u16(bytes, at + 10);
    const size = u32(bytes, at + 20);
    const nameLen = u16(bytes, at + 28);
    const next = at + 46 + nameLen + u16(bytes, at + 30) + u16(bytes, at + 32);
    const local = u32(bytes, at + 42);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at = next;

    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error('El zip tiene contraseña.');
    if (size === 0xffffffff) throw new Error('El zip es demasiado grande (zip64).');
    const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    const data = bytes.subarray(start, start + size);
    if (method === 0) out.push({ name, bytes: data.slice() });
    else if (method === 8) out.push({ name, bytes: await inflate(data) });
    else throw new Error(`El zip usa una compresión no soportada (${method}).`);
  }
  return out;
}

/** Textos de historial de los archivos subidos: abre los zip y descarta lo que no sea texto. */
export async function readHistoryFiles(
  files: readonly { name: string; bytes: Uint8Array }[],
): Promise<HistoryFile[]> {
  const out: HistoryFile[] = [];
  for (const f of files) {
    if (isZip(f.bytes)) {
      out.push(...(await readHistoryFiles(await unzip(f.bytes))));
    } else if (/\.txt$/i.test(f.name)) {
      out.push({ name: f.name, text: decodeText(f.bytes) });
    }
  }
  return out;
}
