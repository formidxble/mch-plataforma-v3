/** Certificados con folio: emitir, reimprimir y anular. Lo emitido no cambia. */
import { Ban, Printer } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ApiError } from '../../../../lib/api';
import { datosCertificado, esCertificado, FINALIDADES, lugarYFecha, opAnularCertificado, opCertificado, textoCertificado, TIPOS_CERTIFICADO, tituloCertificado, type FormCertificado, type TipoCertificado } from '../../../../lib/certificados';
import { formatDate, todayIso } from '../../../../lib/dates';
import { anioEscolar, resumen } from '../../../../lib/libroAsistencia';
import { firmantesDe } from '../../../../lib/libroFirmantes';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import type { Rec } from '../../../../lib/sync';
import { personName, str, useApp, useOnce, useTables } from '../../../../ui/context';
import { Badge, Empty, Modal, Select, TextArea, TextInput } from '../../../../ui/kit';
import { ElegirEstudiantes, LineasFirma, Membrete, type Base } from './comun';

const REINTENTOS = 5;

function Hoja({ tipo, folio, fecha, texto, firmante, cargo, anulado }: { tipo: string; folio: string; fecha: string; texto: string; firmante: string; cargo: string; anulado?: boolean }) {
  return (
    <article className="ca-doc">
      <Membrete titulo={tituloCertificado(tipo)} detalle={`Folio ${folio}${anulado ? ' · ANULADO' : ''}`} />
      {texto.split('\n\n').map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      <p>{lugarYFecha(fecha)}</p>
      <LineasFirma firmas={[{ cargo, nombre: firmante }]} />
    </article>
  );
}
const hojaDe = (e: Rec) => {
  const x = datosCertificado(e);
  return <Hoja key={e.id} tipo={x.tipo ?? ''} folio={x.folio ?? ''} fecha={str(e.date)} texto={x.texto ?? ''} firmante={x.firmante ?? ''} cargo={x.cargo ?? ''} anulado={e.status === 'anulado'} />;
};

export function Certificados({ base, eventos, imprimir }: { base: Base; eventos: Rec[]; imprimir: (h: ReactNode[]) => void }) {
  const { user, info, sync, run, toast } = useApp();
  const v = useTables(['variables']);
  const att = useTables(['attendance']);
  const hoy = todayIso();
  const emitidos = eventos.filter(esCertificado).sort((a, b) => b.id.localeCompare(a.id));
  const [quien, setQuien] = useState<string[]>([]);
  const [tipo, setTipo] = useState<TipoCertificado>('alumno_regular');
  const [finalidad, setFinalidad] = useState(FINALIDADES[0]!);
  const [firma, setFirma] = useState<{ nombre: string; cargo: string } | null>(null);
  const [q, setQ] = useState('');
  const [anular, setAnular] = useState<Rec | null>(null);
  const [motivo, setMotivo] = useState('');
  const [busy, once] = useOnce();
  const student = base.studentById.get(quien[0] ?? '');
  const courseId = str(student?.course_id);
  const propuesta = firmantesDe(base.config, courseId, 'direccion')[0] ?? { nombre: '', cargo: 'Director(a)' };
  const f = firma ?? { nombre: propuesta.nombre, cargo: propuesta.cargo };
  const mias = (att.data.attendance ?? []).filter((a) => a.student_id === student?.id);
  const asistencia = mias.length ? resumen(mias, anioEscolar(v.data.variables ?? [], info.activeYear, base.config.find((x) => x.id === 'lcf_calendario'))).real : null;
  const form: FormCertificado = { tipo, finalidad, firmante: f.nombre, cargo: f.cargo };
  const texto = student ? textoCertificado(form, { student, curso: str(base.courseById.get(courseId)?.name), year: info.activeYear, asistencia }) : '';
  const sinAsistencia = tipo === 'asistencia' && !!student && asistencia === null;
  const fueraDeAnio = !hoy.startsWith(String(info.activeYear));

  const emitir = () =>
    void once(async () => {
      if (!student) return;
      const op = await run(async () => {
        for (let i = 0; ; i++) {
          const o = opCertificado(sync.select('student_events').map((e) => e.id), { student, date: hoy, texto, form, user });
          try {
            await sync.mutate([o]);
            return o;
          } catch (err) {
            // Otra persona tomó ese folio: se trae lo último y se usa el siguiente.
            if (!(err instanceof ApiError) || err.code !== 'CONFLICT' || i >= REINTENTOS) throw err;
            await sync.sync(['student_events']);
          }
        }
      }, 'Certificado emitido.');
      const rec = op && sync.get('student_events', op.id);
      if (!rec) return;
      setQuien([]);
      imprimir([hojaDe(rec)]);
    });

  const lista = emitidos.filter((e) => !q.trim() || (base.studentById.get(str(e.student_id)) && coincideEstudiante(base.studentById.get(str(e.student_id))!, q)) || datosCertificado(e).folio?.startsWith(q.trim()));
  return (
    <>
      <div className="ca-dos">
        <section className="lib-card">
          <h2 className="lib-h2">Emitir</h2>
          <ElegirEstudiantes base={base} ids={quien} max={1} onChange={setQuien} />
          <div className="ca-form" style={{ marginTop: 10 }}>
            <Select label="Certificado" value={tipo} onChange={(x) => setTipo(x as TipoCertificado)} options={TIPOS_CERTIFICADO.map((t) => ({ value: t.value, label: t.label }))} />
            <TextInput label="Para qué se solicita" value={finalidad} onChange={setFinalidad} />
            <TextInput label="Firma" value={f.nombre} onChange={(nombre) => setFirma({ ...f, nombre })} />
            <TextInput label="Cargo" value={f.cargo} onChange={(cargo) => setFirma({ ...f, cargo })} />
          </div>
          <div className="lib-filtros">
            {FINALIDADES.map((x) => (
              <button key={x} type="button" className="lib-btn sm" onClick={() => setFinalidad(x)}>
                {x}
              </button>
            ))}
          </div>
          {sinAsistencia ? <p className="ca-aviso">Este estudiante no tiene asistencia registrada en el año.</p> : null}
          {fueraDeAnio ? <p className="ca-aviso">El año activo es {info.activeYear}: los certificados se emiten con fecha de ese año.</p> : null}
          <div className="ca-barra fin">
            <button className="lib-primary" disabled={busy || !student || !finalidad.trim() || !f.nombre.trim() || sinAsistencia || fueraDeAnio} onClick={emitir}>
              <Printer size={15} aria-hidden="true" /> Emitir e imprimir
            </button>
          </div>
        </section>
        <section className="lib-card">
          <h2 className="lib-h2">Vista previa</h2>
          {student ? (
            <div className="ca-previa">
              <Hoja tipo={tipo} folio="(al emitir)" fecha={hoy} texto={texto} firmante={f.nombre} cargo={f.cargo} />
            </div>
          ) : (
            <Empty>Elija un estudiante.</Empty>
          )}
        </section>
      </div>
      <section className="lib-card">
        <div className="lib-filtros">
          <h2 className="lib-h2">Emitidos en {info.activeYear}</h2>
          <input type="search" placeholder="Estudiante o folio" aria-label="Buscar certificado" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {lista.length === 0 ? <Empty>Sin certificados.</Empty> : null}
        <ul className="ca-lista">
          {lista.map((e) => {
            const x = datosCertificado(e);
            const nombre = nombreLista(base.studentById.get(str(e.student_id))) || 'Estudiante';
            return (
              <li key={e.id} className="sin-marca">
                <div className="dato">
                  <strong>
                    Folio {x.folio} · {nombre}
                  </strong>
                  <span className="linea1">
                    {tituloCertificado(x.tipo ?? '')} · {formatDate(e.date)} · {personName(base.users.get(str(e.author_id)))}
                    {e.status === 'anulado' ? <Badge tone="danger">Anulado</Badge> : null}
                  </span>
                  <span className="muted small">{e.status === 'anulado' && e.anulado_motivo ? `Motivo: ${str(e.anulado_motivo)}` : x.finalidad}</span>
                </div>
                <div className="ca-acc">
                  <button className="lib-btn sm" onClick={() => imprimir([hojaDe(e)])} aria-label={`Imprimir folio ${x.folio}`}>
                    <Printer size={14} aria-hidden="true" /> Imprimir
                  </button>
                  {e.status !== 'anulado' ? (
                    <button className="lib-btn sm" onClick={() => (setAnular(e), setMotivo(''))} aria-label={`Anular folio ${x.folio}`}>
                      <Ban size={14} aria-hidden="true" /> Anular
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      {anular ? (
        <Modal title={`Anular folio ${datosCertificado(anular).folio}`} onClose={() => setAnular(null)}>
          <TextArea label="Motivo" rows={2} value={motivo} onChange={setMotivo} />
          <div className="ca-barra fin">
            <button className="lib-btn" onClick={() => setAnular(null)}>
              Cancelar
            </button>
            <button
              className="lib-primary"
              disabled={busy || !motivo.trim()}
              onClick={() =>
                void once(async () => {
                  if (await run(() => sync.mutate([opAnularCertificado(anular, motivo)]))) {
                    toast('Certificado anulado.', 'ok');
                    setAnular(null);
                  }
                })
              }
            >
              Anular
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
