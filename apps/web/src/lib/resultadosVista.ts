import { normText } from './banco';
import { compareCursos } from './historialPlan';
import { UMBRAL_CRITICO, type DiaReport, type PrioridadOa, type SimceAnio, type SimceReport } from './informesMaterial';

export function ordenarDia(a: DiaReport, b: DiaReport) {
  return compareCursos(a.curso, b.curso) || a.letra.localeCompare(b.letra, 'es') || a.asignatura.localeCompare(b.asignatura, 'es');
}

export function correspondeDia(s: SimceReport, d: DiaReport) {
  if (s.curso !== d.curso) return false;
  const nombre = normText(s.asignatura);
  if (nombre === 'lectura') return ['lenguaje-y-comunicacion', 'lengua-y-literatura'].includes(d.asignatura);
  if (nombre.startsWith('historia')) return d.asignatura === 'historia-geografia-y-ciencias-sociales';
  return nombre.replace(/ +/g, '-') === d.asignatura;
}

export function mediana(valores: (number | null)[]) {
  const xs = valores.filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (!xs.length) return null;
  return (xs[Math.floor(xs.length / 2)]! + xs[Math.floor((xs.length - 1) / 2)]!) / 2;
}

export function resumenOa(filas: Pick<PrioridadOa, 'logro' | 'materiales'>[]) {
  const bajos = filas.filter((x) => x.logro < UMBRAL_CRITICO);
  return {
    promedio: filas.length ? filas.reduce((n, x) => n + x.logro, 0) / filas.length : null,
    criticos: bajos.length,
    sinMaterial: bajos.filter((x) => !x.materiales).length,
  };
}

export function metaValida(n: number) {
  return Number.isFinite(n) && n >= 5 && n <= 90 ? n : 30;
}

// La serie puede omitir años completos o repetir el año del informe.
export function serieSimce(s: SimceReport, informes: SimceReport[]) {
  const puntos = new Map<number, SimceAnio>();
  const pruebas = informes.filter((x) => x.curso === s.curso && x.asignatura === s.asignatura && x.anio <= s.anio).sort((a, b) => a.anio - b.anio);
  for (const r of pruebas) {
    for (const h of r.historia) if (h.anio >= 1900 && h.anio <= s.anio) puntos.set(h.anio, h);
    const previo = puntos.get(r.anio);
    puntos.set(r.anio, {
      anio: r.anio,
      puntaje: r.puntaje ?? previo?.puntaje ?? null,
      nacional: r.nacional ?? previo?.nacional ?? null,
      insuficiente: r.niveles?.insuficiente ?? previo?.insuficiente ?? null,
      elemental: r.niveles?.elemental ?? previo?.elemental ?? null,
      adecuado: r.niveles?.adecuado ?? previo?.adecuado ?? null,
      no_representativo: previo?.no_representativo ?? false,
    });
  }
  return [...puntos.values()].sort((a, b) => a.anio - b.anio);
}
