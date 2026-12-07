/** Etiqueta corta del build para el pie de página: "v0.1.0 · 3f9a1c2". */
export function buildLabel(version: string, commit: string): string {
  const short = /^[0-9a-f]{7,40}$/i.test(commit) ? commit.slice(0, 7) : commit;
  return `v${version} · ${short}`;
}
