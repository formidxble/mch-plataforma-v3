/**
 * Vista previa de la matrícula de un año (V3.1, docs/15A D1–D5): lee la exportación del proceso, la contrasta con lo que hay
 * en la plataforma y dice, por hoja y fila, qué pasaría. Lógica pura: no escribe, no usa red y no marca nada por su cuenta.
 *
 * No reutiliza el lector del SIGE ni el emparejamiento general (`emparejar`), que aceptan coincidencias por nombre: aquí solo
 * un RUN válido y único vincula una fila con una ficha. El resto queda como candidatos para que decida una persona.
 */
import type { Enrollment, EnrollmentStatus } from '../../../../backends/shared/enrollment';
import { clave, cursoEnTexto, fechaIso, norm, runFormato, runNorm, runValido, separarNombre, titulo, txt, type Celda, type HojaLeida } from './libroPlanillas';
import { estaActivo, nivelDe } from './pasoCurso';
import type { Rec } from './sync';

// ---------- Contrato ----------
export type { Enrollment, EnrollmentStatus };

export type ResultadoFila = 'alta' | 'actualizacion' | 'reincorporacion' | 'pendiente' | 'exclusion' | 'conflicto';

export interface DiferenciaCampo {
  /** Campo de la matrícula (`numero`) o ruta en la ficha (`contacto.titular.telefono`). */
  campo: string;
  actual: string;
  entrante: string;
  /** Siempre `false` al leer: lo cambia quien revisa. */
  aplicar: boolean;
  /** El origen trae la columna, pero vacía: se informa y nunca equivale a borrar. */
  origen_vacio?: true;
}

export interface FilaAnual {
  hoja: string;
  /** Fila del archivo, contada desde 1. */
  fila: number;
  anio: number;
  /** RUN normalizado; vacío si no hay o si lo que trae es un identificador provisorio. */
  run: string;
  /** IPE, pasaporte u otro identificador que no es RUN. */
  provisorio: string;
  nivel: string;
  letra: string;
  course_id: string;
  procedencia: string;
  estadoOriginal: string;
  status: EnrollmentStatus;
  numero: string;
  fecha_envio: string;
  fecha_matricula: string;
  fecha_ingreso: string;
  fecha_retiro: string;
  fecha_reincorporacion: string;
  modificacion: string;
  /** Ruta en la ficha → valor, solo con lo que el archivo trae escrito. */
  datos: Record<string, string>;
  /** Salud y observaciones, aparte: no van a la ficha general ni a `diferencias`. */
  salud: Record<string, string>;
  /** Fichas que podrían ser esta persona; las confirma alguien. */
  candidatos: string[];
  student_id: string;
  expectedStudentRev: number;
  /** Matrícula del año en la plataforma; vacío y revisión 0 si no existe. */
  id: string;
  expectedRev: number;
  diferencias: DiferenciaCampo[];
  /** Códigos de `MENSAJES` que impiden aplicar la fila. */
  conflictos: string[];
  /** Códigos de `MENSAJES` que conviene mirar, sin impedir nada. */
  advertencias: string[];
  /** Fila que la representa, si es una repetición sin diferencias. */
  duplicadaDe?: { hoja: string; fila: number };
  resultado: ResultadoFila;
  seleccionada: boolean;
}

export interface ResumenMatricula {
  total: number;
  porResultado: Record<ResultadoFila, number>;
  porEstado: Record<EnrollmentStatus, number>;
  /** Filas por nivel; `SIN_NIVEL` si no se reconoce. */
  porNivel: Record<string, number>;
  /** Filas por `course_id`; `SIN_CURSO` si falta asignarlo. */
  porCurso: Record<string, number>;
}

export interface VistaMatricula {
  anio: number;
  filas: FilaAnual[];
  resumen: ResumenMatricula;
  /** Estudiantes del año anterior o activos sin fila en este proceso ni matrícula resuelta en la plataforma. */
  continuidadPendiente: string[];
  /** Columnas que no se usaron, para detectar datos que se perderían. */
  columnasIgnoradas: { hoja: string; encabezado: string }[];
  /** Hojas con contenido y sin un encabezado reconocible. */
  hojasSinLeer: string[];
}

export const SIN_NIVEL = 'Sin nivel';
export const SIN_CURSO = 'Sin curso';

/** Texto para la pantalla de cada conflicto y advertencia. */
export const MENSAJES: Record<string, string> = {
  anio_distinto: 'La fila, su hoja o su encabezado corresponden a otro año',
  anio_ilegible: 'No se entiende el año de la fila',
  columnas_contradictorias: 'Dos columnas del mismo dato traen valores distintos en la fila',
  duplicado_complementario: 'Está repetida y cada fila trae datos que la otra no',
  duplicado_curso: 'Está repetida con distinto nivel o letra',
  duplicado_datos: 'Está repetida con datos distintos',
  duplicado_estado: 'Está repetida con distinto estado',
  duplicado_fecha_matricula: 'Está repetida con distinta fecha de matrícula',
  duplicado_fecha_retiro: 'Está repetida con distinta fecha de retiro',
  duplicado_modificacion: 'Está repetida con distinta fecha de modificación',
  duplicado_numero: 'Está repetida con distinto número de matrícula',
  duplicado_run: 'Está repetida con un RUN actual y uno anterior',
  estado_distinto: 'La plataforma tiene un estado más avanzado que el del archivo',
  estado_no_reconocido: 'No se reconoce el estado del archivo',
  fecha_ilegible: 'Hay una fecha que no se entiende',
  fecha_nacimiento_contradictoria: 'El RUN calza, pero la fecha de nacimiento es otra',
  homonimo: 'Hay una ficha con el mismo nombre y otro RUN',
  homonimo_en_archivo: 'Otra fila trae el mismo nombre con otro identificador',
  identidad_ambigua: 'El RUN y el identificador provisorio llevan a fichas distintas',
  identidad_incompatible: 'El RUN calza, pero el nombre es de otra persona',
  identificador_provisorio: 'Trae un identificador provisorio: hay que confirmar quién es',
  matriculas_multiples: 'La plataforma tiene más de una matrícula de este año',
  nivel_contradictorio: 'El nivel o la letra no coinciden entre columnas o con la hoja',
  nivel_no_reconocido: 'No se reconoce el nivel',
  numero_incompatible: 'La plataforma tiene otro número de matrícula para este año',
  numero_ocupado: 'El número de matrícula es de otra persona en la plataforma',
  numero_repetido: 'El número de matrícula se repite en el archivo con otra persona',
  reincorporacion_contradictoria: 'Figura retirada, pero tiene una reincorporación posterior',
  retiro_contradictorio: 'Tiene fecha de retiro, pero no figura como retirada',
  retiro_posterior: 'La plataforma registra un retiro posterior a esta matrícula',
  run_ambiguo: 'El RUN calza con más de una ficha',
  run_invalido: 'El RUN no es válido',
  sin_identidad: 'La fila no dice de quién es',
  sin_nivel: 'Está matriculada y no dice el nivel',
  sin_nombre: 'Falta el nombre o el apellido de un estudiante nuevo',
  sin_run: 'No trae RUN',
  correo_invalido: 'Hay un correo mal escrito, que no se leyó',
  curso_no_encontrado: 'No existe un curso con ese nivel y letra',
  duplicado_sin_diferencias: 'Repite otra fila sin aportar diferencias',
  formalizacion_previa: 'Aún no figura matriculada, pero trae número o fecha de matrícula',
  letra_no_reconocida: 'No se reconoce la letra del curso',
  run_anterior: 'El archivo usa un RUN anterior; se mantiene el actual',
  run_distinto: 'El identificador del archivo no es el de la ficha elegida: se mantiene el de la ficha',
  sin_estado: 'No trae estado: queda pendiente',
  sin_fecha_matricula: 'Está matriculada y no trae la fecha',
  sin_fecha_retiro: 'Está retirada y no trae la fecha',
  sin_numero: 'Está matriculada y no trae el número',
};

