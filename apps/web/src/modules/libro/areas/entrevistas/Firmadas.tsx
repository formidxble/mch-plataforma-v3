/** Subir copias firmadas (desde el Registro): una o varias a la vez, y cada una se asocia a mano a un estudiante y su entrevista. */
import { FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { todayIso } from '../../../../lib/dates';
import { firmadaData, firmadasPorEntrevista, opsEntrevista } from '../../../../lib/libroEntrevistas';
import { anulado, areasDe, fechaCorta, TIPO, type Nivel } from '../../../../lib/libroRegistro';
import { displayName } from '../../../../lib/session';
import { newId, type Rec } from '../../../../lib/sync';
import { personName, str, useApp } from '../../../../ui/context';
import { fileToBase64, MAX_UPLOAD_BYTES } from '../../../../ui/kit';
import { SelectCurso, type Datos } from './datos';

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const NUEVA = 'nueva';

interface Pendiente {
  key: string;
  file: File;
  curso: string;
  student: string;
  evento: string;
  date: string;
  quien: string;
  motivo: string;
  nivel: Nivel;
}

/** `para`: la entrevista a la que corresponde el primer archivo, si se llegó desde su ficha. */
export function SubirFirmadas({ d, para = '', onClose }: { d: Datos; para?: string; onClose: () => void }) {
  const { user, call, run, sync, toast } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [cola, setCola] = useState<Pendiente[]>([]);
  const [busy, setBusy] = useState(false);
  const area = areasDe(user, TIPO.entrevista)[0] ?? '';
  const copias = firmadasPorEntrevista(d.evidences);
  const entrevistas = d.events.filter((e) => e.kind === 'entrevista' && !anulado(e) && e.restricted !== true).sort((a, b) => str(b.date).localeCompare(str(a.date)));
  const destino = entrevistas.find((e) => e.id === para);

  const agregar = (files: FileList) => {
    const ok = [...files].filter((f) => f.size <= MAX_UPLOAD_BYTES && /\.(pdf|jpe?g|png)$/i.test(f.name));
    if (ok.length < files.length) toast('Se omitieron archivos: deben ser PDF o imagen de hasta 10 MB.', 'error');
    setCola((l) => [...l, ...ok.map((file, i) => ({ key: newId('f_'), file, ...(destino && !l.length && i === 0 ? { curso: str(destino.course_id), student: str(destino.student_id), evento: destino.id } : { curso: '', student: '', evento: '' }), date: todayIso(), quien: user.id, motivo: '', nivel: 'normal' as Nivel }))]);
    if (input.current) input.current.value = '';
  };
  const set = (key: string, v: Partial<Pendiente>) => setCola((l) => l.map((x) => (x.key === key ? { ...x, ...v } : x)));
  const completa = (p: Pendiente) => !!p.student && (p.evento === NUEVA ? !!p.date && p.date <= todayIso() && !!p.motivo.trim() && !!area : !!p.evento);
  const listas = cola.filter(completa);

  const subir = async () => {
    setBusy(true);
    let hechas = 0;
    try {
      for (const p of listas) {
        let ev = d.events.find((e) => e.id === p.evento) as { id: string; data?: Record<string, unknown> } | undefined;
        if (p.evento === NUEVA) {
          const st = d.studentsById.get(p.student)!;
          const [op] = opsEntrevista(
            { student: { id: st.id, courseId: str(st.course_id) }, area, date: p.date, hora: '', lugar: '', con: 'Apoderado', presentes: '', apoyo: [], motivo: p.motivo, desarrollo: 'Entrevista en papel: ver la copia firmada.', nivel: p.nivel, sharedWith: [], seguimiento: false, acuerdos: [], proxima: null, realizadaPor: p.quien },
            { responsables: new Map(), userId: user.id, userName: displayName(user), now: Date.now() },
            newId,
          );
          if (!(await run(() => sync.mutate([op!])))) continue;
          ev = { id: op!.id, data: op!.data! };
          // Si la subida falla, el reintento usa la entrevista ya creada.
          set(p.key, { evento: op!.id });
        }
        if (!ev) continue;
        const dataBase64 = await fileToBase64(p.file);
        const res = await run(() => call<{ record: Rec }>('API_LIBRO', 'files.upload', { ...firmadaData({ id: ev!.id, data: ev!.data ?? (ev as Rec) }, { name: p.file.name, type: p.file.type }, newId('ev_')), dataBase64 }));
        if (!res?.record) continue;
        sync.absorb('evidences', [res.record]);
        hechas++;
        setCola((l) => l.filter((x) => x.key !== p.key));
      }
      if (hechas) toast(hechas === 1 ? 'Copia firmada guardada.' : `${hechas} copias firmadas guardadas.`, 'ok');
    } finally {
      setBusy(false);
    }
  };
  return (
        <section className="lib-card ent-sep-b no-print">
          <div className="row between">
            <h2 className="lib-h2">Subir copias firmadas</h2>
            <button type="button" className="ghost small" disabled={busy} onClick={onClose}>
              {cola.length ? 'Descartar y cerrar' : 'Cerrar'}
            </button>
          </div>
          <p className="muted small">Cada archivo corresponde a una entrevista. Elija a qué estudiante y entrevista pertenece.</p>
          <label className="ent-archivo">
            <span>Archivos (PDF o imagen, hasta 10 MB)</span>
            <input ref={input} type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => e.target.files?.length && agregar(e.target.files)} />
          </label>
          {cola.map((p) => {
            const suyas = entrevistas.filter((e) => e.student_id === p.student);
            const previa = p.evento && p.evento !== NUEVA && copias.has(p.evento);
            return (
              <fieldset key={p.key} className="ent-fs" disabled={busy}>
                <legend>{p.file.name}</legend>
                <div className="ent-asociar">
                  <SelectCurso d={d} value={p.curso} todos="Curso…" onChange={(v) => set(p.key, { curso: v, student: '', evento: '' })} />
                  <select aria-label="Estudiante" value={p.student} onChange={(e) => set(p.key, { student: e.target.value, evento: '' })} disabled={!p.curso}>
                    <option value="">Estudiante…</option>
                    {d.students
                      .filter((s) => s.course_id === p.curso)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {d.estudiante(s.id)}
                        </option>
                      ))}
                  </select>
                  <select aria-label="Entrevista" value={p.evento} onChange={(e) => set(p.key, { evento: e.target.value })} disabled={!p.student}>
                    <option value="">Entrevista…</option>
                    {suyas.map((e) => (
                      <option key={e.id} value={e.id}>
                        {fechaCorta(e.date)} · {str(obj(e.details).motivo) || 'Entrevista'}
                      </option>
                    ))}
                    <option value={NUEVA}>No está registrada: crearla</option>
                  </select>
                  <button type="button" className="ghost" onClick={() => setCola((l) => l.filter((x) => x.key !== p.key))}>
                    Quitar
                  </button>
                </div>
                {p.evento === NUEVA ? (
                  <div className="ent-asociar">
                    <input type="date" aria-label="Fecha de la entrevista" max={todayIso()} value={p.date} onChange={(e) => set(p.key, { date: e.target.value })} />
                    <select aria-label="Quién entrevistó" value={p.quien} onChange={(e) => set(p.key, { quien: e.target.value })}>
                      {d.staff.map((u) => (
                        <option key={u.id} value={u.id}>
                          {personName(u)}
                        </option>
                      ))}
                    </select>
                    <input aria-label="Motivo de la entrevista" placeholder="Motivo" value={p.motivo} onChange={(e) => set(p.key, { motivo: e.target.value })} />
                    <select aria-label="Quién puede verla" value={p.nivel} onChange={(e) => set(p.key, { nivel: e.target.value as Nivel })}>
                      <option value="normal">La ve quien trabaja con el curso</option>
                      <option value="area">Solo mi área</option>
                      <option value="restricted">Reservada</option>
                    </select>
                  </div>
                ) : null}
                {previa ? <p className="muted small">Esa entrevista ya tiene una copia firmada; se agregará otra.</p> : null}
              </fieldset>
            );
          })}
          {cola.length ? (
            <div className="row end">
              <button disabled={busy || !listas.length} onClick={() => void subir()}>
                <FileUp size={16} aria-hidden="true" /> {busy ? 'Subiendo…' : `Guardar ${listas.length} de ${cola.length}`}
              </button>
            </div>
          ) : null}
        </section>
  );
}
