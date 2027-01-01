/** Fichas de salud: enfermería las completa y confirma cada año; los demás ven solo «Qué hacer». */
import { HeartPulse, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { formatDate } from '../../../../lib/dates';
import { conAviso, editaSalud, estadoSalud, idSalud, leerSalud, opSalud, saludMatricula, TIPOS_CONDICION, type Condicion, type EstadoSalud, type Salud } from '../../../../lib/fichaSalud';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import type { Rec } from '../../../../lib/sync';
import { byId, str, useApp, useOnce, useTables } from '../../../../ui/context';
import { Badge, Empty, Modal, Status, TextArea, TextInput } from '../../../../ui/kit';
import { SelectCurso } from '../cartas/comun';
import type { DatosEnf } from './comun';
import { useRecordado } from '../../../../ui/recordar';

const ESTADO: Record<EstadoSalud, { label: string; tone: 'neutral' | 'warn' | 'ok' }> = { sin_ficha: { label: 'Sin ficha', tone: 'neutral' }, por_confirmar: { label: 'Por confirmar este año', tone: 'warn' }, al_dia: { label: 'Al día', tone: 'ok' } };

export function FichaSalud({ d }: { d: DatosEnf }) {
  const { user } = useApp();
  const t = useTables(['student_health']);
  const fichas = byId(t.data.student_health ?? []);
  const edita = editaSalud(user);
  const [curso, setCurso] = useRecordado('enfermeria/FichaSalud.curso', '');
  const [q, setQ] = useRecordado('enfermeria/FichaSalud.q', '');
  const [ver, setVer] = useRecordado<'' | EstadoSalud | 'aviso'>('enfermeria/FichaSalud.ver', edita ? '' : 'aviso');
  const [abierta, setAbierta] = useState('');
  const ficha = (x: Rec) => fichas.get(idSalud(x.id));
  const previas = d.estudiantes.filter((x) => (!curso || x.course_id === curso) && coincideEstudiante(x, q));
  const cumple = (x: Rec, v: typeof ver) => (v === 'aviso' ? conAviso(ficha(x)) : !v || estadoSalud(ficha(x), d.year) === v);
  const lista = previas.filter((x) => cumple(x, ver));
  const n = (v: typeof ver) => previas.filter((x) => cumple(x, v)).length;
  const student = d.student.get(abierta);
  return (
    <>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      {edita ? (
        <div className="ca-kpis">
          {(['aviso', 'por_confirmar', 'sin_ficha', 'al_dia'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={ver === v} onClick={() => setVer(ver === v ? '' : v)}>
              <strong>{n(v)}</strong> {v === 'aviso' ? 'Con «Qué hacer»' : ESTADO[v].label}
            </button>
          ))}
        </div>
      ) : (
        <p className="muted small">Se muestra solo qué hacer con cada estudiante. El detalle de salud lo ve enfermería.</p>
      )}
      <section className="lib-card">
        <div className="lib-filtros">
          <SelectCurso courses={d.cursos} value={curso} onChange={setCurso} />
          <span className="lib-buscar">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder="Nombre o RUN" aria-label="Buscar estudiante" value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </div>
        {lista.length === 0 && !t.loading ? <Empty>{edita ? 'Nadie con estos filtros.' : 'No hay indicaciones de salud en sus cursos.'}</Empty> : null}
        <ul className="ca-lista">
          {lista.slice(0, 150).map((x) => {
            const r = ficha(x);
            const e = ESTADO[estadoSalud(r, d.year)];
            return (
              <li key={x.id} className="sin-marca">
                <div className="dato">
                  <strong>{nombreLista(x)}</strong>
                  <span className="linea1">
                    {str(d.course.get(str(x.course_id))?.name)}
                    {edita ? <Badge tone={e.tone}>{e.label}</Badge> : null}
                    {edita && !r && saludMatricula(x) ? <Badge tone="info">Con datos de matrícula</Badge> : null}
                  </span>
                  {conAviso(r) ? <span className="small">{str(r!.que_hacer)}</span> : null}
                </div>
                {edita ? (
                  <button className="lib-btn sm" onClick={() => setAbierta(x.id)} aria-label={`Abrir la ficha de salud de ${nombreLista(x)}`}>
                    {r ? 'Abrir' : 'Completar'}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {lista.length > 150 ? <p className="muted small">Se muestran 150 de {lista.length}. Use el curso o el buscador.</p> : null}
      </section>
      {student ? <Editor key={student.id} d={d} student={student} rec={ficha(student)} onClose={() => setAbierta('')} /> : null}
    </>
  );
}

function Editor({ d, student, rec, onClose }: { d: DatosEnf; student: Rec; rec: Rec | undefined; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState<Salud>(() => leerSalud(rec, student));
  const [busy, once] = useOnce();
  const set = (p: Partial<Salud>) => setF((x) => ({ ...x, ...p }));
  const cond = (i: number, p: Partial<Condicion>) => set({ condiciones: f.condiciones.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const guardar = (confirmar: boolean) =>
    void once(async () => {
      if (await run(() => sync.mutate([opSalud(student, rec, confirmar ? { ...f, confirmada_el: d.today } : f)]), confirmar ? 'Ficha confirmada.' : 'Ficha guardada.')) onClose();
    });
  return (
    <Modal title={`Ficha de salud · ${nombreLista(student)}`} onClose={onClose} wide>
      {!rec && saludMatricula(student) ? <p className="ca-aviso">Las observaciones parten con lo que informó la matrícula. Revíselas con la familia antes de confirmar.</p> : null}
      <TextArea label="Qué hacer (lo ven los docentes del estudiante)" rows={3} value={f.que_hacer} onChange={(v) => set({ que_hacer: v.slice(0, 600) })} />
      <p className="muted small">Escriba la acción, sin el diagnóstico. Ej.: «Si se marea, sentarlo y avisar de inmediato a enfermería».</p>
      <h3 className="lib-h2">Condiciones</h3>
      {f.condiciones.map((c, i) => (
        <div key={i} className="ca-fila">
          <select aria-label={`Tipo de condición ${i + 1}`} value={c.tipo} onChange={(e) => cond(i, { tipo: e.target.value as Condicion['tipo'] })}>
            {TIPOS_CONDICION.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          <input aria-label={`Detalle de la condición ${i + 1}`} value={c.detalle} maxLength={500} onChange={(e) => cond(i, { detalle: e.target.value })} />
          <button className="lib-btn sm" onClick={() => set({ condiciones: f.condiciones.filter((_, j) => j !== i) })} aria-label={`Quitar condición ${i + 1}`}>
            Quitar
          </button>
        </div>
      ))}
      <button className="lib-btn" disabled={f.condiciones.length >= 30} onClick={() => set({ condiciones: [...f.condiciones, { tipo: 'alergia', detalle: '' }] })}>
        <Plus size={14} aria-hidden="true" /> Agregar condición
      </button>
      <div className="ca-form" style={{ marginTop: 12 }}>
        <TextArea label="Medicamentos y horarios" rows={2} value={f.medicamentos} onChange={(v) => set({ medicamentos: v })} />
        <TextInput label="Centro de salud" value={f.centro} onChange={(v) => set({ centro: v })} />
        <TextArea label="Observaciones de enfermería" rows={3} value={f.observaciones} onChange={(v) => set({ observaciones: v })} />
      </div>
      <p className="muted small">{f.confirmada_el ? `Última confirmación con la familia: ${formatDate(f.confirmada_el)}.` : 'Aún no se confirma con la familia.'}</p>
      <div className="ca-barra fin">
        <button className="lib-btn" onClick={onClose}>
          Cancelar
        </button>
        <button className="lib-btn" disabled={busy} onClick={() => guardar(false)}>
          Guardar
        </button>
        <button className="lib-primary" disabled={busy} onClick={() => guardar(true)}>
          Guardar y confirmar
        </button>
      </div>
    </Modal>
  );
}

/** Aviso «Qué hacer» en la ficha del estudiante. */
export default function AvisoSalud({ studentId }: { studentId: string }) {
  const t = useTables(['student_health']);
  const r = (t.data.student_health ?? []).find((x) => x.id === idSalud(studentId));
  if (!conAviso(r)) return null;
  return (
    <p className="ca-aviso err">
      <HeartPulse size={15} aria-hidden="true" /> <strong>Salud, qué hacer:</strong> {str(r!.que_hacer)}
    </p>
  );
}
