import { describe, expect, it } from 'vitest';
import {
  type AnswerRecord,
  type ProgressStats,
  replaceProgress,
  resetProgress,
} from '../trainer/progress';
import { parseProgressBackup, toProgressBackup } from './backup';

const A: AnswerRecord = [12, 1, 6, 'BTN', 2, 'rfi', 1_765_000_000_000];
/** Respuesta con la elección y el índice de la decisión (desde el backup v2). */
const B: AnswerRecord = [12, 1, 6, 'BTN', 0, 'rfi', A[6] + 500, 'check', 1];
const stats = (): ProgressStats => ({ ans: [A, B], hands: { 12: { c: 1, t: 1, ts: A[6] } } });

describe('backup del progreso', () => {
  it('se vuelve a importar igual', () => {
    const b = toProgressBackup(stats(), new Date('2026-12-08T12:00:00Z'));
    expect(b).toMatchObject({
      app: 'poker-study',
      kind: 'progress',
      v: 2,
      exportedAt: '2026-12-08T12:00:00.000Z',
    });
    expect(parseProgressBackup(JSON.stringify(b))).toEqual(stats());
  });

  it('descarta respuestas y manos inválidas, y ordena por fecha', () => {
    const later: AnswerRecord = [5, 0, 9, 'UTG', 0, 'vso', A[6] + 1000];
    const text = JSON.stringify({
      app: 'poker-study',
      kind: 'progress',
      v: 1,
      stats: {
        ans: [
          later,
          A,
          [1, 4, 6, 'BTN', 2, 'rfi', 1], // calle 4 no existe
          [1, 0, 7, 'BTN', 2, 'rfi', 1], // mesa de 7 no existe
          [1, 0, 6, 'XX', 2, 'rfi', 1], // posición inválida
          [1, 0, 6, 'BTN', 3, 'rfi', 1], // nota inválida
          [1, 0, 6, 'BTN', 2, 'rfi', 1, 'limp', 0], // opción inválida
          [1, 0, 6, 'BTN', 2, 'rfi', 1, 'fold', -1], // decisión inválida
          [1, 0, 6, 'BTN', 2, 'rfi', 1, 'fold'], // le falta la decisión
          'basura',
        ],
        hands: { 12: { c: 1, t: 1, ts: 1 }, 13: { c: 3, t: 2, ts: 1 }, abc: { c: 0, t: 1, ts: 1 } },
      },
    });
    expect(parseProgressBackup(text)).toEqual({
      ans: [A, later],
      hands: { 12: { c: 1, t: 1, ts: 1 } },
    });
  });

  it('errores con mensaje para mostrar', () => {
    expect(() => parseProgressBackup('no')).toThrow('no es un JSON válido');
    expect(() => parseProgressBackup('{"app":"poker-study","kind":"bankroll","v":2}')).toThrow(
      'pestaña Banca',
    );
    // El backup del prototipo traía "stats", pero sus ids apuntan a otra base de manos.
    expect(() =>
      parseProgressBackup('{"version":1,"bank":[],"stats":{"ans":[],"hands":{}}}'),
    ).toThrow('no es un backup de progreso');
    expect(() => parseProgressBackup('{"app":"poker-study","kind":"progress","v":3}')).toThrow(
      'versión más nueva',
    );
    expect(() => parseProgressBackup('{"app":"poker-study","kind":"progress","v":1}')).toThrow(
      'incompleto',
    );
  });
});

describe('reset e import en el lugar', () => {
  it('el entrenador y Progreso comparten el mismo objeto: se modifica, no se reemplaza', () => {
    const shared = stats();
    const ansRef = shared.ans;
    const handsRef = shared.hands;

    resetProgress(shared);
    expect(shared).toEqual({ ans: [], hands: {} });

    replaceProgress(shared, stats());
    expect(shared).toEqual(stats());
    expect(shared.ans).toBe(ansRef);
    expect(shared.hands).toBe(handsRef);
  });
});
