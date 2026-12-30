/** Plano de sala del docente (pestaña del curso): tocar un puesto abre un registro nuevo de ese estudiante. */
import { Pencil, Printer } from 'lucide-react';
import { useState } from 'react';
import { idApunte, type Clave } from '../../../../lib/apuntes';
import { completarPlano, enPuesto, leerPlano, levantar, limpiar, MAXIMO, redimensionar, sentar, sinPuesto, type Plano } from '../../../../lib/planoSala';
import { nombrePila, nombreLista } from '../../../../lib/libroRegistro';
import type { Rec } from '../../../../lib/sync';
import { byId, str, useApp, useTables } from '../../../../ui/context';
import { useCompartidos, useApuntes, useGuardar, Compartir, ElegirCompartido, LETRERO } from '../../apuntes';
import { useLibro } from '../../RegistroModal';
import { Card, Empty, Status } from '../../ui';
import { Membrete, useImprimir } from '../cartas/comun';
import './plano.css';

const corto = (s: Rec | undefined) => (s ? `${nombrePila(s).split(' ')[0]} ${str(s.apellido_paterno)}` : '');

export default function PlanoSala({ course, students }: { course: Rec; students: Rec[] }) {
  const { user } = useApp();
  const { nuevo, puede } = useLibro();
  const a = useApuntes();
  const t = useTables(['teacher_records']);
  const guardar = useGuardar();
  const c = useCompartidos({ ...a, recs: a.recs.filter((r) => r.course_id === course.id) }, 'plano');
  const [editando, setEditando] = useState(false);
  const [toma, setToma] = useState('');
  const [nodo, imprimir] = useImprimir();
  const k: Clave = { kind: 'plano', course_id: course.id, asignatura: '', periodo: 'general', author_id: user.id };
  const rec = c.elegido ?? (t.data.teacher_records ?? []).find((r) => r.id === idApunte(k));
  const p = limpiar(leerPlano(rec, students.length), students);
  const porId = byId(students);
  const faltan = sinPuesto(p, students);
  const cambiar = (f: (x: Plano) => Plano) => guardar(k, (d) => ({ ...d, ...f(limpiar(leerPlano(d, students.length), students)) }));
  const ajeno = !!c.elegido;
  const tocar = (fila: number, columna: number) => {
    const quien = enPuesto(p, fila, columna)?.student_id ?? '';
    if (!editando) return quien && nuevo({ studentIds: [quien], courseId: course.id });
    if (!toma) return setToma(quien);
    if (toma !== quien) cambiar((x) => sentar(x, toma, fila, columna));
    setToma('');
  };
  const grilla = (impresa: boolean) =>
    Array.from({ length: p.filas }, (_, i) =>
      Array.from({ length: p.columnas }, (_, j) => {
        const s = porId.get(enPuesto(p, i + 1, j + 1)?.student_id ?? '');
        const lugar = `fila ${i + 1}, columna ${j + 1}`;
        if (impresa) return <span key={`${i}-${j}`}>{corto(s)}</span>;
        return (
          <button
            key={`${i}-${j}`}
            type="button"
            className={`pl-puesto ${s ? '' : 'libre'} ${s && s.id === toma ? 'toma' : ''}`}
            disabled={!editando && (!s || !puede)}
            aria-label={editando ? `${s ? nombreLista(s) : 'Puesto libre'}, ${lugar}` : s ? `Nuevo registro de ${nombreLista(s)}` : `Puesto libre, ${lugar}`}
            onClick={() => tocar(i + 1, j + 1)}
          >
            {corto(s) || (editando ? '+' : '')}
          </button>
        );
      }),
    );
  return (
    <>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <Card>
        <div className="ap-barra">
          <ElegirCompartido a={a} c={c} propio="Mi plano" periodo={() => 'plano de sala'} />
          {ajeno ? null : (
            <button className={editando ? 'lib-primary' : 'lib-btn'} onClick={() => (setEditando(!editando), setToma(''))}>
              <Pencil size={14} aria-hidden="true" /> {editando ? 'Terminar' : 'Editar plano'}
            </button>
          )}
          <button
            className="lib-btn"
            onClick={() =>
              imprimir([
                <article key="p" className="ca-doc">
                  <Membrete titulo={`Plano de sala · ${str(course.name)}`} />
                  <div className="pl-impreso" style={{ gridTemplateColumns: `repeat(${p.columnas}, minmax(0, 1fr))` }}>
                    {grilla(true)}
                  </div>
                </article>,
              ])
            }
          >
            <Printer size={14} aria-hidden="true" /> Imprimir
          </button>
          {ajeno ? null : <Compartir a={a} k={k} />}
        </div>
        {editando ? (
          <div className="ap-barra">
            <label className="lib-check">
              Filas <input type="number" className="ap-nota" min={1} max={MAXIMO} value={p.filas} onChange={(e) => cambiar((x) => redimensionar(x, Number(e.target.value), x.columnas))} />
            </label>
            <label className="lib-check">
              Columnas <input type="number" className="ap-nota" min={1} max={MAXIMO} value={p.columnas} onChange={(e) => cambiar((x) => redimensionar(x, x.filas, Number(e.target.value)))} />
            </label>
            {faltan.length ? (
              <button className="lib-btn sm" onClick={() => cambiar((x) => completarPlano(x, students))}>
                Ubicar a todos por lista
              </button>
            ) : null}
            {toma && enPuestoDe(p, toma) ? (
              <button className="lib-btn sm" onClick={() => (cambiar((x) => levantar(x, toma)), setToma(''))}>
                Quitar a {corto(porId.get(toma))}
              </button>
            ) : null}
          </div>
        ) : null}
        <p className="muted small" role="status">
          {editando ? (toma ? `Toque el puesto de ${corto(porId.get(toma))}.` : 'Toque a un estudiante y luego su puesto. Si está ocupado, intercambian.') : p.puestos.length ? (puede ? 'Toque un puesto para registrar algo de ese estudiante.' : '') : ''}
        </p>
        {!p.puestos.length && !editando ? <Empty>Aún no hay plano. Use «Editar plano» para ubicar a los estudiantes.</Empty> : null}
        {p.puestos.length || editando ? (
          <div className="pl-marco">
            <div className="pl-pizarra">Pizarra</div>
            <div className="pl-sala" style={{ gridTemplateColumns: `repeat(${p.columnas}, minmax(64px, 1fr))` }}>
              {grilla(false)}
            </div>
          </div>
        ) : null}
        {faltan.length && (editando || p.puestos.length) ? (
          <>
            <h2 className="lib-h2">Sin puesto ({faltan.length})</h2>
            <div className="reg-chips">
              {faltan.map((s) =>
                editando ? (
                  <button key={s.id} type="button" className={`lib-btn sm ${toma === s.id ? 'toma' : ''}`} aria-pressed={toma === s.id} onClick={() => setToma(toma === s.id ? '' : s.id)}>
                    {corto(s)}
                  </button>
                ) : (
                  <span key={s.id} className="reg-chip">
                    {corto(s)}
                  </span>
                ),
              )}
            </div>
          </>
        ) : null}
        <p className="muted small">{LETRERO}</p>
      </Card>
      {nodo}
    </>
  );
}
const enPuestoDe = (p: Plano, id: string) => p.puestos.some((x) => x.student_id === id);