// ---------- Encabezados ----------

type Persona = 'est' | 'madre' | 'padre' | 'titular' | 'suplente' | 'emergencia' | 'autorizado';
interface Columna {
  quien: Persona;
  que: string;
  /** Orden de la persona («Autorizado 2»). */
  n: number;
  /** Año escrito en el encabezado («Nivel 2027»). */
  anio?: number;
}

const FECHAS = ['fecha_envio', 'fecha_matricula', 'fecha_ingreso', 'fecha_retiro', 'fecha_reincorporacion'] as const;

const F = '(?:fecha|fec|f)(?: y hora)?(?: de)?(?: la| su)? ';
const PROCESO: [RegExp, string][] = [
  [/^(?:ano|anio|periodo|proceso)(?: (?:de )?(?:matricula|escolar|academico|lectivo))?$/, 'anio'],
  [/^(?:curso|nivel|grado)(?: de)? (?:procedencia|origen|anterior|previo)$|^procedencia$/, 'procedencia'],
  [/^(?:colegio|establecimiento|escuela|liceo)(?: de)? (?:procedencia|origen|anterior)$/, 'colegio'],
  [/^(?:estado|situacion|status)(?: (?:de )?(?:la )?(?:ficha|matricula|proceso))?$/, 'estado'],
  [/^(?:n|no|nro|num|numero|folio)(?: de)?(?: la)? matricula$|^matricula(?: (?:n|no|nro|num|numero))?$|^mat (?:n|no|nro|num|numero)$/, 'numero'],
  [new RegExp(`^${F}(?:envio|enviad[ao])\\b|^enviad[ao](?: el| en)?$`), 'fecha_envio'],
  [new RegExp(`^${F}(?:matricula(?:cion)?|formalizacion)$`), 'fecha_matricula'],
  [new RegExp(`^${F}(?:reincorporacion|reingreso|reintegro)\\b`), 'fecha_reincorporacion'],
  [new RegExp(`^${F}(?:ingreso|incorporacion)(?: (?:al? )?(?:colegio|establecimiento|escuela|liceo|curso|estudiante|alumn[oa]))?$`), 'fecha_ingreso'],
  [new RegExp(`^${F}retiro(?: (?:de )?(?:la )?matricula)?$`), 'fecha_retiro'],
  [/^motivo(?: del?)? retiro$/, 'motivo_retiro'],
  [new RegExp(`^(?:${F})?(?:ultima )?(?:modificacion|actualizacion)$|^(?:modificad[ao]|actualizad[ao])(?: el| en)?$`), 'modificacion'],
  [/^(?:ipe|ipa|pasaporte)\b|^identificador(?: (?:provisorio|provisional|transitorio))?$|^(?:run|rut) (?:provisorio|provisional)$/, 'provisorio'],
];
const SALUD = /\b(?:salud|alergias?|medicamentos?|enfermedad(?:es)?|diagnosticos?|discapacidad|prevision|fonasa|isapre|sanguineo|medic[oa]s?|tratamientos?|vacunas?|consultorio|pie|nee|necesidades educativas|observacion(?:es)?|comentarios?)\b/;
/** Lo que restringe o niega un retiro jamás se lee como autorización: la columna queda a la vista como no usada. */
const NEGADO = /\bno\b|restric|prohib|cautelar/;
const RUIDO = /\b(?:est|estudiantes?|alumn[oa]s?|mad(?:re)?|pad(?:re)?|sup(?:lente)?|apo(?:derad[oa])?|titular|eme|emergencias?|aut|autorizad[oa]s?|personas?|contacto|retir(?:o|ar|an|a)|avisar|llamar|caso|para|que|en|del?|la|el|los|las|a|\d+)\b/g;
const DATO: [RegExp, string][] = [
  [/^es$/, 'es'],
  [/^(?:dv|digito)\b/, 'dv'],
  [/^(?:(?:numero|n|nro) )?(?:run|rut|r u [nt])\b/, 'run'],
  [/^(?:ap(?:ellido)? )?pat(?:erno)?$|^primer apellido$/, 'paterno'],
  [/^(?:ap(?:ellido)? )?mat(?:erno)?$|^segundo apellido$/, 'materno'],
  [/^(?:apellidos? (?:y )?nombres?|nombres? (?:y )?apellidos?|nombres? completos?|nomina)$/, 'completo'],
  [/^apellidos?$/, 'apellidos'],
  [/^nombres?$|^$/, 'nombre'],
  [/^(?:(?:fecha|fec|f) )?nac(?:imiento)?$/, 'nacimiento'],
  [/^(?:sexo|genero)$/, 'sexo'],
  [/^(?:direccion|domicilio)\b/, 'direccion'],
  [/^comuna\b/, 'comuna'],
  [/correo|e ?mail/, 'email'],
  [/celular|movil/, 'celular'],
  [/telefono|^fono/, 'telefono'],
  [/^(?:con quien )?(?:vive|convive)\b/, 'vive'],
  [/parentesco|relacion|vinculo/, 'parentesco'],
];
const SOLO_EST = new Set(['nacimiento', 'sexo', 'vive']);

