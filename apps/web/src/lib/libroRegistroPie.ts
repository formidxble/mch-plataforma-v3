/**
 * Registro de planificación y evaluación de actividades de curso PIE (sin interfaz). Reúne lo que ya está en los planes,
 * las atenciones y las reuniones para imprimirlo por curso y período; no guarda nada. Lo revisa y firma el equipo PIE.
 */
import { NIVELES_LOGRO, estadoPlan, leerPlan, planDeAula, TIPO_PLAN, tipoPlan } from './libroPlanes';
import { estudiantesDe } from './libroDocumentos';
import { anulado, nombreLegal, tipoDeEvento } from './libroRegistro';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const persona = (u: Rec | undefined) => `${s(u?.nombres)} ${s(u?.apellidos)}`.trim();

export interface FuentesPie {
  students: Rec[];
  users: Map<string, Rec>;
  course: Rec;
  plans: Rec[];
  events: Rec[];
  courseEvents: Rec[];
  blocks: Rec[];
}
export interface Periodo {
  desde: string;
  hasta: string;
}
export interface FilaApoyo {
  estudiante: string;
  plan: string;
  objetivo: string;
  estrategias: string[];
  apoyos: string;
  colaborativo: string;
}
export interface FilaFecha {
  fecha: string;
  estudiante: string;
  actividad: string;
  detalle: string;
  responsable: string;
}
export interface RegistroPie {
  equipo: { nombre: string; funcion: string }[];
  estudiantes: { nombre: string; run: string; plan: string }[];
  apoyos: FilaApoyo[];
  atenciones: FilaFecha[];
  familia: FilaFecha[];
  reuniones: FilaFecha[];
  avances: { fecha: string; estudiante: string; asignatura: string; nivel: string; observacion: string }[];
  /** Registros que existen pero cuyo contenido no puede ver quien imprime. */
  reservados: number;
  /** Lo que conviene completar antes de imprimir. */
  falta: string[];
}

export function registroPie(f: FuentesPie, p: Periodo): RegistroPie {
  const mios = f.students.filter((x) => x.course_id === f.course.id && obj(x.flags).pie === true).sort((a, b) => `${s(a.apellido_paterno)} ${s(a.apellido_materno)}`.localeCompare(`${s(b.apellido_paterno)} ${s(b.apellido_materno)}`, 'es'));
  const ids = new Set(mios.map((x) => x.id));
  const nombre = new Map(mios.map((x) => [x.id, nombreLegal(x)]));
  const enPeriodo = (fecha: string) => fecha >= p.desde && fecha <= p.hasta;
  const planes = f.plans.filter((x) => planDeAula(tipoPlan(x)) && estadoPlan(x) !== 'borrador' && estudiantesDe(x).some((id) => ids.has(id)));
  const visibles = planes.filter((x) => x.restricted !== true);
  const eventos = f.events.filter((e) => ids.has(s(e.student_id)) && !anulado(e) && enPeriodo(s(e.date))).sort((a, b) => s(a.date).localeCompare(s(b.date)));
  const deAula = eventos.filter((e) => e.area === 'pie' && tipoDeEvento(e) !== 'entrevista');
  const entrevistas = eventos.filter((e) => tipoDeEvento(e) === 'entrevista' && e.area === 'pie');
  const cursoPie = f.courseEvents.filter((e) => e.course_id === f.course.id && e.area === 'pie' && !anulado(e) && enPeriodo(s(e.date))).sort((a, b) => s(a.date).localeCompare(s(b.date)));
  const fila = (e: Rec): FilaFecha => ({ fecha: s(e.date), estudiante: nombre.get(s(e.student_id)) ?? '', actividad: s(obj(e.details).motivo) || s(e.title), detalle: s(e.summary) || s(obj(e.details).intervencion), responsable: persona(f.users.get(s(e.author_id))) });

  // Equipo de aula: jefatura, quienes hacen clases o apoyos en el curso según el horario y los responsables de los planes.
  const equipo = new Map<string, Set<string>>();
  const suma = (id: string, funcion: string) => id && f.users.has(id) && equipo.set(id, (equipo.get(id) ?? new Set<string>()).add(funcion));
  suma(s(f.course.profesor_jefe_id), 'Profesor(a) jefe');
  for (const b of f.blocks) if (b.course_id === f.course.id && b.user_id) if (['clase', 'codocencia', 'recurso', 'colaborativo'].includes(s(b.type))) suma(s(b.user_id), s(b.subject) || 'Apoyo PIE');
  for (const x of visibles) suma(s(x.responsible_id), `Responsable de ${TIPO_PLAN[tipoPlan(x)].corto}`);

  const apoyos = visibles.flatMap((x) => {
    const d = leerPlan(x);
    return estudiantesDe(x)
      .filter((id) => ids.has(id))
      .map((id) => ({ estudiante: nombre.get(id)!, plan: TIPO_PLAN[d.type].corto, objetivo: d.objective, estrategias: [...d.strategies, s(d.details.adecuaciones_acceso), ...d.asignaturas.map((a) => (s(a.apoyo) ? `${s(a.nombre)}: ${s(a.apoyo)}` : ''))].filter(Boolean), apoyos: s(d.details.apoyos_especializados), colaborativo: s(d.details.trabajo_colaborativo) }));
  });
  const avances = visibles.flatMap((x) =>
    leerPlan(x)
      .seguimiento.filter((g) => enPeriodo(g.fecha))
      .map((g) => ({ fecha: g.fecha, estudiante: nombre.get(estudiantesDe(x).find((id) => ids.has(id))!)!, asignatura: g.asignatura, nivel: NIVELES_LOGRO.find((n) => n.value === g.nivel)?.label ?? g.nivel, observacion: g.observacion })),
  );
  const planDe = (id: string) => [...new Set(planes.filter((x) => estudiantesDe(x).includes(id)).map((x) => TIPO_PLAN[tipoPlan(x)].corto))].join(' y ');
  const falta: string[] = [];
  const cuenta = (n: number, uno: string, varios: string) => n && falta.push(`${n} ${n === 1 ? uno : varios}`);
  cuenta(mios.filter((x) => !planDe(x.id)).length, 'estudiante sin PAI ni PACI', 'estudiantes sin PAI ni PACI');
  cuenta(apoyos.filter((a) => !a.estrategias.length).length, 'plan sin estrategias', 'planes sin estrategias');
  cuenta(mios.filter((x) => !deAula.some((e) => e.student_id === x.id)).length, 'estudiante sin apoyos anotados en el período', 'estudiantes sin apoyos anotados en el período');
  if (!cursoPie.length) falta.push('Sin reuniones del equipo de aula en el período');
  return {
    equipo: [...equipo.entries()].map(([id, l]) => ({ nombre: persona(f.users.get(id)), funcion: [...l].join(', ') })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    estudiantes: mios.map((x) => ({ nombre: nombre.get(x.id)!, run: s(x.rut), plan: planDe(x.id) })),
    apoyos: apoyos.sort((a, b) => a.estudiante.localeCompare(b.estudiante, 'es')),
    atenciones: deAula.filter((e) => e.restricted !== true).map(fila),
    familia: entrevistas.filter((e) => e.restricted !== true).map(fila),
    reuniones: cursoPie.map((e) => ({ ...fila(e), actividad: s(e.title) || 'Reunión' })),
    avances: avances.sort((a, b) => a.fecha.localeCompare(b.fecha)),
    reservados: planes.length - visibles.length + eventos.filter((e) => e.restricted === true && e.area === 'pie').length,
    falta,
  };
}
