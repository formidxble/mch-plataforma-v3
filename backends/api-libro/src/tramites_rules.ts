/**
 * Trámites con pantalla propia del Libro (docs/04): se guardan en el registro único, pero con reglas más estrictas.
 *
 * - `salida` (retiro durante la jornada): además de quien registra eventos, lo anota y corrige inspectoría
 *   (`libro.attendance_edit`), que no ve ningún otro registro del estudiante. No se elimina: se anula.
 * - `certificado`: lo emite `libro.edit_fichas`. El folio es parte del id (`sev_crt_<AAAA>_<NNNN>`), así no puede repetirse.
 *   Emitido no cambia; solo se anula.
 * - `informe_hogar`: comentario del informe a la familia, uno por estudiante y semestre (`sev_ih_<estudiante>_<s1|s2>`).
 * - `salida_pedagogica` (`course_events`): la pide quien registra en el curso; la aprueba o rechaza `libro.edit_fichas`. Si
 *   después de aprobada su autor cambia la fecha, el destino o el horario, vuelve a quedar solicitada.
 */
import { validation } from '../../shared/errors';
import { hasPerm, type SessionClaims } from '../../shared/jwt_auth';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import { clave, entero, fecha, ids, lista, objeto, opcion, RE, sinRepetir, texto, type Data } from '../../shared/validar';

const TRAMITES = new Set(['salida', 'certificado', 'informe_hogar', 'salida_pedagogica']);
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const FOLIO = /^sev_crt_(\d{4})_(\d{4})$/;
export const ESTADOS_SALIDA_PEDAGOGICA = ['borrador', 'solicitada', 'aprobada', 'rechazada', 'anulada'] as const;

const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const aprueba = (u: SessionClaims) => hasPerm(u, 'libro.edit_fichas');

/** Inspectoría toma la asistencia, pero no ve fichas ni registros: del Libro de incidencias solo recibe los retiros. */
export const soloRetiros = (u: SessionClaims) => hasPerm(u, 'libro.attendance_edit') && !hasPerm(u, 'libro.view_fichas') && !hasPerm(u, 'libro.quick_only');

/** `undefined`: no es un trámite y rige la regla general. `true`: autorizado en lo propio del trámite. */
export function tramiteAuthorize(u: SessionClaims, op: MutateOp, cur: HeadlessRecord | undefined): boolean | undefined {
  if (op.table !== 'student_events' && op.table !== 'course_events') return undefined;
  const kind = String((cur ?? op.data)?.kind ?? '');
  const next = String(op.data?.kind ?? kind);
  if (!TRAMITES.has(kind) && !TRAMITES.has(next)) return undefined;
  if (kind !== next || op.op === 'delete' || (op.expectedRev > 0 && !cur)) return false;
  if (cur && cur.rev === op.expectedRev && op.data && cur.student_id !== op.data.student_id) return false;
  switch (kind) {
    case 'salida':
      return hasPerm(u, 'libro.attendance_edit') || (aprueba(u) && hasPerm(u, 'libro.create_events'));
    case 'certificado':
      return aprueba(u);
    case 'informe_hogar':
      return hasPerm(u, 'libro.create_events') && !hasPerm(u, 'libro.quick_only') && (!cur || cur.author_id === u.sub || aprueba(u));
    default:
      return hasPerm(u, 'libro.course_events') && (!cur || cur.author_id === u.sub || aprueba(u));
  }
}

export function prepareTramite(u: SessionClaims, op: MutateOp, data: Data, cur: HeadlessRecord | undefined, year: number | undefined, now: string): Data | undefined {
  if (!TRAMITES.has(String(data.kind))) return undefined;
  const dia = fecha(data.date, 'date', true);
  if (year && !dia.startsWith(`${year}-`)) throw validation(`El libro de ${year} solo recibe registros de ${year}`, { field: 'date' });
  const d = objeto(data.details ?? {}, 'details');
  if (data.kind === 'salida_pedagogica') return salidaPedagogica(u, data, d, dia, cur, now);
  const base = {
    student_id: clave(data.student_id, 'student_id', RE.student),
    course_id: clave(data.course_id, 'course_id', RE.course),
    date: dia,
    area: data.area,
    kind: data.kind,
    author_id: data.author_id,
    confidentiality: 'normal',
    flags: {},
  };
  if (data.kind === 'salida') {
    const hora_salida = clave(d.hora_salida, 'hora_salida', HORA);
    const hora_regreso = clave(d.hora_regreso, 'hora_regreso', HORA, false);
    if (hora_regreso && hora_regreso < hora_salida) throw validation('La hora de regreso no puede ser anterior a la de salida', { field: 'hora_regreso' });
    const motivo = texto(d.motivo, 'motivo', 300, true);
    const details = {
      hora_salida,
      hora_regreso,
      motivo,
      retira_nombre: texto(d.retira_nombre, 'retira_nombre', 160, true),
      retira_relacion: texto(d.retira_relacion, 'retira_relacion', 80),
      autorizado: d.autorizado === true,
      documento: d.documento === true,
      observacion: texto(d.observacion, 'observacion', 500),
    };
    return { ...base, status: opcion(data.status, 'status', ['abierto', 'anulado'], 'abierto'), summary: motivo, details };
  }
  if (data.kind === 'certificado') {
    if (cur) {
      // Dos personas emitieron a la vez con el mismo folio: el motor responde CONFLICT y se toma el siguiente.
      if (cur.rev !== op.expectedRev) return data;
      if (cur.status === 'anulado') throw validation('El certificado está anulado', { field: 'status' });
      // Emitido no se corrige: se anula y se emite otro.
      return { ...cur, status: opcion(data.status, 'status', ['emitido', 'anulado']), anulado_motivo: texto(data.anulado_motivo, 'anulado_motivo', 300) };
    }
    const m = FOLIO.exec(op.id);
    if (!m || m[2] === '0000' || !dia.startsWith(`${m[1]}-`)) throw validation('El folio no corresponde al año', { id: op.id, field: 'id' });
    return {
      ...base,
      status: 'emitido',
      summary: '',
      details: {
        tipo: opcion(d.tipo, 'tipo', ['alumno_regular', 'asistencia']),
        folio: `${Number(m[2])}/${m[1]}`,
        finalidad: texto(d.finalidad, 'finalidad', 200, true),
        firmante: texto(d.firmante, 'firmante', 160),
        cargo: texto(d.cargo, 'cargo', 120),
        texto: texto(d.texto, 'texto', 2000, true),
      },
    };
  }
  const periodo = opcion(d.periodo, 'periodo', ['s1', 's2']);
  if (op.id !== `sev_ih_${base.student_id.slice(4)}_${periodo}`) throw validation('El id no corresponde al estudiante y semestre', { id: op.id, field: 'id' });
  return {
    ...base,
    status: opcion(data.status, 'status', ['borrador', 'listo'], 'borrador'),
    summary: texto(data.summary, 'summary', 2000),
    details: { periodo, fortalezas: texto(d.fortalezas, 'fortalezas', 1000), sugerencias: texto(d.sugerencias, 'sugerencias', 1000) },
  };
}