/** Encabezado comparable: también los técnicos (`fechaMatricula`, `mad_telefono2`). */
const claveCab = (v: unknown): string => clave(txt(v).replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2'));

function columna(v: unknown): Columna | null {
  const k = claveCab(v);
  if (!k || k.length > 80) return null;
  const p = k.replace(/^(?:est|estudiante|alumn[oa]|ficha) (?=\S)/, '').replace(/ (?:del? )?(?:la |el )?(?:estudiante|alumn[oa]|ficha)$/, '');
  const nivel = /^(nivel|curso|grado|desc grado|letra|paralelo)(?: (?:de )?(?:matricula|asignad[oa]|curso))?(?: (?:ano )?(20\d\d))?$/.exec(p);
  if (nivel) return { quien: 'est', que: nivel[1] === 'curso' ? 'curso' : /^(?:letra|paralelo)$/.test(nivel[1]!) ? 'letra' : 'nivel', n: 1, ...(nivel[2] ? { anio: Number(nivel[2]) } : {}) };
  const proceso = PROCESO.find(([re]) => re.test(p));
  if (proceso) return { quien: 'est', que: proceso[1], n: 1 };
  if (SALUD.test(k)) return { quien: 'est', que: `salud:${k.replace(/ /g, '_')}`, n: 1 };
  if (NEGADO.test(k)) return null;
  if (/\b(?:clinica|hospital|colegio anterior|establecimiento anterior|escuela anterior|liceo anterior)\b/.test(k)) return null;
  const quien: Persona = /\b(?:eme|emergencias?)\b/.test(k) ? 'emergencia'
    : /\b(?:aut|autorizad[oa]s?|retiran?)\b/.test(k) ? 'autorizado'
    : /\bsup(?:lente)?\b/.test(k) ? 'suplente'
    : /\bmad(?:re)?\b/.test(k) ? 'madre'
    : /\bpad(?:re)?\b/.test(k) ? 'padre'
    : /\bapo(?:derad[oa])?\b|\btitular\b/.test(k) ? 'titular'
    : 'est';
  const r = k.replace(RUIDO, ' ').replace(/\s+/g, ' ').trim();
  if (!r && quien === 'est' && !/^(?:estudiante|alumn[oa])s?$/.test(k)) return null;
  const que = DATO.find(([re]) => re.test(r))?.[1];
  if (!que || (quien !== 'est' && SOLO_EST.has(que)) || (que === 'es' && quien !== 'titular')) return null;
  // «Parentesco» sin más es el del apoderado.
  if (quien === 'est' && que === 'parentesco') return { quien: 'titular', que, n: 1 };
  const n = Number(/\b(\d)\b/.exec(k)?.[1] ?? 1) || 1;
  if (quien === 'emergencia' || quien === 'autorizado') return { quien, que, n };
  return { quien, que: que === 'telefono' && n > 1 ? 'telefono2' : que, n: 1 };
}

const esIdentidad = (c: Columna | null): boolean => c?.quien === 'est' && ['run', 'provisorio', 'nombre', 'completo'].includes(c.que);

interface Cabecera {
  cols: (Columna | null)[];
  texto: string;
  /** Año del encabezado del nivel si no es el pedido. */
  anioOtro: number;
}

function cabecera(row: Celda[], anio: number, previa: Cabecera | null): Cabecera | null {
  const cols = row.map(columna);
  const texto = row.map(clave).join('|');
  const usadas = cols.filter(Boolean).length;
  if (usadas < 2 || !cols.some(esIdentidad) || row.some((c) => runValido(c))) return null;
  // Con una tabla ya abierta se exige más, para no tomar por encabezado una fila de datos.
  if (previa && previa.texto !== texto && usadas < 3) return null;
  const deNivel = (c: Columna | null): c is Columna => !!c && (c.que === 'nivel' || c.que === 'curso');
  const delAnio = cols.some((c) => deNivel(c) && (!c.anio || c.anio === anio));
  return {
    texto,
    anioOtro: delAnio ? 0 : (cols.find((c) => deNivel(c) && c.anio)?.anio ?? 0),
    cols: cols.map((c) => {
      if (!c?.anio || c.anio === anio || (!delAnio && deNivel(c))) return c;
      // «Curso 2026» junto a «Nivel 2027» es la procedencia; cualquier otro año sobra.
      return deNivel(c) && c.anio === anio - 1 ? { ...c, que: 'curso_previo' } : null;
    }),
  };
}

// ---------- Valores ----------

const celda = (v: unknown): Celda => (typeof v === 'number' ? v : /^(?:-+|n\/a|s\/[id]|sin (?:informacion|datos?)|null|undefined|0000-00-00)$/i.test(txt(v)) ? '' : txt(v));

/** Una fecha con su hora, si la trae; si no se entiende, el texto tal cual (solo sirve para contrastar). */
function instante(v: Celda): string {
  const dia = fechaIso(v);
  if (!dia) return txt(v);
  let min = -1;
  if (typeof v === 'number') min = Math.min(1439, Math.round((v % 1) * 1440)) || -1;
  const m = /\b(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(txt(v));
  if (typeof v === 'string' && m) {
    const h = Number(m[1]);
    min = ((/p\.? ?m/i.test(v) && h < 12 ? h + 12 : /a\.? ?m/i.test(v) && h === 12 ? 0 : h) * 60) + Number(m[2]);
  }
  return min < 0 ? dia : `${dia}T${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}${typeof v === 'string' && m?.[3] ? `:${m[3]}` : ''}`;
}

const ESTADO: Record<string, EnrollmentStatus> = {
  pendiente: 'pendiente', 'sin iniciar': 'pendiente', 'no iniciada': 'pendiente', 'no iniciado': 'pendiente', 'en proceso': 'pendiente', desbloqueada: 'pendiente', desbloqueado: 'pendiente',
  borrador: 'borrador', 'en borrador': 'borrador', incompleta: 'borrador', incompleto: 'borrador',
  enviada: 'enviada', enviado: 'enviada', 'enviada por la familia': 'enviada', 'enviada por familia': 'enviada', prematricula: 'enviada', prematriculada: 'enviada', prematriculado: 'enviada',
  matriculada: 'matriculada', matriculado: 'matriculada', formalizada: 'matriculada', formalizado: 'matriculada',
  retirada: 'retirada', retirado: 'retirada',
  anulada: 'anulada', anulado: 'anulada',
};
/** Un estado del archivo nunca hace retroceder al de la plataforma sin que alguien lo decida. */
const AVANCE: Record<EnrollmentStatus, number> = { pendiente: 0, borrador: 1, enviada: 2, matriculada: 3, retirada: 4, anulada: 5 };
const SEXO: Record<string, string> = { m: 'Masculino', masculino: 'Masculino', hombre: 'Masculino', f: 'Femenino', femenino: 'Femenino', mujer: 'Femenino' };

const nombreNivel = (n: number): string => (n === 0 ? 'Prekínder' : n === 1 ? 'Kínder' : n <= 9 ? `${n - 1}° Básico` : `${n - 9}° Medio`);
const claveNumero = (v: string): string => clave(v).replace(/ /g, '').replace(/^0+(?=\d)/, '');
const claveId = (v: unknown): string => txt(v).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^IP[AE](?=\d)/, '').replace(/^0+/, '');

/** Curso que nombra el título de una hoja o de un bloque; un rango («1° a 4° Básico») no es un curso. */
function grupoDe(v: unknown): { nivel: number; letra: string } | null {
  const k = clave(txt(v).replace(/\b20\d\d\b/g, ' '));
  if (/\b(?:al|y)\b|\ba (?:\d|i{1,3}\b|iv\b|primer|segund|tercer|cuart|quint|sext|septim|octav)/.test(k)) return null;
  return cursoEnTexto(k);
}

/** Años que menciona un texto, sin contar los de fechas completas («exportado el 15/12/2026»). */
const aniosDe = (v: unknown): number[] => [...clave(txt(v).replace(/\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}[/._-]\d{1,2}[/._-]\d{1,2}/g, ' ')).matchAll(/\b20\d\d\b/g)].map((m) => Number(m[0]));
const anioAjeno = (anios: number[], anio: number): number => (anios.length && !anios.includes(anio) ? anios[0]! : 0);

const CONECTOR = new Set(['de', 'del', 'la', 'las', 'los', 'san', 'santa', 'da']);
const palabras = (...v: unknown[]): string[] => [...new Set(v.flatMap((x) => clave(x).split(' ')).filter((w) => w.length > 1 && !CONECTOR.has(w)))].sort();
const contenida = (a: string[], b: string[]): boolean => a.every((w) => b.includes(w));

