/**
 * Contrato de la prematrícula familiar (V3.2, docs/15g-prematricula-familiar.md): lo que comparten API_CORE, Inspectoría y el
 * formulario de las familias. Lógica pura, sin datos del servidor.
 *
 * El acceso familiar está apagado mientras Dirección no resuelva D-06: solo existe si la propiedad
 * `PREMATRICULA_FAMILIAR_ANIO` nombra un año que hoy se puede matricular.
 */
export const PREMATRICULA_PROP = 'PREMATRICULA_FAMILIAR_ANIO';

/** Año con prematrícula familiar habilitada, o `null`. Cualquier valor que no sea ese año exacto la deja apagada. */
export function anioPrematricula(valor: string | null, anioActivo: number): number | null {
  if (!valor || !/^\d{4}$/.test(valor)) return null;
  const anio = Number(valor);
  return anio === anioActivo || anio === anioActivo + 1 ? anio : null;
}

// ───────────── Código de invitación ─────────────

/** Sin I, L, O ni U: se puede dictar o copiar de un papel. */
export const ALFABETO_CODIGO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 25 símbolos de 5 bits: 5 ubican la invitación y 20 (100 bits) la acreditan. */
export const LARGO_CODIGO = 25;
export const LARGO_LOCALIZADOR = 5;

/** Código sin separadores y con las confusiones habituales resueltas; `null` si no tiene la forma esperada. */
export function normalizarCodigo(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 80) return null;
  const c = v.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return c.length === LARGO_CODIGO && [...c].every((x) => ALFABETO_CODIGO.includes(x)) ? c : null;
}

export const mostrarCodigo = (codigo: string): string => codigo.match(/.{1,5}/g)?.join('-') ?? '';

// ───────────── Declaración ─────────────

export interface PersonaDeclarada {
  nombre?: string;
  run?: string;
  parentesco?: string;
  telefono?: string;
  telefono2?: string;
  correo?: string;
  direccion?: string;
  comuna?: string;
}

/** Lo único que una familia puede declarar. Son las mismas claves de `enrollment_forms.datos` que edita Inspectoría. */
export interface DatosFamilia {
  vive_con?: string;
  domicilio?: { direccion?: string; comuna?: string };
  contacto_estudiante?: { telefono?: string; correo?: string };
  apoderado_titular?: PersonaDeclarada;
  apoderado_suplente?: PersonaDeclarada;
  madre?: PersonaDeclarada;
  padre?: PersonaDeclarada;
  contactos_emergencia?: { nombre?: string; parentesco?: string; telefono?: string }[];
  autorizados_retiro?: { nombre?: string; parentesco?: string; run?: string; telefono?: string }[];
}

const PERSONA = { nombre: 120, run: 40, parentesco: 60, telefono: 40, telefono2: 40, correo: 120, direccion: 240, comuna: 80 };
const BREVE = { nombre: 120, parentesco: 60, telefono: 40 };

/** Largo máximo de cada campo. Una clave que no esté aquí se rechaza. */
export const CAMPOS_FAMILIA = {
  textos: { vive_con: 120 },
  objetos: {
    domicilio: { direccion: 240, comuna: 80 },
    contacto_estudiante: { telefono: 40, correo: 120 },
    apoderado_titular: PERSONA,
    apoderado_suplente: PERSONA,
    madre: PERSONA,
    padre: PERSONA,
  },
  listas: {
    contactos_emergencia: { max: 5, campos: BREVE },
    autorizados_retiro: { max: 10, campos: { ...BREVE, run: 40 } },
  },
} as const;

export const CLAVES_FAMILIA: readonly string[] = [...Object.keys(CAMPOS_FAMILIA.textos), ...Object.keys(CAMPOS_FAMILIA.objetos), ...Object.keys(CAMPOS_FAMILIA.listas)];

export interface Compromiso {
  codigo: string;
  label: string;
  obligatorio: boolean;
}

