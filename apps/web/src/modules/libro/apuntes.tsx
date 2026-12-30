/** Piezas comunes a «Mis notas» y «Leccionario»: datos, selección de curso y asignatura, guardado y compartir con UTP. */
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { asignaturasPara, estaCompartido, guardarApunte, nombreAsignatura, porCompartir, TABLA, type Asignatura, type Clave, type Datos, type Tipo } from '../../lib/apuntes';
import { subjectsForCourse } from '../../lib/evaluaciones';
import { can } from '../../lib/nav';
import type { MutateOp, Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { useCatalog } from '../material/useCatalog';
import { Check, Select } from './ui';
import './apuntes.css';

export const LETRERO = 'Apoyo personal y opcional. El documento oficial es el libro de papel.';

export function useApuntes() {
  const { user } = useApp();
  const t = useTables([TABLA]);
  const core = useTables(['courses', 'users']);
  const ges = useTables(['schedule_blocks']);
  const { index, error } = useCatalog();
  return useMemo(() => {
    const todos = user.courses.includes('*') || user.role === 'admin';
    const cursos = (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (todos || user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name), 'es'));
    const recs = t.data[TABLA] ?? [];
    const bloques = ges.data.schedule_blocks ?? [];
    const catalogo = (curso: Rec | undefined): Asignatura[] => (index ? subjectsForCourse(index.cat, curso) : []);
    return {
      index,
      cursos,
      recs,
      bloques,
      curso: byId(core.data.courses ?? []),
      users: byId(core.data.users ?? []),
      catalogo,
      asignaturas: (cursoId: string) => asignaturasPara(catalogo(cursos.find((c) => c.id === cursoId)), bloques, cursoId, user.id),
      nombre: (id: string) => nombreAsignatura(id, index?.cat.asignaturas ?? []),
      cargando: t.loading,
      error: t.error ?? core.error ?? error,
      refresh: () => void t.refresh(),
    };
  }, [user, t, core.data, core.error, ges.data, index, error]);
}
export type Apuntes = ReturnType<typeof useApuntes>;

/** Guarda un cambio; si el servidor lo rechaza, queda el aviso de la plataforma con «Guardar mi versión». */
export function useGuardar(): (k: Clave, cambio: (d: Datos) => Datos) => void {
  const { sync, commit } = useApp();
  return useCallback(
    (k, cambio) => {
      guardarApunte(sync, k, cambio).catch((err: { ops?: MutateOp[] }) => commit(err.ops ?? []));
    },
    [sync, commit],
  );
}

export function EstadoGuardado() {
  const { sync } = useApp();
  const n = useSyncExternalStore(
    useCallback((cb) => sync.subscribeActivity(cb), [sync]),
    () => sync.pendingWrites(),
  );
  return (
    <span className="muted small" role="status">
      {n ? 'Guardando…' : 'Todo guardado'}
    </span>
  );
}

/** Última materia usada: se comparte entre Notas y Leccionario mientras la página siga abierta. */
let ultima = { usuario: '', curso: '', asignatura: '' };

export function useMateria(a: Apuntes, inicial: { curso?: string; asignatura?: string } = {}) {
  const { user } = useApp();
  const [sel, setSel] = useState(() => ({ ...(ultima.usuario === user.id ? ultima : { curso: '', asignatura: '' }), ...inicial }));
  const curso = a.cursos.some((c) => c.id === sel.curso) ? sel.curso : a.cursos.length === 1 ? a.cursos[0]!.id : '';
  const { mias, otras } = useMemo(() => (curso ? a.asignaturas(curso) : { mias: [], otras: [] }), [a, curso]);
  const lista = [...mias, ...otras];
  // La elegida puede no estar en la lista (una planilla antigua de una asignatura que ya no hace).
  const asignatura = sel.asignatura && curso === sel.curso ? sel.asignatura : mias.length === 1 ? mias[0]!.id : '';
  const elegir = (x: { curso: string; asignatura: string }) => {
    ultima = { usuario: user.id, ...x };
    setSel(x);
  };
  const opciones = asignatura && !lista.some((x) => x.id === asignatura) ? [{ id: asignatura, nombre: a.nombre(asignatura) }, ...lista] : lista;
  return { curso, asignatura, opciones, elegir };
}

export function ElegirMateria({ a, m, fijo }: { a: Apuntes; m: ReturnType<typeof useMateria>; fijo?: boolean }) {
  return (
    <>
      {fijo ? null : <Select label="Curso" value={m.curso} placeholder="Elegir curso…" onChange={(curso) => m.elegir({ curso, asignatura: '' })} options={a.cursos.map((c) => ({ value: c.id, label: str(c.name) }))} />}
      <Select label="Asignatura" value={m.asignatura} placeholder="Elegir asignatura…" onChange={(asignatura) => m.elegir({ curso: m.curso, asignatura })} options={m.opciones.map((x) => ({ value: x.id, label: x.nombre }))} />
    </>
  );
}

export function Compartir({ a, k }: { a: Apuntes; k: Clave }) {
  const guardar = useGuardar();
  const propias = a.recs.some((r) => r.kind === k.kind && r.course_id === k.course_id && r.asignatura === k.asignatura && r.author_id === k.author_id);
  const on = estaCompartido(a.recs, k);
  return (
    <div className="ap-compartir">
      <Check
        label="Compartir con UTP"
        checked={on}
        disabled={!propias}
        onChange={(v) => {
          for (const r of porCompartir(a.recs, k, v)) guardar({ ...k, periodo: str(r.periodo) }, (d) => ({ ...d, visibility: v ? 'compartido' : 'propio' }));
        }}
      />
      <small className="muted">{on ? 'UTP puede leerlo, sin editarlo.' : 'Ahora solo lo ve usted.'}</small>
    </div>
  );
}

/** Para UTP: elegir entre lo propio y lo que cada docente le compartió. Devuelve la planilla elegida, de solo lectura. */
export function useCompartidos(a: Apuntes, kind: Tipo) {
  const { user } = useApp();
  const [id, setId] = useState('');
  const lista = can(user, 'libro.edit_fichas') ? a.recs.filter((r) => r.kind === kind && r.author_id !== user.id && r.visibility === 'compartido') : [];
  return { lista, elegido: lista.find((r) => r.id === id), setId };
}

export function ElegirCompartido({ a, c, propio, periodo }: { a: Apuntes; c: ReturnType<typeof useCompartidos>; propio: string; periodo: (p: string) => string }) {
  if (!c.lista.length) return null;
  const etiqueta = (r: Rec) => `${personName(a.users.get(str(r.author_id))) || 'Docente'} · ${str(a.curso.get(str(r.course_id))?.name)} · ${a.nombre(str(r.asignatura))} · ${periodo(str(r.periodo))}`;
  return <Select label="Ver" value={c.elegido?.id ?? ''} placeholder={propio} onChange={c.setId} options={c.lista.map((r) => ({ value: r.id, label: etiqueta(r) })).sort((x, y) => x.label.localeCompare(y.label, 'es'))} />;
}
