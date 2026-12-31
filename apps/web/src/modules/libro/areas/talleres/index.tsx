/** Talleres: inscripción (UTP) y asistencia por sesión (responsable). El taller se crea en «Actividades permanentes». */
import { FileSpreadsheet, Plus, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { can } from '../../../../lib/nav';
import { activosDe, crearTaller, guardarSesion, idTaller, inscribir, marcaDe, opTaller, quitarSesion, resumenTaller, retirar, sesionesDe, talleresDe, ultimaFecha, vigentesEn, type Marca, type Sesion } from '../../../../lib/talleres';
import type { MutateOp, Rec } from '../../../../lib/sync';
import { DIAS, dayNum } from '../../../../lib/horarios';
import { buildXlsx } from '../../../../lib/xlsx';
import { byId, personName, str, useApp, useOnce, useTables } from '../../../../ui/context';
import { Badge, Empty, Modal, Page, Status, TextArea, TextInput } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { ElegirEstudiantes, SelectCurso, useBase, type Base } from '../cartas/comun';
import { Pestanas } from '../../../../ui/elegir';
import { useParametro } from '../../../../ui/recordar';

const SIN: Rec[] = [];

export default function Talleres({ path }: { path: string }) {
  const { user, sync, run } = useApp();
  const base = useBase();
  const t = useTables(['workshops']);
  const ges = useTables(['weekly_matrix']);
  const esp = useTables(['spaces']);
  const gestiona = can(user, 'libro.edit_fichas');
  const matriz = useMemo(() => talleresDe(ges.data.weekly_matrix ?? SIN), [ges.data.weekly_matrix]);
  const fichas = byId(t.data.workshops ?? SIN);
  const espacios = byId(esp.data.spaces ?? SIN);
  const [busy, once] = useOnce();
  const pedido = decodeURIComponent(path.split('/')[3] ?? '');
  const w = fichas.get(pedido);
  const m = matriz.find((x) => idTaller(x.id) === pedido);
  const cuando = (x: Rec | undefined) => (x ? [DIAS[dayNum(x.day)], [str(x.start), str(x.end)].filter(Boolean).join(' a '), str(espacios.get(str(x.space_id))?.name)].filter(Boolean).join(' · ') : '');
  const cambiar = (op: MutateOp, ok: string) => once(() => run(() => sync.mutate([op]), ok));

  if (w)
    return (
      <Page title={str(w.titulo)} subtitle={cuando(m)} actions={
          <>
            {m && can(user, 'core.gestion_edit') ? (
              <a className="lib-btn" href={`#/permanentes?abrir=${encodeURIComponent(m.id)}`}>
                Cambiar horario o sala
              </a>
            ) : null}
            <a className="lib-btn" href="#/libro/talleres">
              Todos los talleres
            </a>
          </>
        }>
        <Taller key={w.id} w={w} m={m} base={base} gestiona={gestiona} />
      </Page>
    );
  // Los del horario y los ya abiertos cuyo taller salió de la matriz.
  const huerfanos = [...fichas.values()].filter((x) => !matriz.some((y) => idTaller(y.id) === x.id));
  const lista = gestiona ? matriz : matriz.filter((x) => fichas.has(idTaller(x.id)));
  return (
    <Page title="Talleres" subtitle="Inscritos y asistencia por sesión">
      <Status loading={t.loading || ges.loading} error={t.error ?? ges.error} onRetry={() => (void t.refresh(), void ges.refresh())} />
      {pedido && !t.loading ? <Empty>{gestiona && m ? `«${str(m.title)}» todavía no tiene inscripción: ábrala en la lista.` : 'No se encontró el taller o no es responsable de él.'}</Empty> : null}
      <section className="lib-card">
        {lista.length + huerfanos.length === 0 && !t.loading && !ges.loading ? <Empty>{gestiona ? 'No hay talleres en «Actividades permanentes».' : 'No tiene talleres a su cargo. UTP asigna a los responsables.'}</Empty> : null}
        <ul className="ca-lista">
          {[...lista.map((x) => ({ m: x as Rec | undefined, w: fichas.get(idTaller(x.id)) })), ...huerfanos.map((x) => ({ m: undefined, w: x as Rec | undefined }))].map(({ m: x, w: f }) => (
            <li key={f?.id ?? x!.id} className="sin-marca">
              <div className="dato">
                <strong>{str(f?.titulo) || str(x?.title)}</strong>
                <span className="linea1">
                  {cuando(x)}
                  {f ? (
                    <Badge tone={f.status === 'cerrado' ? 'neutral' : 'info'}>{f.status === 'cerrado' ? 'Cerrado' : `${activosDe(f).length}${f.cupos ? ` de ${str(f.cupos)}` : ''} inscritos`}</Badge>
                  ) : (
                    <Badge>Sin inscripción</Badge>
                  )}
                </span>
                {f ? <span className="muted small">{(f.responsible_ids as string[]).map((id) => personName(base.users.get(id))).filter(Boolean).join(', ') || 'Sin responsable'}</span> : null}
              </div>
              {f ? (
                <a className="lib-btn sm" href={`#/libro/talleres/${encodeURIComponent(f.id)}`} aria-label={`Abrir ${str(f.titulo)}`}>
                  Abrir
                </a>
              ) : gestiona && x ? (
                <button className="lib-btn sm" disabled={busy} onClick={() => void cambiar(crearTaller(x, str(x.user_id) || str(x.responsible_id)), 'Taller abierto.').then(() => sync.get('workshops', idTaller(x.id)) && navigate(`/libro/talleres/${encodeURIComponent(idTaller(x.id))}`))} aria-label={`Abrir la inscripción de ${str(x.title)}`}>
                  <Plus size={14} aria-hidden="true" /> Abrir inscripción
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </Page>
  );
}

const MARCAS: { id: Marca; label: string }[] = [
  { id: 'presente', label: 'Presente' },
  { id: 'ausente', label: 'Ausente' },
  { id: 'justificado', label: 'Justificado' },
];

function Taller({ w, m, base, gestiona }: { w: Rec; m: Rec | undefined; base: Base; gestiona: boolean }) {
  const { user, sync, run } = useApp();
  const hoy = todayIso();
  const [pedida, setTab] = useParametro('ver', 'asistencia');
  const tab = pedida === 'inscritos' || (pedida === 'datos' && gestiona) ? pedida : 'asistencia';
  const [fecha, setFecha] = useState(() => ultimaFecha(m, hoy));
  const [inscribe, setInscribe] = useState(false);
  const [busy, once] = useOnce();
  const escribe = (gestiona || (w.responsible_ids as string[]).includes(user.id)) && w.status !== 'cerrado';
  const lista = vigentesEn(w, fecha);
  const previa = sesionesDe(w).find((x) => x.fecha === fecha);
  const cambiar = (op: (cur: Rec) => MutateOp, ok: string) => once(() => run(() => sync.mutate([op(sync.get('workshops', w.id) ?? w)]), ok));
  const resumen = resumenTaller(w);
  const excel = () =>
    downloadBytes(
      `taller-${str(w.titulo).toLowerCase().replace(/[^a-z0-9áéíóúñ]+/g, '-')}.xlsx`,
      buildXlsx([
        { name: 'Inscritos', rows: [['Estudiante', 'Curso', 'Desde', 'Hasta', 'Sesiones', 'Ausencias', 'Asistencia %'], ...resumen.map((x) => [x.nombre, x.curso, x.desde, x.hasta, x.sesiones, x.ausencias, x.pct ?? ''])] },
        { name: 'Asistencia', rows: [['Estudiante', ...sesionesDe(w).map((s) => formatDate(s.fecha))], ...resumen.map((x) => [x.nombre, ...sesionesDe(w).map((s) => (s.fecha < x.desde || (x.hasta && s.fecha > x.hasta) ? '' : { presente: 'P', ausente: 'A', justificado: 'J' }[marcaDe(s, x.student_id)]))])] },
      ]),
      XLSX_MIME,
    );
  return (
    <>
      <Pestanas
        label="Secciones del taller"
        value={tab}
        onChange={setTab}
        opciones={[
          { id: 'asistencia', label: 'Asistencia' },
          { id: 'inscritos', label: `Inscritos (${activosDe(w).length})` },
          ...(gestiona ? [{ id: 'datos', label: 'Datos del taller' }] : []),
        ]}
      />
      {tab === 'asistencia' ? (
        <section className="lib-card">
          <div className="lib-filtros">
            <input type="date" aria-label="Fecha de la sesión" value={fecha} max={hoy} onChange={(e) => e.target.value && setFecha(e.target.value)} />
            {sesionesDe(w).length ? (
              <select aria-label="Sesiones anteriores" value="" onChange={(e) => e.target.value && setFecha(e.target.value)}>
                <option value="">Sesiones anteriores ({sesionesDe(w).length})</option>
                {[...sesionesDe(w)].reverse().map((s) => (
                  <option key={s.fecha} value={s.fecha}>
                    {formatDate(s.fecha)}
                  </option>
                ))}
              </select>
            ) : null}
            {previa ? <Badge tone="ok">Asistencia guardada</Badge> : null}
          </div>
          {lista.length ? (
            <Lista key={`${fecha}${previa ? 1 : 0}`} fecha={fecha} previa={previa} lista={lista} escribe={escribe} busy={busy} guardar={(s) => void cambiar((c) => guardarSesion(c, s), 'Asistencia guardada.')} quitar={() => window.confirm('¿Quitar la asistencia de este día?') && void cambiar((c) => quitarSesion(c, fecha), 'Asistencia quitada.')} />
          ) : (
            <Empty>Nadie estaba inscrito ese día.</Empty>
          )}
        </section>
      ) : null}
      {tab === 'inscritos' ? (
        <section className="lib-card">
          <div className="ca-barra">
            {gestiona && w.status !== 'cerrado' ? (
              <button className="lib-primary" onClick={() => setInscribe(true)}>
                <UserPlus size={15} aria-hidden="true" /> Inscribir
              </button>
            ) : null}
            <button className="lib-btn" disabled={!resumen.length} onClick={excel}>
              <FileSpreadsheet size={15} aria-hidden="true" /> Excel
            </button>
          </div>
          {resumen.length ? (
            <table className="lib-t">
              <thead>
                <tr>
                  <th>Estudiante</th>
                  <th>Curso</th>
                  <th>Ausencias</th>
                  <th>Asistencia</th>
                  {gestiona ? <th aria-label="Acciones" /> : null}
                </tr>
              </thead>
              <tbody>
                {resumen.map((x) => (
                  <tr key={x.student_id}>
                    <td className="nom">
                      {x.nombre} {x.hasta ? <Badge>Se retiró el {formatDate(x.hasta)}</Badge> : null}
                    </td>
                    <td>{x.curso}</td>
                    <td>{x.ausencias}</td>
                    <td>{x.pct === null ? '—' : `${x.pct} %`}</td>
                    {gestiona ? (
                      <td>
                        {x.hasta || w.status === 'cerrado' ? null : (
                          <button className="lib-btn sm" disabled={busy} onClick={() => window.confirm(`¿Retirar a ${x.nombre} del taller?`) && void cambiar((c) => retirar(c, x.student_id, hoy), 'Estudiante retirado del taller.')} aria-label={`Retirar a ${x.nombre}`}>
                            Retirar
                          </button>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>Aún no hay inscritos.</Empty>
          )}
        </section>
      ) : null}
      {tab === 'datos' && gestiona ? <Datos key={w.rev} w={w} base={base} busy={busy} guardar={(p, ok) => void cambiar((c) => opTaller(c, p), ok)} /> : null}
      {inscribe ? (
        <Inscribir
          base={base}
          w={w}
          onClose={() => setInscribe(false)}
          onOk={(ids) =>
            void cambiar((c) => inscribir(c, ids.map((id) => ({ student: base.studentById.get(id)!, curso: str(base.courseById.get(str(base.studentById.get(id)?.course_id))?.name) })), hoy), ids.length === 1 ? 'Estudiante inscrito.' : `${ids.length} estudiantes inscritos.`).then(() => setInscribe(false))
          }
        />
      ) : null}
    </>
  );
}

function Lista({ fecha, previa, lista, escribe, busy, guardar, quitar }: { fecha: string; previa: Sesion | undefined; lista: ReturnType<typeof vigentesEn>; escribe: boolean; busy: boolean; guardar: (s: Sesion) => void; quitar: () => void }) {
  const [s, setS] = useState<Sesion>(previa ?? { fecha, ausentes: [], justificados: [], nota: '' });
  const poner = (id: string, m: Marca) => {
    const sin = (l: string[]) => l.filter((x) => x !== id);
    setS((x) => ({ ...x, ausentes: m === 'ausente' ? [...sin(x.ausentes), id] : sin(x.ausentes), justificados: m === 'justificado' ? [...sin(x.justificados), id] : sin(x.justificados) }));
  };
  return (
    <>
      <ul className="ca-lista">
        {lista.map((x) => (
          <li key={x.student_id} className="sin-marca">
            <div className="dato">
              <strong>{x.nombre}</strong>
              <span className="muted small">{x.curso}</span>
            </div>
            <div className="lib-seg" role="group" aria-label={`Asistencia de ${x.nombre}`}>
              {MARCAS.map((m) => (
                <button key={m.id} type="button" disabled={!escribe} aria-pressed={marcaDe(s, x.student_id) === m.id} className={marcaDe(s, x.student_id) === m.id ? 'on' : ''} onClick={() => poner(x.student_id, m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <TextArea label="Qué se hizo (opcional)" rows={2} value={s.nota} onChange={(nota) => setS((x) => ({ ...x, nota: nota.slice(0, 500) }))} />
      {escribe ? (
        <div className="ca-barra fin">
          {previa ? (
            <button className="lib-btn" disabled={busy} onClick={quitar}>
              Quitar asistencia
            </button>
          ) : null}
          <button className="lib-primary" disabled={busy} onClick={() => guardar(s)}>
            Guardar asistencia
          </button>
        </div>
      ) : null}
    </>
  );
}

function Inscribir({ base, w, onClose, onOk }: { base: Base; w: Rec; onClose: () => void; onOk: (ids: string[]) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  const [curso, setCurso] = useState('');
  const ya = new Set(activosDe(w).map((x) => x.student_id));
  const libres = { ...base, students: base.students.filter((s) => !ya.has(s.id)) };
  const cupos = Number(w.cupos) || 0;
  const pasa = cupos > 0 && ya.size + ids.length > cupos;
  return (
    <Modal title={`Inscribir en ${str(w.titulo)}`} onClose={onClose} wide>
      <ElegirEstudiantes base={libres} ids={ids} onChange={setIds} max={150} />
      <div className="ca-barra" style={{ marginTop: 10 }}>
        <SelectCurso courses={base.courses} value={curso} onChange={setCurso} todos="Agregar un curso completo…" />
        <button className="lib-btn" disabled={!curso} onClick={() => (setIds([...new Set([...ids, ...libres.students.filter((s) => s.course_id === curso).map((s) => s.id)])]), setCurso(''))}>
          Agregar curso
        </button>
      </div>
      {pasa ? <p className="ca-aviso">El taller tiene {cupos} cupos y quedarían {ya.size + ids.length} inscritos.</p> : null}
      <div className="ca-barra fin">
        <button className="lib-btn" onClick={onClose}>
          Cancelar
        </button>
        <button className="lib-primary" disabled={!ids.length || pasa} onClick={() => onOk(ids)}>
          Inscribir ({ids.length})
        </button>
      </div>
    </Modal>
  );
}

function Datos({ w, base, busy, guardar }: { w: Rec; base: Base; busy: boolean; guardar: (p: Record<string, unknown>, ok: string) => void }) {
  const [titulo, setTitulo] = useState(str(w.titulo));
  const [cupos, setCupos] = useState(str(w.cupos));
  const [resp, setResp] = useState<string[]>(w.responsible_ids as string[]);
  const cerrado = w.status === 'cerrado';
  return (
    <section className="lib-card">
      <div className="ca-form">
        <TextInput label="Nombre" value={titulo} onChange={setTitulo} />
        <TextInput label="Cupos (vacío: sin límite)" type="number" value={cupos} onChange={setCupos} />
      </div>
      <h2 className="lib-h2">Responsables</h2>
      <p className="muted small">Ven el taller completo y toman la asistencia, aunque haya estudiantes de cursos que no tienen asignados.</p>
      <div className="reg-chips">
        {resp.map((id) => (
          <span key={id} className="reg-chip">
            {personName(base.users.get(id)) || 'Funcionario'}
            <button type="button" onClick={() => setResp(resp.filter((x) => x !== id))} aria-label={`Quitar a ${personName(base.users.get(id))}`}>
              ×
            </button>
          </span>
        ))}
      </div>
      <select aria-label="Agregar responsable" value="" disabled={resp.length >= 10} onChange={(e) => e.target.value && setResp([...resp, e.target.value])}>
        <option value="">Agregar responsable…</option>
        {base.staff
          .filter((u) => !resp.includes(u.id))
          .map((u) => (
            <option key={u.id} value={u.id}>
              {personName(u)}
            </option>
          ))}
      </select>
      <div className="ca-barra fin">
        <button className="lib-btn" disabled={busy} onClick={() => guardar({ status: cerrado ? 'abierto' : 'cerrado' }, cerrado ? 'Taller reabierto.' : 'Taller cerrado.')}>
          {cerrado ? 'Reabrir taller' : 'Cerrar taller'}
        </button>
        <button className="lib-primary" disabled={busy || !titulo.trim()} onClick={() => guardar({ titulo: titulo.trim(), cupos: cupos === '' ? '' : Number(cupos), responsible_ids: resp }, 'Taller guardado.')}>
          Guardar
        </button>
      </div>
    </section>
  );
}