export const compromisos = (anio: number): Compromiso[] => [
  { codigo: `reglamento_interno_${anio}`, label: `Conozco y acepto el reglamento interno ${anio}`, obligatorio: true },
  { codigo: `compromiso_apoderado_${anio}`, label: `Compromiso del apoderado ${anio}: asistencia, puntualidad y reuniones`, obligatorio: true },
  { codigo: 'uso_imagen_institucional', label: 'Autorizo el uso de imagen en actividades institucionales', obligatorio: false },
];

/** Lo que falta para enviar, en palabras de la familia. Un borrador se guarda aunque falte todo. */
export function faltaParaEnviar(d: DatosFamilia, aceptaciones: readonly string[], anio: number): string[] {
  const vacio = (v: string | undefined) => !v?.trim();
  return [
    ...(vacio(d.domicilio?.direccion) ? ['Dirección del estudiante'] : []),
    ...(vacio(d.domicilio?.comuna) ? ['Comuna del estudiante'] : []),
    ...(vacio(d.apoderado_titular?.nombre) ? ['Nombre del apoderado titular'] : []),
    ...(vacio(d.apoderado_titular?.parentesco) ? ['Parentesco del apoderado titular'] : []),
    ...(vacio(d.apoderado_titular?.telefono) ? ['Teléfono del apoderado titular'] : []),
    ...(d.contactos_emergencia?.some((c) => !vacio(c.nombre) && !vacio(c.telefono)) ? [] : ['Un contacto de emergencia con nombre y teléfono']),
    ...compromisos(anio)
      .filter((c) => c.obligatorio && !aceptaciones.includes(c.codigo))
      .map((c) => `Aceptar: ${c.label}`),
  ];
}

// ───────────── Operaciones ─────────────

export const ESTADOS_DECLARACION = ['borrador', 'enviada', 'devuelta', 'aceptada'] as const;
/** `enviada` y `aceptada` no se editan. Sobre una `devuelta`, la familia trabaja en una versión nueva. */
export type EstadoDeclaracion = (typeof ESTADOS_DECLARACION)[number];

/** Lo que recibe la familia. No incluye identificadores internos, RUN, curso, nivel, número ni quién revisó. */
export interface VistaFamilia {
  anio: number;
  /** Nombre y primera letra del apellido: lo justo para saber de quién es el formulario. */
  estudiante: string;
  vence: number;
  estado: EstadoDeclaracion | 'nueva';
  editable: boolean;
  /** Revisión que se envía como `expectedRev` al guardar (0 si todavía no hay nada guardado). */
  rev: number;
  datos: DatosFamilia;
  aceptaciones: string[];
  /** Mensaje de Inspectoría al devolver. */
  mensaje?: string;
  enviada_at?: number;
}

/** `family.save` y `family.submit`. `family.open` solo lleva `codigo`. */
export interface EnvioFamilia {
  codigo: string;
  requestId: string;
  expectedRev: number;
  datos: DatosFamilia;
  aceptaciones: string[];
}

export interface ResultadoFamilia {
  rev: number;
  estado: EstadoDeclaracion;
}

export type EstadoInvitacion = 'activa' | 'vencida' | 'revocada' | 'bloqueada';

export interface ResumenDeclaracion {
  id: string;
  rev: number;
  version: number;
  estado: EstadoDeclaracion;
  enviada_at?: number;
  mensaje?: string;
}

/** Última invitación de un estudiante en el año y cómo va su declaración (`enrollment.inviteList`, sin contenido). */
export interface ResumenInvitacion {
  id: string;
  rev: number;
  student_id: string;
  estado: EstadoInvitacion;
  vence: number;
  creada_at: number;
  creada_por: string;
  declaracion?: ResumenDeclaracion;
}

export interface DeclaracionFamiliar extends ResumenDeclaracion {
  student_id: string;
  anio: number;
  datos: DatosFamilia;
  aceptaciones: string[];
  revisiones: { decision: 'aceptar' | 'devolver'; fecha: number; actor: string; requestId: string; mensaje?: string }[];
}

export const DIAS_INVITACION = { porDefecto: 14, max: 45 } as const;
