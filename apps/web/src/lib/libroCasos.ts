/**
 * Casos de convivencia (`cases`, docs/09 «Casos de convivencia»). Quién los ve y edita lo decide el servidor
 * (`case_rules.ts`); aquí se arma el caso, su número y sus vencimientos. Nada de un caso se envía a IA.
 */
import { ApiError } from './api';
import { feriadosDe, sumarMeses, terminoHabil } from './diasHabiles';
import { addDays, formatDate } from './dates';
import { anioEscolar } from './libroAsistencia';
import { configDe, plazosConvivencia, type PlazosConvivencia } from './libroConfig';
import type { MutateOp, Rec, SyncClient } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const objetos = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);
const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export const ETAPAS = [
  { value: 'recepcion', label: 'Recepción' },
  { value: 'investigacion', label: 'Investigación' },
  { value: 'resolucion', label: 'Resolución' },
  { value: 'seguimiento', label: 'Seguimiento' },
  { value: 'cerrado', label: 'Cerrado' },
  { value: 'anulado', label: 'Anulado' },
] as const;
export type Etapa = (typeof ETAPAS)[number]['value'];

export const MEDIOS = ['En persona', 'Correo electrónico', 'Teléfono', 'Carta o documento', 'Observación de un funcionario', 'Derivado por otra institución', 'Otro'].map((x) => ({ value: x, label: x }));
export const ROLES = [
  { value: 'involucrado', label: 'Involucrado' },
  { value: 'afectado', label: 'Afectado' },
  { value: 'denunciado', label: 'Denunciado' },
  { value: 'testigo', label: 'Testigo' },
];
export const TIPOS_MEDIDA = [
  { value: 'resguardo', label: 'De resguardo' },
  { value: 'suspension', label: 'Suspensión de resguardo' },
  { value: 'formativa', label: 'Formativa o de apoyo' },
  { value: 'reparatoria', label: 'Reparatoria' },
  { value: 'disciplinaria', label: 'Disciplinaria' },
];
export const etiqueta = (list: readonly { value: string; label: string }[], v: string) => list.find((x) => x.value === v)?.label ?? v;

export interface Participante {
  student_id: string;
  /** Curso al momento de agregarlo. */
  course_id: string;
  rol: string;
}
export interface Medida {
  id: string;
  tipo: string;
  texto: string;
  desde: string;
  hasta: string;
  terminada: boolean;
}
export interface Gestion {
  id: string;
  fecha: string;
  texto: string;
  por: string;
}
export interface PlazoPropio {
  id: string;
  texto: string;
  fecha: string;
  cumplido: boolean;
}

export interface DatosCaso {
  status: Etapa;
  /** Fecha en que se abrió. */
  date: string;
  /** Cómo y cuándo llegó: la denuncia se recibe por el medio que define el colegio, no por la plataforma. */
  recibido_el: string;
  recibido_por: string;
  informa: string;
  materia: string;
  relato: string;
  falta: string;
  /** Personas que no son estudiantes. */
  otros: string;
  responsible_id: string;
  shared_with: string[];
  participantes: Participante[];
  etapas: { etapa: string; fecha: string }[];
  medidas: Medida[];
  gestiones: Gestion[];
  plazos: PlazoPropio[];
  /** Registros del Libro (`student_events`) relacionados: se enlazan, no se copian. */
  vinculos: string[];
  resolucion: string;
  /** Caso del año anterior del que continúa. */
  viene_de: string;
}
export interface Caso extends DatosCaso {
  id: string;
  rev: number;
}

export function toCaso(r: Rec): Caso {
  const date = s(r.date);
  return {
    id: r.id,
    rev: r.rev,
    status: (s(r.status) || 'recepcion') as Etapa,
    date,
    recibido_el: s(r.recibido_el) || date,
    recibido_por: s(r.recibido_por),
    informa: s(r.informa),
    materia: s(r.materia),
    relato: s(r.relato),
    falta: s(r.falta),
    otros: s(r.otros),
    responsible_id: s(r.responsible_id),
    shared_with: textos(r.shared_with),
    participantes: objetos(r.participantes).map((p) => ({ student_id: s(p.student_id), course_id: s(p.course_id), rol: s(p.rol) || 'involucrado' })),
    etapas: objetos(r.etapas).map((e) => ({ etapa: s(e.etapa), fecha: s(e.fecha) })),
    medidas: objetos(r.medidas).map((m) => ({ id: s(m.id), tipo: s(m.tipo), texto: s(m.texto), desde: s(m.desde), hasta: s(m.hasta), terminada: m.terminada === true })),
    gestiones: objetos(r.gestiones).map((g) => ({ id: s(g.id), fecha: s(g.fecha), texto: s(g.texto), por: s(g.por) })),
    plazos: objetos(r.plazos).map((p) => ({ id: s(p.id), texto: s(p.texto), fecha: s(p.fecha), cumplido: p.cumplido === true })),
    vinculos: textos(r.vinculos),
    resolucion: s(r.resolucion),
    viene_de: s(r.viene_de),
  };
}

/** Lo que se guarda. `student_ids` y `course_ids` salen de los participantes: el servidor los usa para decidir el acceso. */
export function datosDe(c: DatosCaso): Record<string, unknown> {
  const { id: _id, rev: _rev, ...d } = c as Caso;
  const unicos = (l: string[]) => [...new Set(l.filter(Boolean))];
  return { ...d, student_ids: unicos(c.participantes.map((p) => p.student_id)), course_ids: unicos(c.participantes.map((p) => p.course_id)) };
}

