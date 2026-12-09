/** "2026-12-08" → "08/12/2026". Compartido por Coach y Banca. */
export const formatDate = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
