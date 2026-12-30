/** Apoyos PIE para la clase de hoy (sin interfaz): estrategias de los planes de aula que el servidor ya le entrega al docente. */
import { estudiantesDe } from './libroDocumentos';
import { estadoPlan, leerPlan, planDeAula, tipoPlan } from './libroPlanes';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export interface ApoyoClase {
  student: Rec;
  /** Qué hacer en la sala: estrategias y, del PACI, la adecuación de esa asignatura. Sin diagnóstico. */
  estrategias: string[];
}

export function apoyosDe(plans: Rec[], students: Rec[], courseId: string, asignatura = ''): ApoyoClase[] {
  const out: ApoyoClase[] = [];
  const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const materia = norm(asignatura).split(/[^a-z]+/).filter((w) => w.length > 3);
  for (const student of students.filter((x) => x.course_id === courseId)) {
    const estrategias = new Set<string>();
    for (const p of plans) {
      if (p.restricted === true || !planDeAula(tipoPlan(p)) || estadoPlan(p) !== 'vigente' || !estudiantesDe(p).includes(student.id)) continue;
      const d = leerPlan(p);
      if (s(d.details.adecuaciones_acceso)) estrategias.add(s(d.details.adecuaciones_acceso));
      for (const e of d.strategies) if (e.trim()) estrategias.add(e.trim());
      for (const a of d.asignaturas) {
        const n = norm(s(a.nombre));
        if (s(a.apoyo) && materia.some((w) => n.includes(w))) estrategias.add(s(a.apoyo));
      }
    }
    if (estrategias.size) out.push({ student, estrategias: [...estrategias] });
  }
  return out;
}
