const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** Minutos desde medianoche de «HH:MM» (o NaN). */
export function toMin(v: unknown): number {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(s(v).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

export const RE_HOURS = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/;
export const normalizarJornada = (v: unknown) =>
  s(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** ¿El horario cae en el tramo de la ausencia? (`completa`, `mañana`, `tarde` desde las 14:00, o «HH:MM-HH:MM»). */
export function inJornada(jornada: unknown, start: unknown, end?: unknown): boolean {
  const j = normalizarJornada(jornada);
  if (!j || j === 'completa' || j === 'ambas') return true;
  const m = RE_HOURS.exec(j);
  if (m) return toMin(start) < toMin(m[2]) && toMin(end ?? start) > toMin(m[1]);
  const morning = toMin(start) < 14 * 60;
  return j === 'manana' ? morning : j === 'tarde' ? !morning : true;
}