/** Un caso cabe en una celda de la planilla (50.000 caracteres): se avisa antes de que el guardado falle. */
export const MAX_CASO = 40_000;
export const cabe = (c: DatosCaso) => JSON.stringify(datosDe(c)).length <= MAX_CASO;

export const anioDe = (id: string) => Number(id.slice(4, 8));
export const numeroDe = (id: string) => id.replace(/^cas_(\d{4})_(\d{4})$/, '$1-$2');
export const abierto = (c: Pick<DatosCaso, 'status'>) => c.status !== 'cerrado' && c.status !== 'anulado';

export function siguienteId(ids: string[], year: number): string {
  const n = Math.max(0, ...ids.filter((x) => anioDe(x) === year).map((x) => Number(x.slice(9)) || 0)) + 1;
  return `cas_${year}_${String(n).padStart(4, '0')}`;
}

/**
 * Guarda un caso nuevo con el siguiente número. Si ese número ya existe (otra persona guardó antes, o es de un curso que
 * esta persona no ve), el servidor lo rechaza y se prueba con el que sigue. Devuelve su id.
 */
export async function crearCaso(sync: Pick<SyncClient, 'mutate' | 'select'>, year: number, datos: DatosCaso): Promise<string> {
  const usados = sync.select('cases').map((r) => r.id);
  for (let i = 0; ; i++) {
    const id = siguienteId(usados, year);
    const op: MutateOp = { table: 'cases', op: 'upsert', id, expectedRev: 0, data: datosDe(datos) };
    try {
      await sync.mutate([op]);
      return id;
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'CONFLICT' || i >= 60) throw err;
      usados.push(id);
    }
  }
}

/** Cambia de etapa y deja la fecha. */
export const conEtapa = <T extends DatosCaso>(c: T, etapa: Etapa, fecha: string): T => (c.status === etapa ? c : { ...c, status: etapa, etapas: [...c.etapas, { etapa, fecha }] });

/** Copia para seguir en el libro del año nuevo. Los registros y archivos quedan en el caso de origen, que se consulta. */
export const continuar = (c: Caso): DatosCaso => ({ ...c, viene_de: c.id, vinculos: [] });

/* ---------- vencimientos ---------- */

export interface Reglas extends PlazosConvivencia {
  feriados: ReadonlySet<string>;
}
export function reglasCasos(config: Rec[], variables: Rec[], year: number): Reglas {
  return { ...plazosConvivencia(config), feriados: feriadosDe(anioEscolar(variables, year, configDe(config, 'calendario')).sinClases) };
}

export type EstadoPlazo = 'cumplido' | 'vencido' | 'pronto' | 'al_dia';
export interface Plazo {
  id: string;
  texto: string;
  detalle: string;
  vence: string;
  estado: EstadoPlazo;
}
/** Con cuántos días corridos se marca como próximo. */
export const DIAS_PRONTO = 7;

const estadoDe = (vence: string, cumplido: boolean, hoy: string): EstadoPlazo => (cumplido ? 'cumplido' : vence < hoy ? 'vencido' : vence <= addDays(hoy, DIAS_PRONTO) ? 'pronto' : 'al_dia');
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Vencimientos del caso, del más próximo al más lejano; los cumplidos, al final. */
export function plazosDe(c: DatosCaso, r: Reglas, hoy: string): Plazo[] {
  const cerrado = !abierto(c);
  const out: Plazo[] = [];
  const agrega = (id: string, texto: string, detalle: string, vence: string, cumplido: boolean) => out.push({ id, texto, detalle, vence, estado: estadoDe(vence, cumplido || cerrado, hoy) });
  // La investigación termina cuando el caso pasa a resolución o a una etapa posterior.
  const inicio = c.etapas.find((e) => e.etapa === 'investigacion')?.fecha;
  const desde = inicio || c.recibido_el || c.date;
  if (desde) agrega('investigacion', 'Terminar la investigación', `${plural(r.investigacion_meses, 'mes', 'meses')} desde ${inicio ? 'su inicio' : 'que se recibió'}, el ${formatDate(desde)}`, sumarMeses(desde, r.investigacion_meses), !['recepcion', 'investigacion'].includes(c.status));
  for (const m of c.medidas) {
    if (m.tipo === 'suspension' && m.desde) {
      const tope = terminoHabil(m.desde, r.suspension_dias, r.feriados);
      const excede = m.hasta > tope;
      agrega(m.id, excede ? 'Suspensión de resguardo sobre el máximo' : 'Termina la suspensión de resguardo', `Desde el ${formatDate(m.desde)}; máximo ${plural(r.suspension_dias, 'día hábil', 'días hábiles')}, hasta el ${formatDate(tope)}`, m.hasta && !excede ? m.hasta : tope, m.terminada);
    } else if (m.hasta) agrega(m.id, `Termina: ${m.texto}`, etiqueta(TIPOS_MEDIDA, m.tipo), m.hasta, m.terminada);
  }
  for (const p of c.plazos) agrega(p.id, p.texto, '', p.fecha, p.cumplido);
  return out.sort((a, b) => Number(a.estado === 'cumplido') - Number(b.estado === 'cumplido') || a.vence.localeCompare(b.vence));
}

export const proximoPlazo = (c: DatosCaso, r: Reglas, hoy: string): Plazo | undefined => plazosDe(c, r, hoy).find((p) => p.estado !== 'cumplido');