const leer = (r: unknown, ruta: string): unknown => ruta.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), r);

// ---------- Lectura de una fila ----------

/** Una fila con lo que se necesita para compararla y no se entrega. */
interface Leida {
  f: FilaAnual;
  conflictos: Set<string>;
  advertencias: Set<string>;
  /** Campos cuya columna existe en la hoja, tenga o no valor. */
  columnas: Set<string>;
  nombre: string[];
  /** El nombre venía en una sola celda: el corte entre nombres y apellidos es una suposición. */
  sinSeparar: boolean;
}

interface Contexto {
  hoja: string;
  cab: Cabecera;
  grupo: { nivel: number; letra: string } | null;
  /** Años ajenos que declaran el título o el nombre de la hoja. */
  aniosHoja: number[];
  anio: number;
  cursos: Rec[];
}

const CRITICAS_REPETIDAS = new Set([
  'estado', 'numero', 'fecha_envio', 'fecha_matricula', 'fecha_ingreso', 'fecha_retiro', 'fecha_reincorporacion',
  'nivel', 'curso', 'letra', 'run', 'provisorio', 'anio',
]);

function leerFila(row: Celda[], fila: number, c: Contexto): Leida {
  const conflictos = new Set<string>();
  const advertencias = new Set<string>();
  const columnas = new Set<string>();
  const datos: Record<string, string> = {};
  const salud: Record<string, string> = {};
  const indices = (quien: Persona, que: string, n = 1) => c.cab.cols.flatMap((x, i) => (x?.quien === quien && x.que === que && x.n === n ? [i] : []));
  const normCritica = (que: string, raw: Celda): string => {
    const s = txt(raw);
    if (!s) return '';
    if (que === 'numero') return claveNumero(s);
    if (que.startsWith('fecha_')) return fechaIso(raw) || clave(s);
    if (que === 'run') return runNorm(raw) || claveId(s);
    if (que === 'provisorio') return claveId(s);
    if (que === 'anio') return String(aniosDe(s)[0] ?? clave(s));
    return clave(s);
  };
  const v = (quien: Persona, que: string, n = 1): Celda => {
    const idxs = indices(quien, que, n);
    if (!idxs.length) return '';
    if (quien === 'est' && CRITICAS_REPETIDAS.has(que) && idxs.length > 1) {
      const noVacias = idxs.map((i) => ({ raw: celda(row[i]), k: normCritica(que, celda(row[i])) })).filter((x) => x.k);
      if (new Set(noVacias.map((x) => x.k)).size > 1) conflictos.add('columnas_contradictorias');
      if (noVacias.length) return noVacias.sort((a, b) => orden(a.k, b.k))[0]!.raw;
      return '';
    }
    return celda(row[idxs[0]!]);
  };
  const t = (quien: Persona, que: string, n = 1) => txt(v(quien, que, n));
  const hay = (quien: Persona, que: string, n = 1) => indices(quien, que, n).length > 0;
  const poner = (ruta: string, existe: boolean, valor: string) => {
    if (existe) columnas.add(ruta);
    if (valor) datos[ruta] = valor;
  };
  const fecha = (que: string): string => {
    const x = v('est', que);
    const iso = fechaIso(x);
    if (txt(x) && !iso) conflictos.add('fecha_ilegible');
    return iso;
  };
  const runDe = (quien: Persona, n = 1): string => {
    const r = t(quien, 'run', n);
    const conDv = `${r}-${t(quien, 'dv', n)}`;
    return r && t(quien, 'dv', n) && !r.includes('-') && (runValido(conDv) || !runValido(r)) ? conDv : r;
  };
  const correo = (x: string): string => {
    if (!x || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)) return x.toLowerCase();
    advertencias.add('correo_invalido');
    return '';
  };

  // Identidad
  const crudo = runDe('est');
  // Un IPE tiene forma y dígito de RUN, pero su cuerpo parte en los cien millones. Un pasaporte trae letras.
  const conForma = /^\d[\d.\s]*-?\s*[\dkK]$/.test(crudo);
  const comoRun = conForma && runNorm(crudo).length < 10 ? runNorm(crudo) : '';
  const provisorio = claveId(t('est', 'provisorio')) || (crudo && !comoRun ? claveId(crudo) : '');
  const unido = t('est', 'completo') || (t('est', 'paterno') || t('est', 'apellidos') ? '' : t('est', 'nombre'));
  const partes = unido ? separarNombre(unido)
    : t('est', 'apellidos') && !t('est', 'paterno') ? { ...separarNombre(`${t('est', 'apellidos')}, x`), nombres: t('est', 'nombre') }
    : { apellido_paterno: t('est', 'paterno'), apellido_materno: t('est', 'materno'), nombres: t('est', 'nombre') };
  const hayUnido = hay('est', 'completo') || (hay('est', 'nombre') && !hay('est', 'paterno') && !hay('est', 'apellidos'));
  poner('nombres', hayUnido || hay('est', 'nombre'), titulo(partes.nombres));
  poner('apellido_paterno', hayUnido || hay('est', 'paterno') || hay('est', 'apellidos'), titulo(partes.apellido_paterno));
  poner('apellido_materno', hayUnido || hay('est', 'materno') || hay('est', 'apellidos'), titulo(partes.apellido_materno));
  poner('fecha_nacimiento', hay('est', 'nacimiento'), fecha('nacimiento'));
  poner('sexo', hay('est', 'sexo'), SEXO[clave(t('est', 'sexo'))] ?? titulo(t('est', 'sexo')));
  const nombre = palabras(partes.nombres, partes.apellido_paterno, partes.apellido_materno);

  // Ficha
  poner('direccion', hay('est', 'direccion'), titulo(t('est', 'direccion')));
  poner('comuna', hay('est', 'comuna'), titulo(t('est', 'comuna')));
  poner('matricula.vive_con', hay('est', 'vive'), t('est', 'vive'));
  poner('matricula.motivo_retiro', hay('est', 'motivo_retiro'), t('est', 'motivo_retiro'));
  poner('colegio_procedencia', hay('est', 'colegio'), t('est', 'colegio'));
  const contacto = (base: string, quien: Persona, n = 1, parentesco = 'parentesco') => {
    const fonos = [...new Set(['celular', 'telefono', 'telefono2'].map((q) => t(quien, q, n)).filter(Boolean))];
    const hayFono = ['celular', 'telefono', 'telefono2'].filter((q) => hay(quien, q, n)).length;
    poner(`${base}.telefono`, hayFono > 0, fonos[0] ?? '');
    poner(`${base}.telefono2`, hayFono > 1, fonos[1] ?? '');
    poner(`${base}.email`, hay(quien, 'email', n), correo(t(quien, 'email', n)));
    if (quien === 'est') return;
    const nom = ['completo', 'nombre', 'paterno', 'materno', 'apellidos'];
    poner(`${base}.nombre`, nom.some((q) => hay(quien, q, n)), titulo(nom.map((q) => t(quien, q, n)).filter(Boolean).join(' ')));
    poner(`${base}.run`, hay(quien, 'run', n), runValido(runDe(quien, n)) ? runFormato(runDe(quien, n)) : runDe(quien, n));
    poner(`${base}.${parentesco}`, hay(quien, 'parentesco', n), titulo(t(quien, 'parentesco', n)));
    poner(`${base}.direccion`, hay(quien, 'direccion', n), titulo(t(quien, 'direccion', n)));
    poner(`${base}.comuna`, hay(quien, 'comuna', n), titulo(t(quien, 'comuna', n)));
  };
  contacto('contacto', 'est');
  contacto('contacto.madre', 'madre');
  contacto('contacto.padre', 'padre');
  // Si el archivo dice que el titular es la madre o el padre, vale su contacto; si no lo dice, no se supone.
  const es = [t('titular', 'es'), t('titular', 'nombre')].map(clave).find((x) => x === 'madre' || x === 'padre') as 'madre' | 'padre' | undefined;
  contacto('contacto.titular', 'titular');
  if (es) {
    // «Apoderado titular: Madre» no es un nombre.
    if (clave(datos['contacto.titular.nombre']) === es) delete datos['contacto.titular.nombre'];
    for (const k of ['nombre', 'run', 'telefono', 'telefono2', 'email', 'direccion', 'comuna']) {
      const suyo = datos[`contacto.${es}.${k}`];
      if (suyo && !datos[`contacto.titular.${k}`]) poner(`contacto.titular.${k}`, true, suyo);
    }
    poner('contacto.titular.parentesco', true, es === 'madre' ? 'Madre' : 'Padre');
  }
  contacto('contacto.suplente', 'suplente');
  for (const q of ['emergencia', 'autorizado'] as const) {
    for (const n of new Set(c.cab.cols.filter((x) => x?.quien === q).map((x) => x!.n))) {
      if (q === 'emergencia') contacto(`contacto.emergencia${n > 1 ? n : ''}`, q, n);
      else contacto(`retiro.autorizados.${n}`, q, n, 'relacion');
    }
  }
  const saludList = new Map<string, Set<string>>();
  c.cab.cols.forEach((x, i) => {
    const valor = txt(celda(row[i]));
    if (!x?.que.startsWith('salud:') || !valor) return;
    const key = x.que.slice(6);
    const set = saludList.get(key) ?? new Set<string>();
    set.add(valor);
    saludList.set(key, set);
  });
  for (const [k, vals] of saludList) salud[k] = [...vals].sort(orden).join(' | ');

  // Año
  const dicho = t('est', 'anio');
  const deFila = aniosDe(dicho)[0] ?? 0;
  if (dicho && !deFila) conflictos.add('anio_ilegible');
  const declarados = [deFila, c.cab.anioOtro, ...c.aniosHoja].filter(Boolean);
  if (declarados.some((a) => a !== c.anio)) conflictos.add('anio_distinto');

  // Nivel, letra y curso
  const textoNivel = t('est', 'nivel');
  const textoCurso = t('est', 'curso');
  const soloLetra = /^[a-z]$/.test(clave(textoCurso)) ? clave(textoCurso) : '';
  const leidos = [cursoEnTexto(textoNivel), cursoEnTexto(textoCurso)].filter((x) => x !== null);
  const niveles = [...leidos, ...(c.grupo ? [c.grupo] : [])];
  const q = niveles[0];
  const escrito = textoNivel || (soloLetra ? '' : textoCurso);
  if ((textoNivel && !cursoEnTexto(textoNivel)) || (textoCurso && !soloLetra && !cursoEnTexto(textoCurso))) conflictos.add('nivel_no_reconocido');
  const letraCol = /^(?:letra )?([a-z])$/.exec(clave(t('est', 'letra')))?.[1] ?? '';
  if (t('est', 'letra') && !letraCol) advertencias.add('letra_no_reconocida');
  const letras = [...new Set([letraCol, soloLetra, ...niveles.filter((x) => x.nivel === q?.nivel).map((x) => x.letra)].filter(Boolean))];
  if (new Set(niveles.map((x) => x.nivel)).size > 1 || letras.length > 1) conflictos.add('nivel_contradictorio');
  const nivel = escrito && !leidos.length ? escrito : q ? nombreNivel(q.nivel) : '';
  const letra = (letras[0] ?? '').toUpperCase();
  let course_id = '';
  if (q && !conflictos.has('nivel_contradictorio') && !conflictos.has('nivel_no_reconocido')) {
    const delNivel = c.cursos.filter((x) => nivelDe(x)?.nivel === q.nivel);
    const iguales = delNivel.filter((x) => nivelDe(x)!.letra.toUpperCase() === letra);
    // Sin letra solo calza con el curso único del nivel que tampoco la tiene.
    if (iguales.length === 1 && (letra || delNivel.length === 1)) course_id = iguales[0]!.id;
    else if (letra) advertencias.add('curso_no_encontrado');
  }

  const estadoOriginal = t('est', 'estado');
  const status = ESTADO[clave(estadoOriginal)] ?? 'pendiente';
  if (!estadoOriginal) advertencias.add('sin_estado');
  else if (!ESTADO[clave(estadoOriginal)]) conflictos.add('estado_no_reconocido');

  const f: FilaAnual = {
    hoja: c.hoja, fila, anio: declarados[0] ?? c.anio, run: comoRun, provisorio, nivel, letra, course_id,
    procedencia: t('est', 'procedencia') || t('est', 'curso_previo') || t('est', 'colegio'),
    estadoOriginal, status, numero: t('est', 'numero'),
    fecha_envio: fecha('fecha_envio'), fecha_matricula: fecha('fecha_matricula'), fecha_ingreso: fecha('fecha_ingreso'), fecha_retiro: fecha('fecha_retiro'), fecha_reincorporacion: fecha('fecha_reincorporacion'),
    modificacion: instante(v('est', 'modificacion')),
    datos, salud, candidatos: [], student_id: '', expectedStudentRev: 0, id: '', expectedRev: 0, diferencias: [], conflictos: [], advertencias: [], resultado: 'pendiente', seleccionada: false,
  };
  for (const k of [...FECHAS, 'numero', 'estado', 'modificacion', 'procedencia']) if (hay('est', k)) columnas.add(k);
  if (hay('est', 'curso_previo') || hay('est', 'colegio')) columnas.add('procedencia');
  if (hay('est', 'nivel') || hay('est', 'curso') || c.grupo) columnas.add('nivel').add('course_id');

  // Coherencia interna
  const volvio = !!f.fecha_reincorporacion && f.fecha_reincorporacion >= f.fecha_retiro;
  if (status === 'matriculada') {
    if (!nivel) conflictos.add('sin_nivel');
    if (!f.numero) advertencias.add('sin_numero');
    if (!f.fecha_matricula) advertencias.add('sin_fecha_matricula');
  } else if (AVANCE[status] < AVANCE.matriculada && (f.numero || f.fecha_matricula)) advertencias.add('formalizacion_previa');
  if (status === 'retirada' && !f.fecha_retiro) advertencias.add('sin_fecha_retiro');
  if (status === 'retirada' && volvio) conflictos.add('reincorporacion_contradictoria');
  if (AVANCE[status] <= AVANCE.matriculada && f.fecha_retiro && !volvio) conflictos.add('retiro_contradictorio');
  if (!comoRun && !provisorio && !nombre.length) conflictos.add('sin_identidad');

  return { f, conflictos, advertencias, columnas, nombre, sinSeparar: !!unido };
}

