/**
 * Formato Excel para cargar las horas del equipo PIE: se baja con las personas y horas actuales, se completa y se sube
 * el mismo archivo. Una fila por persona y una columna por curso. Sin interfaz, para poder probarlo.
 *
 * - «Profesoras PIE»: horas pedagógicas → asignaciones `pie` de un solo curso (igual que en la vista PIE).
 * - «Profesionales PIE» (fonoaudiología, psicología…): horas cronológicas → `pie_prof`, `cargo` y `pie_cursos` de su
 *   ficha. No son asignaciones: no usan la tabla 65/35 ni suman como horas de aula.
 */
import { contractTotal, fmtN, hoursOf } from './dotacion';
import { horasProfPie, pieLoads, pieRow, pieTotals, profesionalesPie, type PieRow, type PlanConfig } from './mantenimiento';
import type { MutateOp, Rec } from './sync';
import { colName, type CeldaConEstilo, type Sheet } from './xlsx';
import type { HojaLeida } from './xlsxLeer';

export const HOJA_PROFESORAS = 'Profesoras PIE';
export const HOJA_PROFESIONALES = 'Profesionales PIE';
export const FUNCIONES_PIE = ['Fonoaudiólogo/a', 'Psicólogo/a', 'Terapeuta ocupacional', 'Psicopedagogo/a', 'Kinesiólogo/a', 'Trabajador/a social', 'Asistente diferencial'];
const FILAS_VACIAS = 15;
/** Primera fila de personas (desde 0): título, instrucción, tres filas de resumen y encabezado. */
const INICIO = 6;

