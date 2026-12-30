/** Certificados con folio (`student_events` tipo `certificado`, sin interfaz). Usan el nombre legal del estudiante. */
import { siguienteFolio } from '../../../../backends/api-libro/src/tramites_rules';
import { areasFor } from './eventForm';
import { ownFields } from './horarios';
import { fechaLarga } from './libroCartas';
import { nombreLegal } from './libroRegistro';
import type { SessionUser } from './session';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export type TipoCertificado = 'alumno_regular' | 'asistencia';
export const TIPOS_CERTIFICADO: { value: TipoCertificado; label: string; titulo: string }[] = [
  { value: 'alumno_regular', label: 'Alumno regular', titulo: 'Certificado de alumno regular' },
  { value: 'asistencia', label: 'Asistencia', titulo: 'Certificado de asistencia' },
];
export const tituloCertificado = (tipo: string) => TIPOS_CERTIFICADO.find((t) => t.value === tipo)?.titulo ?? 'Certificado';
export const FINALIDADES = ['Presentar donde lo estime conveniente', 'Asignación familiar', 'Beca o beneficio', 'Pase escolar', 'Trámite de salud'];

export const datosCertificado = (e: Rec) => obj(e.details) as Record<string, string>;
export const esCertificado = (e: Rec) => e.kind === 'certificado';

export interface FormCertificado {
  tipo: TipoCertificado;
  finalidad: string;
  firmante: string;
  cargo: string;
}

/** Texto que se imprime. Queda guardado con el folio: si después cambia el curso o el nombre, lo emitido no cambia. */
export function textoCertificado(f: FormCertificado, d: { student: Rec; curso: string; year: number; asistencia?: number | null }): string {
  const run = s(d.student.rut) ? `, RUN ${s(d.student.rut)},` : '';
  const quien = `${nombreLegal(d.student)}${run} es estudiante regular de ${d.curso} de este establecimiento durante el año escolar ${d.year}`;
  const asistencia = f.tipo === 'asistencia' && typeof d.asistencia === 'number' ? ` y registra a la fecha una asistencia de ${String(d.asistencia).replace('.', ',')} %` : '';
  return `Se certifica que ${quien}${asistencia}.\n\nSe extiende el presente certificado a solicitud del apoderado, para: ${f.finalidad.trim().toLowerCase().replace(/\.$/, '')}.`;
}

export const lugarYFecha = (iso: string) => `Concepción, ${fechaLarga(iso)}`;

/** `ids`: los registros que ya se ven este año. El folio repetido lo rechaza el servidor y se toma el siguiente. */
export function opCertificado(ids: Iterable<string>, o: { student: Rec; date: string; texto: string; form: FormCertificado; user: Pick<SessionUser, 'id' | 'role' | 'perms'> }): MutateOp {
  const area = areasFor(o.user, 'student').find((a) => a === 'direccion' || a === 'utp') ?? 'utp';
  return {
    table: 'student_events',
    op: 'upsert',
    id: siguienteFolio(ids, Number(o.date.slice(0, 4))),
    expectedRev: 0,
    data: { student_id: o.student.id, course_id: s(o.student.course_id), date: o.date, area, kind: 'certificado', status: 'emitido', author_id: o.user.id, summary: '', details: { ...o.form, texto: o.texto } },
  };
}

export const opAnularCertificado = (e: Rec, motivo: string): MutateOp => ({ table: 'student_events', op: 'upsert', id: e.id, expectedRev: e.rev, data: { ...ownFields(e), status: 'anulado', anulado_motivo: motivo.trim() } });
