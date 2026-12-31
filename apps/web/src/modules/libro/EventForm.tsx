/**
 * Formulario único de registro (docs/04): área → tipo → flags → campos dinámicos.
 * Con `tiene_acuerdos` crea los acuerdos en el mismo lote; con `adjuntar_archivo` sube el respaldo
 * después de guardar (`files.upload` con `event_id`).
 */
import { useMemo, useState } from 'react';
import { anonymize, studentNameParts } from '../../lib/anonymize';
import { displayName } from '../../lib/session';
import { todayIso } from '../../lib/dates';
import { areaLabel, areasFor, buildEventData, formSpec, kindsFor, validAgreements, validateForm, type AgreementDraft, type Scope } from '../../lib/eventForm';
import { newId, type MutateOp, type Rec } from '../../lib/sync';
import { personName, str, useApp } from '../../ui/context';
import { Check, fileToBase64, MAX_UPLOAD_BYTES, Select, TextArea, TextInput } from '../../ui/kit';

const CONF_OPTIONS = [
  { value: 'normal', label: 'Normal (equipo del curso)' },
  { value: 'area', label: 'Área (solo mi área y protocolos)' },
  { value: 'restricted', label: 'Restringido (solo yo, personas elegidas y protocolos)' },
];

const SIN_EXCLUIR: string[] = [];

