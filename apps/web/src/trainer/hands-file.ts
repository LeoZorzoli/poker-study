import type { Hand } from './types';

/** Contenido de public/data/hands.json. */
export interface HandsFile {
  seed: number;
  total: number;
  hands: Hand[];
}

/** Descarga la base de manos generada en el build. */
export async function loadHands(
  url = `${import.meta.env.BASE_URL}data/hands.json`,
): Promise<Hand[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo cargar la base de manos (${res.status})`);
  const file = (await res.json()) as HandsFile;
  return file.hands;
}
