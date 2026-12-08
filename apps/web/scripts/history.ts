/**
 * Chequea historiales reales en tu compu: nada sale de ella y nada se escribe.
 *
 *   npm run history -w @poker-study/web -- check <carpeta|archivo> [nick]
 *
 * Lee los .txt/.zip, corre los chequeos de consistencia de cada mano y muestra un resumen.
 * Tus manos no se usan como fixtures: los del repo son inventados.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  heroNetBb,
  newRegistry,
  parseHistory,
  readHistoryFiles,
  verifyHand,
  type ParsedHand,
} from '../src/history';

function groupBy<T>(xs: readonly T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of xs) out.set(key(x), [...(out.get(key(x)) ?? []), x]);
  return out;
}

const [command, target, heroName] = process.argv.slice(2);
if (!target || command !== 'check') {
  console.error('Uso: history check <carpeta|archivo> [nick]');
  process.exit(1);
}

function list(path: string): string[] {
  return statSync(path).isDirectory()
    ? readdirSync(path)
        .sort()
        .map((f) => join(path, f))
    : [path];
}

const files = await readHistoryFiles(
  list(resolve(target)).map((p) => ({ name: basename(p), bytes: readFileSync(p) })),
);
const registry = newRegistry();
const opts = { registry, keepText: true, ...(heroName ? { heroName } : {}) };

const hands: ParsedHand[] = [];
const texts: string[] = [];
const errors = new Map<string, number>();
const skipped = new Map<string, number>();
for (const f of files) {
  const r = await parseHistory(f.text, opts);
  hands.push(...r.hands);
  texts.push(...r.texts);
  for (const e of r.errors) errors.set(e.reason, (errors.get(e.reason) ?? 0) + 1);
  for (const [k, v] of Object.entries(r.skipped)) skipped.set(k, (skipped.get(k) ?? 0) + v);
}

const problems = hands
  .map((h, i) => ({ id: h.id, issues: verifyHand(h, texts[i]) }))
  .filter((x) => x.issues.length);
const bySite = groupBy(hands, (h) => h.site);
const net = hands.reduce((a, h) => a + heroNetBb(h), 0);

console.log(`Archivos: ${files.length}`);
for (const [site, hs] of bySite) console.log(`Manos de ${site}: ${hs.length}`);
console.log(`Rivales distintos: ${registry.next - 1}`);
console.log(
  `Resultado de Hero: ${net.toFixed(1)} bb (${((net / hands.length) * 100).toFixed(1)} bb/100)`,
);
for (const [k, v] of skipped) console.log(`Salteadas: ${v} · ${k}`);
for (const [k, v] of errors) console.log(`Con error: ${v} · ${k}`);
console.log(`Chequeos de consistencia: ${hands.length - problems.length}/${hands.length} OK`);
for (const p of problems.slice(0, 10)) console.log(`  ${p.id}: ${p.issues.join('; ')}`);
process.exit(problems.length || errors.size ? 1 : 0);