function leerHojas(hojas: HojaLeida[], anio: number, cursos: Rec[]): { filas: Leida[]; columnasIgnoradas: VistaMatricula['columnasIgnoradas']; hojasSinLeer: string[] } {
  const filas: Leida[] = [];
  const ignoradas = new Map<string, { hoja: string; encabezado: string }>();
  const hojasSinLeer: string[] = [];
  for (const h of hojas) {
    let cab: Cabecera | null = null;
    let grupo = grupoDe(h.name);
    const deNombre = anioAjeno(aniosDe(h.name), anio);
    let deTitulo = 0;
    h.rows.forEach((row, i) => {
      const escritas = row.map((x) => txt(celda(x))).filter(Boolean);
      if (!escritas.length) return;
      const nueva = cabecera(row, anio, cab);
      if (nueva) {
        cab = nueva;
        const vistas = new Set<string>();
        row.forEach((x, j) => {
          const enc = txt(x);
          if (!enc) return;
          const col = nueva.cols[j];
          if (!col) {
            ignoradas.set(`${h.name}\n${enc}`, { hoja: h.name, encabezado: enc });
            return;
          }
          if (col.que.startsWith('salud:') || (col.quien === 'est' && CRITICAS_REPETIDAS.has(col.que))) return;
          const sig = `${col.quien}|${col.que}|${col.n}`;
          if (vistas.has(sig)) ignoradas.set(`${h.name}\n${enc}`, { hoja: h.name, encabezado: enc });
          else vistas.add(sig);
        });
        return;
      }
      const linea = escritas.join(' ');
      if (!cab || escritas.length === 1 || /^(?:curso|nivel|grado)\s*:/i.test(linea)) {
        // Título de la hoja o del bloque que sigue: puede decir el curso y el año.
        const g = linea.length < 60 && !runValido(linea) ? grupoDe(linea) : null;
        const declara = /\b(?:ano|periodo|proceso|matricula|nivel|curso|admision)\b/.test(clave(linea));
        if (g) grupo = g;
        if (declara && aniosDe(linea).length) deTitulo = anioAjeno(aniosDe(linea), anio);
        const enIdentidad = !!cab && row.some((x, j) => txt(x) && esIdentidad((cab as Cabecera).cols[j] ?? null));
        if (!cab || g || declara || !enIdentidad) return;
      }
      if (/^(?:total|subtotal|promedio|cantidad)\b/.test(clave(escritas[0]))) return;
      filas.push(leerFila(row, i + 1, { hoja: h.name, cab: cab!, grupo, aniosHoja: [deNombre, deTitulo].filter(Boolean), anio, cursos }));
    });
    if (!cab && h.rows.some((r) => r.some((x) => txt(x)))) hojasSinLeer.push(h.name);
  }
  return { filas, columnasIgnoradas: [...ignoradas.values()].sort((a, b) => orden(a.hoja, b.hoja) || orden(a.encabezado, b.encabezado)), hojasSinLeer: hojasSinLeer.sort(orden) };
}