export function EventForm({ scope, courseId, studentId, students, staff, sin = SIN_EXCLUIR, onSaved }: { scope: Scope; courseId: string; studentId?: string; students: Rec[]; staff: Rec[]; /** Tipos que se registran en otra pantalla. */ sin?: string[]; onSaved: () => void }) {
  const { user, sync, run, call, toast } = useApp();
  const tipos = (a: string) => kindsFor(scope, a).filter((k) => !sin.includes(k.id));
  const areas = areasFor(user, scope).filter((a) => tipos(a).length);
  const [area, setArea] = useState(areas[0] ?? '');
  const kinds = tipos(area);
  const [kind, setKind] = useState(kinds[0]?.id ?? '');
  const [date, setDate] = useState(todayIso());
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const [conf, setConf] = useState('');
  const [sharedWith, setSharedWith] = useState<string[]>([]);
  const internos = staff.filter((u) => u.status !== 'inactive');
  const [agreements, setAgreements] = useState<AgreementDraft[]>([{ text: '', due_date: '', responsible_name: '' }]);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const spec = useMemo(() => formSpec(scope, area, kind, flags, conf), [scope, area, kind, flags, conf]);

  if (areas.length === 0) return <p className="muted">Su perfil no registra eventos en esta sección.</p>;

  const changeArea = (a: string) => {
    setArea(a);
    setKind(tipos(a)[0]?.id ?? '');
    setFlags({});
  };

  const synthesize = async () => {
    const source = spec.fields.map((f) => `${f.label}: ${values[f.name] ?? ''}`).join('\n');
    const prompt = `Redacta una síntesis breve y objetiva (máximo 8 líneas) del siguiente registro de curso, con acuerdos y próximos pasos:\n\n${anonymize(source, [...studentNameParts(students), ...staff.map((s) => ({ value: personName(s), tag: '[PERSONA]' }))])}`;
    const res = await run(() => call<{ text: string }>('API_LIBRO', 'ai.complete', { prompt, anonymized: true, purpose: 'sintesis_curso' }));
    if (res?.text) setValues((v) => ({ ...v, summary: `${v.summary ? `${v.summary}\n\n` : ''}Síntesis IA (revisar):\n${res.text}` }));
  };

  const save = async () => {
    const errs = validateForm(spec, values);
    if (file && file.size > MAX_UPLOAD_BYTES) errs.file = 'Máximo 10 MB';
    if (spec.createsAgreements) agreements.forEach((a, i) => {
      if (!a.text.trim() && !a.due_date && !a.responsible_id && !a.external) return;
      if (!a.text.trim()) errs['texto' + i] = 'Escribe el acuerdo';
      if (!a.due_date) errs['fecha' + i] = 'Indica la fecha de cumplimiento';
      if (a.external && !a.responsible_name.trim()) errs['persona' + i] = 'Escribe quién se compromete';
      if (a.responsible_id && !internos.some((u) => u.id === a.responsible_id)) errs['persona' + i] = 'Elige una cuenta activa';
    });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const table = scope === 'student' ? 'student_events' : 'course_events';
      const id = newId(scope === 'student' ? 'sev_' : 'cev_');
      const data = buildEventData(scope, { area, kind, date, values, flags, spec, ...(studentId ? { studentId } : {}), courseId });
      if (scope === 'student' && spec.confidentiality.value === 'restricted' && sharedWith.length) data.shared_with = sharedWith;
      const ops: MutateOp[] = [{ table, op: 'upsert', id, expectedRev: 0, data }];
      if (spec.createsAgreements) {
        for (const a of validAgreements(agreements)) {
          ops.push({
            table: 'agreements',
            op: 'upsert',
            id: newId('agr_'),
            expectedRev: 0,
            data: { scope_type: scope, scope_id: scope === 'student' ? studentId : courseId, course_id: courseId, event_id: id, text: a.text.trim(), due_date: a.due_date, ...(a.external ? { responsible_id: '', responsible_name: a.responsible_name.trim(), external_party: 'externo' } : { responsible_id: a.responsible_id || user.id, responsible_name: personName(internos.find((u) => u.id === (a.responsible_id || user.id))) || displayName(user) }), status: 'pendiente', history: [] },
          });
        }
      }
      const ok = await run(() => sync.mutate(ops), 'Registro guardado.');
      if (!ok) return;
      if (file && flags.adjuntar_archivo) {
        const dataBase64 = await fileToBase64(file);
        const up = await run(() =>
          call<{ record: Rec }>('API_LIBRO', 'files.upload', {
            id: newId('ev_'),
            name: file.name,
            mimeType: file.type,
            dataBase64,
            scope_type: scope,
            scope_id: scope === 'student' ? studentId : courseId,
            ...(studentId ? { student_id: studentId } : {}),
            course_id: courseId,
            event_id: id,
            kind: 'respaldo',
            title: file.name,
            confidentiality: scope === 'student' ? spec.confidentiality.value : 'normal',
            area,
          }),
        );
        if (up?.record) sync.absorb('evidences', [up.record as Rec]);
        else toast('El registro se guardó, pero el archivo no se pudo subir.', 'error');
      }
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="form event-form">
      <div className="row wrap">
        {areas.length > 1 ? <Select label="Área" value={area} onChange={changeArea} options={areas.map((a) => ({ value: a, label: areaLabel(a) }))} /> : <p className="muted">Área: {areaLabel(area)}</p>}
        <Select label="Tipo de registro" value={kind} onChange={(k) => (setKind(k), setFlags({}))} options={kinds.map((k) => ({ value: k.id, label: k.label }))} />
        <TextInput label="Fecha" type="date" value={date} onChange={setDate} />
      </div>
      {spec.flags.length ? (
        <fieldset className="chips">
          <legend>Opciones</legend>
          {spec.flags.map((f) => (
            <Check key={f.id} label={f.label} checked={!!flags[f.id]} onChange={(v) => setFlags((x) => ({ ...x, [f.id]: v }))} />
          ))}
        </fieldset>
      ) : null}
      {spec.fields.map((f) =>
        f.type === 'textarea' ? (
          <TextArea key={f.name} label={f.label} value={values[f.name] ?? ''} onChange={(v) => setValues((x) => ({ ...x, [f.name]: v }))} error={errors[f.name]} rows={3} />
        ) : f.type === 'select' ? (
          <Select key={f.name} label={f.label} value={values[f.name] ?? ''} onChange={(v) => setValues((x) => ({ ...x, [f.name]: v }))} options={f.options ?? []} placeholder="Elegir…" error={errors[f.name]} />
        ) : (
          <TextInput key={f.name} label={f.label} type={f.type} value={values[f.name] ?? ''} onChange={(v) => setValues((x) => ({ ...x, [f.name]: v }))} error={errors[f.name]} />
        ),
      )}
      {scope === 'student' ? (
        <>
          <Select label="Confidencialidad" value={spec.confidentiality.value} onChange={setConf} options={CONF_OPTIONS} />
          {spec.confidentiality.locked ? <small className="muted">Este tipo de registro es siempre restringido.</small> : null}
          {spec.confidentiality.value === 'restricted' ? (
            <fieldset className="chips">
              <legend>Compartir con (opcional)</legend>
              {staff
                .filter((s) => s.id !== user.id && s.status === 'active')
                .slice(0, 80)
                .map((s) => (
                  <Check key={s.id} label={personName(s)} checked={sharedWith.includes(s.id)} onChange={(v) => setSharedWith((x) => (v ? [...x, s.id] : x.filter((y) => y !== s.id)))} />
                ))}
            </fieldset>
          ) : null}
        </>
      ) : null}
      {spec.createsAgreements ? (
        <fieldset className="agreements">
          <legend>Acuerdos con fecha</legend>
          {agreements.map((a, i) => (
            <div key={i} className="row wrap">
              <TextInput label="Acuerdo" error={errors['texto' + i]} value={a.text} onChange={(v) => setAgreements((l) => l.map((x, j) => (j === i ? { ...x, text: v } : x)))} />
              <TextInput label="Fecha" error={errors['fecha' + i]} type="date" value={a.due_date} onChange={(v) => setAgreements((l) => l.map((x, j) => (j === i ? { ...x, due_date: v } : x)))} />
              <Select label="Responsable" value={a.external ? 'externo' : (a.responsible_id ?? '')} placeholder="Yo" options={[...internos.filter((u) => u.id !== user.id).map((u) => ({ value: u.id, label: personName(u) })), { value: 'externo', label: 'Participante externo' }]} onChange={(v) => setAgreements((l) => l.map((x, j) => (j === i ? { ...x, external: v === 'externo', responsible_id: v === 'externo' ? '' : v } : x)))} />
              {a.external ? <TextInput label="Nombre o institución" hint="No tiene cuenta: el acuerdo queda en el seguimiento de quien lo registra." value={a.responsible_name} onChange={(v) => setAgreements((l) => l.map((x, j) => (j === i ? { ...x, responsible_name: v } : x)))} /> : null}
              {errors['persona' + i] ? <span role="alert">{errors['persona' + i]}</span> : null}
            </div>
          ))}
          <button className="ghost" onClick={() => setAgreements((l) => [...l, { text: '', due_date: '', responsible_name: '' }])}>
            + Otro acuerdo
          </button>
        </fieldset>
      ) : null}
      {flags.adjuntar_archivo ? (
        <div className="field">
          <label htmlFor="adjunto">Archivo de respaldo (PDF, imagen u Office, máx. 10 MB)</label>
          <input id="adjunto" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.pptx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {errors.file ? <small className="error-text">{errors.file}</small> : null}
        </div>
      ) : null}
      {flags.sintesis_ia ? (
        <div className="ai-box">
          <Check label="Confirmo que el texto no contiene datos personales identificables (se anonimiza antes de enviarlo)" checked={aiConsent} onChange={setAiConsent} />
          <button className="ghost" disabled={!aiConsent} onClick={synthesize}>
            Sintetizar con IA
          </button>
        </div>
      ) : null}
      <div className="row end">
        <button onClick={save} disabled={saving || !kind}>
          {saving ? 'Guardando…' : 'Guardar registro'}
        </button>
      </div>
      {str(errors.general) ? <div className="alert error">{errors.general}</div> : null}
    </div>
  );
}
