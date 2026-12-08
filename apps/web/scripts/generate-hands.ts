/**
 * Genera la base de manos del entrenador en apps/web/public/data/hands.json.
 *
 *   npm run generate:hands -w @poker-study/web                  # 3000 manos, semilla por defecto
 *   npm run generate:hands -w @poker-study/web -- 300 42        # cantidad y semilla
 *   npm run generate:hands -w @poker-study/web -- --if-missing  # solo si no existe (lo usa `dev`)
 *
 * El archivo no se commitea: se genera en cada build. Es determinístico, así que la misma
 * semilla produce siempre la misma base.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SEED,
  DEFAULT_TOTAL,
  generateHands,
  generationStats,
} from '../src/practice/trainer/generator';
import type { HandsFile } from '../src/practice/trainer/hands-file';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../public/data/hands.json');

const args = process.argv.slice(2);
const ifMissing = args.includes('--if-missing');
const [totalArg, seedArg] = args.filter((a) => !a.startsWith('--'));
const total = totalArg ? Number.parseInt(totalArg, 10) : DEFAULT_TOTAL;
const seed = seedArg ? Number.parseInt(seedArg, 10) : DEFAULT_SEED;

if (ifMissing && existsSync(out)) {
  console.log(`hands.json ya existe (${out}). Para regenerarlo: npm run generate:hands`);
  process.exit(0);
}

const t0 = performance.now();
const hands = generateHands(total, seed);
const file: HandsFile = { seed, total: hands.length, hands };
const json = JSON.stringify(file);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, json);
const secs = ((performance.now() - t0) / 1000).toFixed(1);
console.log(
  `${hands.length} manos · semilla ${seed} · ${Math.round(json.length / 1024)} KB · ${secs} s`,
);
console.log(generationStats(hands));