// ---------- Comparación ----------

/** Orden fijo, sin depender del idioma del navegador. */
const orden = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const porLugar = (a: Leida, b: Leida): number => orden(a.f.hoja, b.f.hoja) || a.f.fila - b.f.fila || orden(JSON.stringify(a.f), JSON.stringify(b.f));

const idsDe = (s: Rec): string[] => [s.rut_norm, s.rut, ...(Array.isArray(s.rutes_anteriores) ? s.rutes_anteriores : [])].map(claveId).filter(Boolean);
const nacimientoDistinto = (a: unknown, b: unknown): boolean => !!txt(a) && !!txt(b) && fechaIso(a) !== fechaIso(b);

interface Padron {
  estudiantes: { s: Rec; nombre: string[] }[];
  porId: Map<string, Rec[]>;
}

/** Vincula la fila solo por un RUN válido y único; lo demás deja candidatos y un conflicto. */
function vincular(l: Leida, p: Padron): Rec | undefined {
  const { f, conflictos } = l;
  if (conflictos.has('sin_identidad')) return undefined;
  const porProvisorio = f.provisorio ? (p.porId.get(f.provisorio) ?? []) : [];
  const porRun = f.run ? (p.porId.get(f.run) ?? []) : [];
  const valido = runValido(f.run);
  const candidatos = new Set([...porRun, ...porProvisorio].map((s) => s.id));
  let s: Rec | undefined;
  if (valido && porRun.length === 1 && porProvisorio.every((x) => x === porRun[0])) {
    s = porRun[0]!;
    candidatos.clear();
    const { datos } = f;
    const comparte = (...suyo: unknown[]) => !palabras(...suyo).length || palabras(...suyo).some((w) => l.nombre.includes(w));
    if ((datos.nombres && !comparte(s.nombres, s.nombre_social)) || ((datos.apellido_paterno || datos.apellido_materno) && !comparte(s.apellido_paterno, s.apellido_materno))) conflictos.add('identidad_incompatible');
    if (nacimientoDistinto(s.fecha_nacimiento, datos.fecha_nacimiento)) conflictos.add('fecha_nacimiento_contradictoria');
    if (conflictos.has('identidad_incompatible') || conflictos.has('fecha_nacimiento_contradictoria')) candidatos.add(s.id);
    if (runNorm(s.rut_norm ?? s.rut) !== f.run) l.advertencias.add('run_anterior');
  } else {
    if (valido && porRun.length > 1) conflictos.add('run_ambiguo');
    else if (valido && porRun.length) conflictos.add('identidad_ambigua');
    else if (valido && porProvisorio.length) conflictos.add('identificador_provisorio');
    else if (!valido) conflictos.add(f.run ? 'run_invalido' : f.provisorio ? 'identificador_provisorio' : 'sin_run');
    if (!porRun.length) {
      for (const x of p.estudiantes) {
        const iguales = l.nombre.length > 1 && x.nombre.join(' ') === l.nombre.join(' ');
        const [corto, largo] = x.nombre.length <= l.nombre.length ? [x.nombre, l.nombre] : [l.nombre, x.nombre];
        // Un nombre abreviado también se propone, salvo que la fecha de nacimiento lo descarte.
        if (!iguales && !(corto.length > 1 && contenida(corto, largo) && !nacimientoDistinto(x.s.fecha_nacimiento, f.datos.fecha_nacimiento))) continue;
        candidatos.add(x.s.id);
        if (valido) conflictos.add('homonimo');
      }
    }
    if (!f.datos.nombres || !f.datos.apellido_paterno) conflictos.add('sin_nombre');
  }
  f.candidatos = [...candidatos].sort(orden);
  if (s) {
    f.student_id = s.id;
    f.expectedStudentRev = s.rev;
  }
  return s;
}

/** Una persona ya dijo quién es: no se vuelve a dudar de la identidad, pero se avisa si el identificador es otro. */
function vincularElegida(l: Leida, s: Rec): void {
  const { f } = l;
  const suyos = idsDe(s);
  if ([f.run, f.provisorio].some((x) => x && !suyos.includes(claveId(x)))) l.advertencias.add('run_distinto');
  f.student_id = s.id;
  f.expectedStudentRev = s.rev;
}