const NUCLEO = ['destino', 'hora_salida', 'hora_regreso'];

function salidaPedagogica(u: SessionClaims, data: Data, d: Data, date: string, cur: HeadlessRecord | undefined, now: string): Data {
  const hora_salida = clave(d.hora_salida, 'hora_salida', HORA);
  const hora_regreso = clave(d.hora_regreso, 'hora_regreso', HORA);
  if (hora_regreso <= hora_salida) throw validation('La hora de regreso debe ser posterior a la de salida', { field: 'hora_regreso' });
  const details: Data = {
    destino: texto(d.destino, 'destino', 200, true),
    hora_salida,
    hora_regreso,
    objetivo: texto(d.objetivo, 'objetivo', 1000),
    transporte: texto(d.transporte, 'transporte', 200),
    acompanantes: ids(d.acompanantes, 'acompanantes', RE.user, 20),
    apoderados: lista(d.apoderados, 'apoderados', 15).map((raw) => {
      const a = objeto(raw, 'apoderados');
      return { nombre: texto(a.nombre, 'nombre', 120, true), telefono: texto(a.telefono, 'telefono', 40) };
    }),
    /** Estudiantes con la autorización firmada en papel. */
    autorizados: ids(d.autorizados, 'autorizados', RE.student, 80),
    no_asisten: ids(d.no_asisten, 'no_asisten', RE.student, 80),
    adultos: d.adultos === undefined || d.adultos === '' ? 0 : entero(d.adultos, 'adultos', 0, 40),
  };
  sinRepetir([...(details.autorizados as string[]), ...(details.no_asisten as string[])], 'autorizados', 'Un estudiante no puede ir y no ir a la vez');
  let status: string = opcion(data.status, 'status', ESTADOS_SALIDA_PEDAGOGICA, 'borrador');
  const antes = (cur?.details ?? {}) as Data;
  let aprobacion = cur?.aprobacion ?? null;
  if (aprueba(u)) {
    if (status !== cur?.status) aprobacion = status === 'aprobada' || status === 'rechazada' ? { by: u.sub, at: now, nota: texto((data.aprobacion as Data | null)?.nota, 'nota', 500) } : null;
  } else {
    if ((status === 'aprobada' || status === 'rechazada') && cur?.status !== status) throw validation('La salida la aprueba UTP o Dirección', { field: 'status' });
    // Lo aprobado fue otra cosa: vuelve a revisión.
    if (cur?.status === 'aprobada' && status === 'aprobada' && (cur.date !== date || NUCLEO.some((f) => !igual(antes[f], details[f])))) status = 'solicitada';
    if (status !== cur?.status) aprobacion = null;
  }
  return {
    scope_type: 'course',
    scope_id: clave(data.course_id, 'course_id', RE.course),
    course_id: data.course_id,
    date,
    area: data.area,
    kind: data.kind,
    author_id: data.author_id,
    status,
    title: texto(data.title, 'title', 160, true),
    summary: texto(data.summary, 'summary', 2000),
    details,
    aprobacion,
  };
}

/** Folio siguiente según lo que el cliente ve; el id repetido lo rechaza el motor. Vive aquí para que ambos lados coincidan. */
export function siguienteFolio(existing: Iterable<string>, year: number): string {
  let max = 0;
  for (const id of existing) {
    const m = FOLIO.exec(id);
    if (m && Number(m[1]) === year) max = Math.max(max, Number(m[2]));
  }
  return `sev_crt_${year}_${String(max + 1).padStart(4, '0')}`;
}