export interface PieCtx {
  plan: PlanConfig;
  teachers: Rec[];
  assignments: Rec[];
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => Number(v) || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;
const cursosDe = (a: Rec): string[] => (Array.isArray(a.cursos) ? (a.cursos as string[]) : []);
const norm = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const palabras = (s: unknown) => norm(s).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(Boolean);
/** Clave de un nombre sin importar tildes, mayúsculas ni el orden de nombres y apellidos. */
const clave = (s: unknown) => palabras(s).sort().join(' ');
const nombreDe = (t: Rec) => str(t.nombre) || str(t.codigo) || t.id;

/** Apoyos de una profesora en un curso, sin los que comparten varios cursos (esos se editan en «Asignación»). */
const apoyos = (assignments: Rec[], docente: string, curso: string) => assignments.filter((a) => a.asignatura === 'pie' && str(a.docente_id) === docente && cursosDe(a).length === 1 && cursosDe(a)[0] === curso);
const suma = (xs: Rec[]) => xs.reduce((s, a) => s + num(a.horas), 0);
const horasEn = (t: Rec | null, curso: string, prof: boolean, assignments: Rec[]) => (!t ? 0 : prof ? horasProfPie(t, curso) : suma(apoyos(assignments, t.id, curso)));

/* ───────────────────────── Bajar ───────────────────────── */

function hoja(name: string, prof: boolean, anio: number, cursos: PieRow[], personas: Rec[], assignments: Rec[]): Sheet {
  const fijas = [
    { t: 'ID', w: 5 },
    { t: 'Nombre', w: 36 },
    ...(prof ? [{ t: 'Función', w: 22 }] : []),
    { t: 'Contrato PIE titular', w: 10 },
    { t: 'Contrato PIE contrata', w: 10 },
    { t: 'Total horas', w: 8 },
  ];
  const nF = fijas.length;
  const ini = INICIO + 1;
  const fin = INICIO + personas.length + FILAS_VACIAS;
  const gris = (v?: string | number, f?: string): CeldaConEstilo => ({ v, f, s: 'calculado' });
  const relleno = Array.from({ length: nF - 2 }, () => gris());
  const resumen = cursos.map((c, i) => {
    const col = colName(nF + i);
    const puestas = personas.reduce((s, t) => s + horasEn(t, c.curso.id, prof, assignments), 0);
    // Los apoyos que comparten varios cursos no van en las celdas, pero cuentan como horas puestas.
    const extra = prof ? 0 : suma(c.asigs.filter((a) => str(a.docente_id) && cursosDe(a).length > 1));
    const req = r2(prof ? c.prof : c.ped);
    return { req: gris(req), puestas: gris(r2(puestas + extra), `SUM(${col}${ini}:${col}${fin})${extra ? `+${extra}` : ''}`), faltan: gris(r2(req - puestas - extra), `${col}3-${col}4`) };
  });
  const filas = Array.from({ length: personas.length + FILAS_VACIAS }, (_, i): CeldaConEstilo[] => {
    const t = personas[i] ?? null;
    const h = t ? hoursOf(t) : null;
    const horas = cursos.map((c) => horasEn(t, c.curso.id, prof, assignments));
    const n = ini + i;
    return [
      { v: t?.id },
      { v: t ? nombreDe(t) : undefined, s: 'dato' },
      ...(prof ? [{ v: t ? str(t.cargo) : undefined, s: 'dato' as const }] : []),
      { v: h?.pie_tit || undefined, s: 'entrada' },
      { v: h?.pie_cta || undefined, s: 'entrada' },
      gris(r2(horas.reduce((a, b) => a + b, 0)), cursos.length ? `SUM(${colName(nF)}${n}:${colName(nF + cursos.length - 1)}${n})` : undefined),
      ...horas.map((v): CeldaConEstilo => ({ v: v || undefined, s: 'entrada' })),
    ];
  });
  return {
    name,
    rows: [
      ['', { v: `${prof ? 'PROFESIONALES PIE' : 'PROFESORAS PIE'} ${anio}`, s: 'titulo' }],
      ['', { v: `Escriba las horas ${prof ? 'cronológicas' : 'pedagógicas'} en las celdas amarillas y suba este mismo archivo.`, s: 'nota' }],
      ['', gris('Horas requeridas'), ...relleno, ...resumen.map((x) => x.req)],
      ['', gris('Horas puestas'), ...relleno, ...resumen.map((x) => x.puestas)],
      ['', gris('Faltan (negativo: sobran)'), ...relleno, ...resumen.map((x) => x.faltan)],
      [...fijas.map((f) => f.t), ...cursos.map((c) => c.curso.nombre)].map((v): CeldaConEstilo => ({ v, s: 'cabeza' })),
      ...filas,
    ],
    anchos: [...fijas.map((f) => f.w), ...cursos.map(() => 10.5)],
    ocultas: [0],
    fijar: { filas: INICIO, columnas: nF },
    reglas: [
      { rango: `${colName(nF - 3)}${ini}:${colName(nF - 2)}${fin}`, max: 44 },
      ...(cursos.length ? [{ rango: `${colName(nF)}${ini}:${colName(nF + cursos.length - 1)}${fin}`, max: 44 }] : []),
      ...(prof ? [{ rango: `C${ini}:C${fin}`, lista: FUNCIONES_PIE }] : []),
    ],
  };
}

/** Hojas del formato; vacío si ningún curso tiene PIE. */
export function hojasFormatoPie({ plan, teachers, assignments }: PieCtx): Sheet[] {
  const cursos = pieTotals(plan, assignments, teachers).rows.filter((r) => r.activo || r.asignadas || r.profAsig);
  if (!cursos.length) return [];
  const existentes = new Set(teachers.map((t) => t.id));
  const profesoras = pieLoads(plan, teachers, assignments)
    .map((l) => l.teacher)
    .filter((t) => existentes.has(t.id) && t.pie_prof !== true);
  return [
    hoja(HOJA_PROFESORAS, false, plan.anio, cursos, profesoras, assignments),
    hoja(HOJA_PROFESIONALES, true, plan.anio, cursos, profesionalesPie(teachers), assignments),
    {
      name: 'Instrucciones',
      anchos: [120],
      rows: [
        ['Cómo usar este formato'],
        [`1. En «${HOJA_PROFESORAS}» escriba las horas PEDAGÓGICAS de apoyo de cada profesora en cada curso.`],
        [`2. En «${HOJA_PROFESIONALES}» escriba las horas CRONOLÓGICAS de cada profesional (fonoaudiología, psicología…) y su función.`],
        ['3. Para agregar una persona, escriba su nombre completo en una fila vacía.'],
        ['4. Guarde el archivo y súbalo en PIE → «Subir formato». Antes de guardar verá la lista de cambios.'],
        ['Curso en blanco = sin horas en ese curso: si borra una hora que ya estaba, se quita al subir.'],
        ['Contrato en blanco = no cambia. Para dejarlo en cero, escriba 0.'],
        ['Si borra la fila de una persona, sus horas NO cambian. Para quitarlas, deje la fila y borre las horas.'],
        ['Si alguien está en la hoja equivocada, borre su nombre y sus horas ahí y escríbalos en la otra hoja.'],
        ['No cambie los nombres de los cursos en el encabezado. Las celdas grises se calculan solas.'],
      ],
    },
  ];
}

/* ───────────────────────── Subir ───────────────────────── */

export interface PersonaPie {
  /** Registro existente; `null` si es una persona nueva. */
  teacher: Rec | null;
  nombre: string;
  prof: boolean;
  /** Horas leídas por curso (solo las columnas y celdas válidas). */
  horas: Record<string, number>;
  pie_tit?: number;
  pie_cta?: number;
  cargo?: string;
  cambia: boolean;
  /** Qué cambia, en palabras, para revisarlo antes de guardar. */
  cambios: string[];
}
export interface FormatoLeido {
  personas: PersonaPie[];
  avisos: string[];
}

/** Horas de una celda: `''` si está vacía, `null` si no es un número entre 0 y 44. */
function leerHoras(v: unknown): number | '' | null {
  const t = String(v ?? '').trim().replace(',', '.');
  if (!t) return '';
  const n = Number(t);
  return /^\d+(\.\d+)?$/.test(t) && n <= 44 ? r2(n) : null;
}

/** Persona de una fila: su registro, `null` si es nueva o `undefined` si no se puede decidir. */
function reconocer(id: string, nombre: string, fila: string, teachers: Rec[], avisos: string[]): Rec | null | undefined {
  const mias = palabras(nombre);
  const porId = id ? teachers.find((t) => t.id === id) : undefined;
  // El ID vale si el nombre sigue siendo el de esa persona (admite correcciones menores).
  if (porId && (clave(nombreDe(porId)) === clave(nombre) || mias.filter((w) => palabras(nombreDe(porId)).includes(w)).length >= 2)) return porId;
  const iguales = teachers.filter((t) => clave(t.nombre) === clave(nombre) || (str(t.codigo) && norm(t.codigo) === norm(nombre)));
  if (iguales.length === 1) return iguales[0]!;
  if (iguales.length > 1) {
    avisos.push(`${fila}: hay ${iguales.length} personas llamadas «${nombre}»; no se leyó. Diferencie los nombres en Docentes y carga.`);
    return undefined;
  }
  // Nombre abreviado: todas las palabras de uno (mínimo 3) están en el otro y calza con una sola persona.
  const contiene = (x: string[], y: string[]) => y.length >= 3 && y.every((w) => x.includes(w));
  const abreviadas = teachers.filter((t) => contiene(palabras(t.nombre), mias) || contiene(mias, palabras(t.nombre)));
  if (abreviadas.length === 1) {
    avisos.push(`«${nombre}» se tomó como ${nombreDe(abreviadas[0]!)}. Si no es la misma persona, cancele.`);
    return abreviadas[0]!;
  }
  const parecidas = teachers.filter((t) => mias.filter((w) => w.length > 2 && palabras(t.nombre).includes(w)).length >= 2);
  if (parecidas.length) avisos.push(`${nombre} se agregará como persona nueva, pero se parece a ${parecidas.slice(0, 3).map(nombreDe).join(', ')}. Si es la misma, cancele y escriba el nombre igual.`);
  return null;
}

/** Lee el archivo y arma los cambios, sin guardar nada. Lanza un error si no es el formato. */
export function leerFormatoPie(hojas: HojaLeida[], { plan, teachers, assignments }: PieCtx): FormatoLeido {
  const avisos: string[] = [];
  const personas: PersonaPie[] = [];
  const vistas = new Map<string, string>();
  let leidas = 0;
  let otroAnio = false;
  for (const [name, prof] of [[HOJA_PROFESORAS, false], [HOJA_PROFESIONALES, true]] as const) {
    const rows = hojas.find((h) => norm(h.name) === norm(name))?.rows;
    if (!rows) continue;
    leidas++;
    const hr = rows.findIndex((r) => r.some((v) => norm(v) === 'nombre') && r.some((v) => norm(v) === 'total horas'));
    if (hr < 0) throw new Error(`La hoja «${name}» no tiene el encabezado del formato. Baje el formato de nuevo.`);
    const anio = rows.slice(0, hr).flat().map((v) => /PIE (\d{4})$/.exec(String(v).trim())?.[1]).find(Boolean);
    if (anio && Number(anio) !== plan.anio && !otroAnio) {
      otroAnio = true;
      avisos.push(`El archivo es del año ${anio} y usted está trabajando en ${plan.anio}. Revise antes de guardar.`);
    }
    const head = rows[hr]!.map(norm);
    const col = { id: head.indexOf('id'), nombre: head.indexOf('nombre'), cargo: head.indexOf('funcion'), tit: head.indexOf('contrato pie titular'), cta: head.indexOf('contrato pie contrata') };
    const cols: { i: number; id: string; nombre: string }[] = [];
    for (let i = head.indexOf('total horas') + 1; i < head.length; i++) {
      if (!head[i]) continue;
      const c = plan.cursos.find((x) => norm(x.nombre) === head[i]);
      if (!c) avisos.push(`${name}: no existe el curso «${rows[hr]![i]}»; esa columna no se leyó.`);
      else if (cols.some((x) => x.id === c.id)) avisos.push(`${name}: el curso «${c.nombre}» está en dos columnas; se usó la primera.`);
      else cols.push({ i, id: c.id, nombre: c.nombre });
    }
    for (let r = hr + 1; r < rows.length; r++) {
      const celda = (i: number) => (i < 0 ? '' : (rows[r]![i] ?? ''));
      const nombre = String(celda(col.nombre)).trim().replace(/\s+/g, ' ').slice(0, 120);
      const fila = `${name}, fila ${r + 1}`;
      if (!nombre) {
        if (cols.some((c) => String(celda(c.i)).trim())) avisos.push(`${fila}: tiene horas pero no tiene nombre; no se leyó.`);
        continue;
      }
      const t = reconocer(String(celda(col.id)).trim(), nombre, fila, teachers, avisos);
      if (t === undefined) continue;
      const k = t ? t.id : `nueva:${clave(nombre)}`;
      if (vistas.has(k)) {
        avisos.push(`${fila}: ${nombre} ya aparece en ${vistas.get(k)}; se usó la primera.`);
        continue;
      }
      vistas.set(k, fila);
      const leer = (i: number, que: string) => {
        const v = leerHoras(celda(i));
        if (v === null) avisos.push(`${fila} (${nombre}): «${celda(i)}» no es una cantidad de horas válida en ${que}; queda como estaba.`);
        return v;
      };
      const mueve = !!t && (t.pie_prof === true) !== prof;
      const p: PersonaPie = { teacher: t, nombre: t ? nombreDe(t) : nombre, prof, horas: {}, cambia: !t || mueve, cambios: [] };
      const cambio = (txt: string) => {
        p.cambia = true;
        p.cambios.push(txt);
      };
      if (mueve) {
        const pierde = prof ? plan.cursos.some((c) => apoyos(assignments, t.id, c.id).length) : plan.cursos.some((c) => horasProfPie(t, c.id));
        cambio(`${prof ? 'Pasa a profesionales' : 'Pasa a profesoras'}${pierde ? `: se quitan sus horas como ${prof ? 'profesora' : 'profesional'}` : ''}`);
      }
      for (const c of cols) {
        const v = leer(c.i, c.nombre);
        if (v === null) continue;
        const antes = horasEn(t, c.id, prof, assignments);
        const ahora = v || 0;
        p.horas[c.id] = ahora;
        if (Math.abs(antes - ahora) > 0.001) cambio(`${c.nombre}: ${antes ? `${fmtN(antes)} → ` : ''}${ahora ? `${fmtN(ahora)} h` : 'sin horas'}`);
      }
      const h = hoursOf(t ?? { id: '', rev: 0 });
      const tit = leer(col.tit, 'Contrato PIE titular');
      const cta = leer(col.cta, 'Contrato PIE contrata');
      const nuevo = { pie_tit: typeof tit === 'number' ? tit : h.pie_tit, pie_cta: typeof cta === 'number' ? cta : h.pie_cta };
      if (contractTotal({ id: '', rev: 0, horas: { ...h, ...nuevo } }) > 60) avisos.push(`${fila} (${nombre}): con ese contrato PIE supera las 60 horas en total; su contrato queda como estaba.`);
      else
        for (const [campo, que] of [['pie_tit', 'Contrato titular'], ['pie_cta', 'Contrato contrata']] as const) {
          if (nuevo[campo] === h[campo]) continue;
          p[campo] = nuevo[campo];
          cambio(`${que}: ${h[campo] ? `${fmtN(h[campo])} → ` : ''}${fmtN(nuevo[campo])} h`);
        }
      if (prof) {
        const cargo = String(celda(col.cargo)).trim().slice(0, 60);
        if (cargo && cargo !== str(t?.cargo)) {
          p.cargo = cargo;
          cambio(`Función: ${cargo}`);
        } else if (!cargo && !str(t?.cargo)) avisos.push(`${nombre}: no tiene función (fonoaudióloga, psicóloga…).`);
      }
      personas.push(p);
    }
  }
  if (!leidas) throw new Error(`El archivo no tiene las hojas «${HOJA_PROFESORAS}» ni «${HOJA_PROFESIONALES}». Use el que se baja con «Bajar formato».`);
  const enArchivo = new Set(personas.map((p) => p.teacher?.id));
  const fuera = [...pieLoads(plan, teachers, assignments).filter((l) => l.asigs.length).map((l) => l.teacher), ...profesionalesPie(teachers)].filter((t, i, xs) => !enArchivo.has(t.id) && xs.findIndex((x) => x.id === t.id) === i);
  if (fuera.length) avisos.push(`No están en el archivo y conservan sus horas: ${fuera.map(nombreDe).join(', ')}.`);
  return { personas, avisos };
}

/** Operaciones para guardar lo leído, sobre los registros vigentes. */
export function opsFormatoPie(leido: FormatoLeido, { plan, teachers, assignments }: PieCtx, makeId: (prefix: string) => string): MutateOp[] {
  const docs: MutateOp[] = [];
  const tocados = new Set<string>();
  // Asignaciones como quedarán, para ajustar al final las horas «sin docente».
  const vigentes = new Map(assignments.map((a) => [a.id, a]));
  const cambios = new Map<string, MutateOp>();
  const datos = (r: Rec): Record<string, unknown> => {
    const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = r;
    return rest;
  };
  const guardar = (a: Rec) => {
    vigentes.set(a.id, a);
    cambios.set(a.id, { table: 'staffing_assignments', op: 'upsert', id: a.id, expectedRev: a.rev, data: datos(a) });
  };
  const quitar = (a: Rec) => {
    vigentes.delete(a.id);
    cambios.set(a.id, { table: 'staffing_assignments', op: 'delete', id: a.id, expectedRev: a.rev });
  };
  for (const p of leido.personas) {
    if (!p.cambia) continue;
    const t = p.teacher ? (teachers.find((x) => x.id === p.teacher!.id) ?? null) : null;
    if (p.teacher && !t) continue; // la quitaron de la dotación mientras se revisaba el archivo
    const id = t?.id ?? makeId('stt_');
    const base: Record<string, unknown> = t ? datos(t) : { anio: plan.anio, nombre: p.nombre, vacante: /vacante|por contratar/i.test(p.nombre) };
    const horas = { ...hoursOf(t ?? { id, rev: 0 }), ...(p.pie_tit === undefined ? {} : { pie_tit: p.pie_tit }), ...(p.pie_cta === undefined ? {} : { pie_cta: p.pie_cta }) };
    let pie_cursos: Record<string, number> = {};
    if (p.prof) {
      const antes = t?.pie_prof === true ? ((t.pie_cursos ?? {}) as Record<string, number>) : {};
      pie_cursos = Object.fromEntries(Object.entries({ ...antes, ...p.horas }).filter(([, h]) => num(h) > 0));
      for (const c of plan.cursos)
        for (const a of apoyos(assignments, id, c.id)) {
          tocados.add(c.id);
          quitar(a);
        }
    } else
      for (const [cid, h] of Object.entries(p.horas)) {
        const xs = apoyos(assignments, id, cid);
        if (Math.abs(suma(xs) - h) <= 0.001) continue;
        tocados.add(cid);
        if (h) guardar({ ...(xs[0] ?? { id: makeId('sta_'), rev: 0, anio: plan.anio, asignatura: 'pie', cursos: [cid], docente_id: id, tipo: 'PIE' }), horas: h } as Rec);
        xs.slice(h ? 1 : 0).forEach(quitar);
      }
    docs.push({ table: 'staffing_teachers', op: 'upsert', id, expectedRev: t?.rev ?? 0, data: { ...base, depto: str(base.depto) || 'PIE', horas, pie_prof: p.prof, pie_cursos, ...(p.cargo ? { cargo: p.cargo } : {}) } });
  }
  // Horas que estaban «sin docente» en esos cursos: quedan solo las que todavía faltan.
  for (const cid of tocados) {
    const curso = plan.cursos.find((c) => c.id === cid);
    if (!curso) continue;
    const f = pieRow(curso, plan, [...vigentes.values()]);
    let resto = Math.max(0, f.ped - suma(f.asigs.filter((a) => str(a.docente_id))));
    for (const a of f.asigs.filter((x) => !str(x.docente_id) && cursosDe(x).length === 1)) {
      const h = Math.min(num(a.horas), resto);
      resto -= h;
      if (!h) quitar(a);
      else if (h !== num(a.horas)) guardar({ ...a, horas: h });
    }
  }
  return [...docs, ...cambios.values()];
}