const igual = (campo: string, a: string, b: string): boolean =>
  /telefono/.test(campo) ? a.replace(/\D/g, '').slice(-8) === b.replace(/\D/g, '').slice(-8)
  : /\.run$/.test(campo) ? runNorm(a) === runNorm(b)
  : campo === 'numero' ? claveNumero(a) === claveNumero(b)
  : campo === 'nivel' ? (cursoEnTexto(a)?.nivel ?? norm(a)) === (cursoEnTexto(b)?.nivel ?? norm(b))
  : norm(a) === norm(b);

function diferencias(l: Leida, s: Rec, m: Enrollment | undefined): DiferenciaCampo[] {
  const { f, columnas } = l;
  const out: DiferenciaCampo[] = [];
  const comparar = (campo: string, actual: string, entrante: string) => {
    if (igual(campo, actual, entrante)) return;
    out.push({ campo, actual, entrante, aplicar: false, ...(entrante ? {} : { origen_vacio: true as const }) });
  };
  if (m) {
    if (columnas.has('estado') && f.estadoOriginal) comparar('status', m.status, f.status);
    for (const k of ['numero', 'nivel', 'course_id', 'procedencia', ...FECHAS] as const) if (columnas.has(k)) comparar(k, txt(m[k]), f[k]);
  } else if (columnas.has('fecha_ingreso')) comparar('matricula.fecha_ingreso', txt(leer(s, 'matricula.fecha_ingreso')), f.fecha_ingreso);
  const mismoNombre = l.sinSeparar && l.nombre.join(' ') === palabras(s.nombres, s.apellido_paterno, s.apellido_materno).join(' ');
  for (const ruta of columnas) {
    if (ruta.startsWith('retiro.') || (FECHAS as readonly string[]).includes(ruta) || ['numero', 'estado', 'modificacion', 'nivel', 'course_id', 'procedencia'].includes(ruta)) continue;
    if (mismoNombre && /^(?:nombres|apellido_)/.test(ruta)) continue;
    comparar(ruta, txt(leer(s, ruta)), f.datos[ruta] ?? '');
  }
  // Las personas autorizadas son una lista sin orden: se compara quiénes son.
  if ([...columnas].some((r) => r.startsWith('retiro.autorizados.'))) {
    const suyos = leer(s, 'retiro.autorizados');
    const lista = (x: unknown[]) => [...new Set(x.map(txt).filter(Boolean))].sort((a, b) => orden(norm(a), norm(b))).join('; ');
    comparar('retiro.autorizados', lista(Array.isArray(suyos) ? suyos.map((x) => leer(x, 'nombre')) : []), lista(Object.entries(f.datos).filter(([k]) => /^retiro\.autorizados\.\d+\.nombre$/.test(k)).map(([, x]) => x)));
  }
  return out.sort((a, b) => orden(a.campo, b.campo));
}

/** Contrasta la fila con la matrícula del año y con el estado de la ficha. */
function contrastar(l: Leida, s: Rec, suyas: Enrollment[]): void {
  const { f, conflictos } = l;
  if (suyas.length > 1) conflictos.add('matriculas_multiples');
  const m = suyas.length === 1 ? suyas[0] : undefined;
  const volvio = (retiro: unknown) => !!f.fecha_reincorporacion && f.fecha_reincorporacion >= txt(retiro);
  if (m) {
    f.id = m.id;
    f.expectedRev = m.rev;
    if (f.numero && txt(m.numero) && !igual('numero', m.numero, f.numero)) conflictos.add('numero_incompatible');
    const reincorpora = m.status === 'retirada' && f.status === 'matriculada' && volvio(m.fecha_retiro);
    if (f.estadoOriginal && AVANCE[f.status] < AVANCE[m.status] && !reincorpora) conflictos.add('estado_distinto');
    // En la plataforma ya volvió después de ese retiro: el archivo está atrasado.
    if (f.status === 'retirada' && m.status === 'matriculada' && m.fecha_reincorporacion && m.fecha_reincorporacion >= f.fecha_retiro) conflictos.add('estado_distinto');
  }
  const retiro = txt(leer(s, 'matricula.fecha_retiro'));
  if (!estaActivo(s) && f.status === 'matriculada' && f.fecha_matricula && retiro > f.fecha_matricula && !volvio(retiro)) conflictos.add('retiro_posterior');
  f.diferencias = diferencias(l, s, m);
}

/** Lo que decide si dos filas de la misma persona dicen lo mismo. `undefined`: su hoja no trae la columna. */
function critico(l: Leida): Record<string, string | undefined> {
  const { f, columnas } = l;
  const si = (col: string, v: string) => (columnas.has(col) ? v : undefined);
  return {
    duplicado_run: f.run,
    duplicado_numero: si('numero', claveNumero(f.numero)),
    duplicado_estado: si('estado', clave(f.estadoOriginal)),
    duplicado_fecha_retiro: si('fecha_retiro', f.fecha_retiro),
    duplicado_fecha_matricula: si('fecha_matricula', f.fecha_matricula),
    duplicado_modificacion: si('modificacion', f.modificacion),
  };
}
function detalle({ f }: Leida): Record<string, string> {
  const { nivel, letra, course_id, procedencia, provisorio, fecha_envio, fecha_ingreso, fecha_reincorporacion } = f;
  return Object.fromEntries(Object.entries({ nivel, letra, course_id, procedencia, provisorio, fecha_envio, fecha_ingreso, fecha_reincorporacion, ...f.datos, ...Object.fromEntries(Object.entries(f.salud).map(([k, v]) => [`salud:${k}`, v])) }).filter(([, v]) => v).map(([k, v]) => [k, /telefono/.test(k) ? v.replace(/\D/g, '').slice(-8) : norm(v)]));
}

/**
 * Filas repetidas de una persona. Se miran todas antes de decidir: si una contiene lo que dicen las demás, la representa; si
 * hay cualquier discrepancia, todas quedan en conflicto. Nada depende de cuál venía primero.
 */
function resolverRepetidas(grupo: Leida[]): void {
  const datos = grupo.map((l) => ({ l, c: critico(l), d: detalle(l) }));
  const codigos = new Set<string>();
  for (const k of Object.keys(datos[0]!.c)) if (new Set(datos.map((x) => x.c[k]).filter((v) => v !== undefined)).size > 1) codigos.add(k);
  for (const k of new Set(datos.flatMap((x) => Object.keys(x.d)))) {
    if (new Set(datos.map((x) => x.d[k]).filter(Boolean)).size > 1) codigos.add(['nivel', 'letra', 'course_id'].includes(k) ? 'duplicado_curso' : 'duplicado_datos');
  }
  const contiene = (a: (typeof datos)[number], b: (typeof datos)[number]) =>
    Object.entries(b.c).every(([k, v]) => v === undefined || a.c[k] === v) && Object.entries(b.d).every(([k, v]) => a.d[k] === v);
  const principal = codigos.size ? undefined : datos.filter((a) => datos.every((b) => contiene(a, b))).sort((a, b) => porLugar(a.l, b.l))[0]?.l;
  if (!codigos.size && !principal) codigos.add('duplicado_complementario');
  for (const l of grupo) {
    for (const k of codigos) l.conflictos.add(k);
    if (principal && l !== principal) {
      // Lo que a esta copia le falta lo aporta la que la representa.
      for (const k of ['sin_nivel', 'sin_nombre']) l.conflictos.delete(k);
      l.advertencias.add('duplicado_sin_diferencias');
      l.f.duplicadaDe = { hoja: principal.f.hoja, fila: principal.f.fila };
    }
  }
}

