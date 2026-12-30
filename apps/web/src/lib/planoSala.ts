/** Plano de sala del docente (`teacher_records` tipo `plano`, sin interfaz). */
import type { Datos } from './apuntes';
import type { Rec } from './sync';

export interface Puesto {
  fila: number;
  columna: number;
  student_id: string;
}
export interface Plano {
  filas: number;
  columnas: number;
  puestos: Puesto[];
}
export const MAXIMO = 15;

const lim = (n: number) => Math.min(MAXIMO, Math.max(1, Math.round(n) || 1));

export function leerPlano(r: Datos | undefined, cuantos: number): Plano {
  if (r && Array.isArray(r.puestos)) return { filas: lim(Number(r.filas)), columnas: lim(Number(r.columnas)), puestos: r.puestos as Puesto[] };
  const columnas = 6;
  return { filas: lim(Math.max(5, Math.ceil(cuantos / columnas))), columnas, puestos: [] };
}
export const enPuesto = (p: Plano, fila: number, columna: number) => p.puestos.find((x) => x.fila === fila && x.columna === columna);

/** Sin puesto: los del curso que no están en el plano (llegaron después o aún no se ubican). */
export const sinPuesto = (p: Plano, students: Rec[]) => students.filter((s) => !p.puestos.some((x) => x.student_id === s.id));
/** Quita a quienes ya no son del curso. */
export const limpiar = (p: Plano, students: Rec[]): Plano => ({ ...p, puestos: p.puestos.filter((x) => students.some((s) => s.id === x.student_id)) });

/** Sienta a un estudiante. Si el puesto está ocupado, intercambian (o quien estaba queda sin puesto si el otro no tenía). */
export function sentar(p: Plano, student_id: string, fila: number, columna: number): Plano {
  const antes = p.puestos.find((x) => x.student_id === student_id);
  const ocupa = enPuesto(p, fila, columna);
  if (ocupa?.student_id === student_id) return p;
  const resto = p.puestos.filter((x) => x !== antes && x !== ocupa);
  return { ...p, puestos: [...resto, { fila, columna, student_id }, ...(ocupa && antes ? [{ ...ocupa, fila: antes.fila, columna: antes.columna }] : [])] };
}
export const levantar = (p: Plano, student_id: string): Plano => ({ ...p, puestos: p.puestos.filter((x) => x.student_id !== student_id) });

/** Cambia el tamaño; quienes quedan fuera pasan a «sin puesto». */
export function redimensionar(p: Plano, filas: number, columnas: number): Plano {
  const f = lim(filas);
  const c = lim(columnas);
  return { filas: f, columnas: c, puestos: p.puestos.filter((x) => x.fila <= f && x.columna <= c) };
}

/** Ubica a los que faltan en los puestos libres, por orden de lista. */
export function completarPlano(p: Plano, students: Rec[]): Plano {
  const faltan = sinPuesto(p, students);
  const puestos = [...p.puestos];
  for (let fila = 1; fila <= p.filas; fila++)
    for (let columna = 1; columna <= p.columnas; columna++) {
      if (!faltan.length) return { ...p, puestos };
      if (!enPuesto({ ...p, puestos }, fila, columna)) puestos.push({ fila, columna, student_id: faltan.shift()!.id });
    }
  return { ...p, puestos };
}