const agrupar = <T>(lista: T[], por: (x: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const x of lista) {
    const k = por(x);
    if (k) out.set(k, [...(out.get(k) ?? []), x]);
  }
  return out;
};

function resultado({ f, conflictos }: Leida, s: Rec | undefined, m: Enrollment | undefined): ResultadoFila {
  if (conflictos.size) return 'conflicto';
  if (f.duplicadaDe || f.status === 'retirada' || f.status === 'anulada') return 'exclusion';
  if (f.status !== 'matriculada') return 'pendiente';
  if (!s) return 'alta';
  // Quien está en prematrícula aún no entra: completar su trámite no es una reincorporación.
  return (!estaActivo(s) && s.status !== 'prematricula') || m?.status === 'retirada' ? 'reincorporacion' : 'actualizacion';
}

function continuidad(filas: Leida[], anio: number, estudiantes: Rec[], matriculas: Enrollment[]): string[] {
  // Una fila de otro año, o cuya identidad está en duda, no confirma a nadie.
  const presentes = new Set(filas.filter((l) => !l.conflictos.has('anio_distinto') && !l.f.candidatos.length).map((l) => l.f.student_id));
  const delAnio = matriculas.filter((m) => m.anio === anio && m.status !== 'anulada');
  const enTramite = new Set(delAnio.filter((m) => AVANCE[m.status] < AVANCE.matriculada).map((m) => m.student_id));
  const resueltos = new Set(delAnio.filter((m) => m.status === 'matriculada' || m.status === 'retirada').map((m) => m.student_id));
  const fichas = new Map(estudiantes.map((s) => [s.id, s]));
  const esperados = new Set([...estudiantes.filter(estaActivo).map((s) => s.id), ...enTramite]);
  for (const m of matriculas) {
    const s = fichas.get(m.student_id);
    if (m.anio === anio - 1 && m.status === 'matriculada' && (!s || estaActivo(s))) esperados.add(m.student_id);
  }
  return [...esperados].filter((id) => !presentes.has(id) && !resueltos.has(id)).sort(orden);
}

function resumir(filas: FilaAnual[]): ResumenMatricula {
  const r: ResumenMatricula = {
    total: filas.length,
    porResultado: { alta: 0, actualizacion: 0, reincorporacion: 0, pendiente: 0, exclusion: 0, conflicto: 0 },
    porEstado: { pendiente: 0, borrador: 0, enviada: 0, matriculada: 0, retirada: 0, anulada: 0 },
    porNivel: {},
    porCurso: {},
  };
  for (const f of filas) {
    const nivel = f.nivel || SIN_NIVEL;
    const curso = f.course_id || SIN_CURSO;
    r.porResultado[f.resultado]++;
    r.porEstado[f.status]++;
    r.porNivel[nivel] = (r.porNivel[nivel] ?? 0) + 1;
    r.porCurso[curso] = (r.porCurso[curso] ?? 0) + 1;
  }
  return r;
}

/** Lugar de una fila en el archivo. */
export const claveFila = (f: { hoja: string; fila: number }): string => `${f.hoja}\n${f.fila}`;

/**
 * Vista previa de la matrícula de `anio`. `matriculas` trae las del año y del anterior; `cursos`, los del año de destino.
 * El resultado no depende del orden de las hojas ni de las filas, y ninguna fila sale seleccionada. `vinculos` (`claveFila` →
 * ficha) trae solo lo que una persona ya confirmó fila por fila.
 */
export function previsualizarMatricula(hojas: HojaLeida[], anio: number, estudiantes: Rec[], matriculas: Enrollment[] = [], cursos: Rec[] = [], vinculos: ReadonlyMap<string, string> = new Map()): VistaMatricula {
  const fichas = estudiantes.filter((s) => !s.deleted_at);
  const vigentes = matriculas.filter((m) => !m.deleted_at);
  const delAnio = vigentes.filter((m) => m.anio === anio && m.status !== 'anulada');
  const { filas, columnasIgnoradas, hojasSinLeer } = leerHojas(hojas, anio, cursos.filter((c) => !c.deleted_at && c.status !== 'inactivo'));
  filas.sort(porLugar);

  const porId = new Map<string, Rec[]>();
  for (const s of fichas) for (const k of new Set(idsDe(s))) porId.set(k, [...(porId.get(k) ?? []), s]);
  const padron: Padron = { porId, estudiantes: fichas.map((s) => ({ s, nombre: palabras(s.nombres, s.apellido_paterno, s.apellido_materno) })) };
  const suyas = agrupar(delAnio, (m) => m.student_id);
  const ficha = new Map<Leida, Rec>();
  for (const l of filas) {
    const elegida = vinculos.get(claveFila(l.f));
    const confirmada = elegida ? fichas.find((x) => x.id === elegida) : undefined;
    const s = confirmada ?? vincular(l, padron);
    if (!s) continue;
    if (confirmada) vincularElegida(l, confirmada);
    ficha.set(l, s);
    contrastar(l, s, suyas.get(s.id) ?? []);
  }

  // Entre filas del mismo proceso: las de otro año ya quedaron bloqueadas y no cuentan como repetidas.
  const proceso = filas.filter((l) => !l.conflictos.has('anio_distinto'));
  const persona = ({ f }: Leida) => (f.student_id ? `s:${f.student_id}` : f.run ? `r:${f.run}` : f.provisorio ? `p:${f.provisorio}` : '');
  const quienEs = (l: Leida) => persona(l) || `f:${l.f.hoja}|${l.f.fila}`;
  for (const g of agrupar(proceso, persona).values()) if (g.length > 1) resolverRepetidas(g);
  const ocupados = agrupar(delAnio, (m) => claveNumero(txt(m.numero)));
  for (const [numero, g] of agrupar(proceso, (l) => claveNumero(l.f.numero))) {
    const repetido = new Set(g.map(quienEs)).size > 1;
    for (const l of g) {
      if (repetido) l.conflictos.add('numero_repetido');
      if (ocupados.get(numero)?.some((m) => m.student_id !== l.f.student_id)) l.conflictos.add('numero_ocupado');
    }
  }
  for (const g of agrupar(proceso, (l) => (l.nombre.length > 1 ? l.nombre.join(' ') : '')).values()) {
    for (const l of g) {
      if (!l.f.student_id && g.some((o) => quienEs(o) !== quienEs(l) && !nacimientoDistinto(o.f.datos.fecha_nacimiento, l.f.datos.fecha_nacimiento))) l.conflictos.add('homonimo_en_archivo');
    }
  }

  for (const l of filas) {
    const s = ficha.get(l);
    l.f.resultado = resultado(l, s, s && suyas.get(s.id)?.[0]);
    l.f.conflictos = [...l.conflictos].sort(orden);
    l.f.advertencias = [...l.advertencias].sort(orden);
  }
  const salida = filas.map((l) => l.f);
  return { anio, filas: salida, resumen: resumir(salida), continuidadPendiente: continuidad(filas, anio, fichas, vigentes), columnasIgnoradas, hojasSinLeer };
}
