/** Formulario de los datos generales: sirve para abrir un caso y para corregirlo. */
import { useState } from 'react';
import { todayIso } from '../../../../lib/dates';
import { MEDIOS, ROLES, type DatosCaso } from '../../../../lib/libroCasos';
import { GRAVEDADES, textoFalta, type Falta } from '../../../../lib/libroConfig';
import { nombreLista } from '../../../../lib/libroRegistro';
import { personName, str, useOnce } from '../../../../ui/context';
import { Field, Modal, Select, TextArea, TextInput } from '../../../../ui/kit';
import { ElegirEstudiantes } from '../cartas/comun';
import type { DatosCasos } from './datos';

export const EN_BLANCO = (hoy: string, userId: string): DatosCaso => ({
  status: 'recepcion',
  date: hoy,
  recibido_el: hoy,
  recibido_por: '',
  informa: '',
  materia: '',
  relato: '',
  falta: '',
  otros: '',
  responsible_id: userId,
  shared_with: [],
  participantes: [],
  etapas: [{ etapa: 'recepcion', fecha: hoy }],
  medidas: [],
  gestiones: [],
  plazos: [],
  vinculos: [],
  resolucion: '',
  viene_de: '',
});

export function SelectFalta({ faltas, value, onChange }: { faltas: Falta[]; value: string; onChange: (v: string) => void }) {
  const otra = value && !faltas.some((f) => textoFalta(f) === value);
  return (
    <Field label="Falta del reglamento" hint={faltas.length ? undefined : 'Aún no hay faltas cargadas. UTP las agrega en Plantillas y configuración → Faltas y plazos.'}>
      {(id) => (
        <select id={id} value={value} disabled={!faltas.length && !otra} onChange={(e) => onChange(e.target.value)}>
          <option value="">Sin definir</option>
          {otra ? <option value={value}>{value}</option> : null}
          {GRAVEDADES.map((g) => {
            const list = faltas.filter((f) => f.gravedad === g.value);
            return list.length ? (
              <optgroup key={g.value} label={g.label}>
                {list.map((f) => (
                  <option key={f.id} value={textoFalta(f)}>
                    {f.nombre}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      )}
    </Field>
  );
}

export function FormCaso({ d, inicial, nuevo, onGuardar, onClose }: { d: DatosCasos; inicial: DatosCaso; nuevo?: boolean; onGuardar: (c: DatosCaso) => Promise<boolean>; onClose: () => void }) {
  const { base } = d;
  const [f, setF] = useState(inicial);
  const [busy, once] = useOnce();
  const set = <K extends keyof DatosCaso>(k: K) => (v: DatosCaso[K]) => setF((x) => ({ ...x, [k]: v }));
  const elegir = (ids: string[]) => set('participantes')(ids.map((id) => f.participantes.find((p) => p.student_id === id) ?? { student_id: id, course_id: str(base.studentById.get(id)?.course_id), rol: 'involucrado' }));
  return (
    <Modal title={nuevo ? 'Abrir un caso' : 'Datos del caso'} onClose={onClose} wide>
      <div className="ca-form">
        <TextInput label="Materia" value={f.materia} onChange={(v) => set('materia')(v.slice(0, 160))} placeholder="Ej.: Conflicto en el recreo" required />
        <SelectFalta faltas={d.faltas} value={f.falta} onChange={set('falta')} />
        <TextInput label="Cuándo se recibió" type="date" value={f.recibido_el} onChange={set('recibido_el')} />
        <Select label="Cómo se recibió" value={f.recibido_por} placeholder="Elegir…" onChange={set('recibido_por')} options={MEDIOS} />
        <TextInput label="Quién informó" value={f.informa} onChange={(v) => set('informa')(v.slice(0, 160))} placeholder="Ej.: Apoderado, profesora jefe" />
        <Select label="Responsable del caso" value={f.responsible_id} placeholder="Sin asignar" onChange={set('responsible_id')} options={base.staff.map((u) => ({ value: u.id, label: personName(u) }))} />
        <div className="ancho">
          <span className="cs-rotulo">Estudiantes</span>
          <ElegirEstudiantes base={base} ids={f.participantes.map((p) => p.student_id)} onChange={elegir} max={60} label="Agregar estudiante" />
          {f.participantes.length ? (
            <div className="cs-roles">
              {f.participantes.map((p) => {
                const n = nombreLista(base.studentById.get(p.student_id)) || 'Estudiante';
                return (
                  <label key={p.student_id}>
                    <span>{n}</span>
                    <select aria-label={`Participación de ${n}`} value={p.rol} onChange={(e) => set('participantes')(f.participantes.map((x) => (x.student_id === p.student_id ? { ...x, rol: e.target.value } : x)))}>
                      {ROLES.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          ) : null}
        </div>
        <div className="ancho">
          <TextInput label="Otras personas (opcional)" value={f.otros} onChange={(v) => set('otros')(v.slice(0, 500))} placeholder="Funcionarios o adultos relacionados con el caso" />
        </div>
        <TextArea label="Relato de los hechos" rows={6} value={f.relato} onChange={set('relato')} />
      </div>
      <div className="ca-barra fin">
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" disabled={busy || !f.materia.trim() || !f.recibido_el || f.recibido_el > todayIso()} onClick={() => void once(async () => (await onGuardar({ ...f, materia: f.materia.trim(), relato: f.relato.trim() })) && onClose())}>
          {busy ? 'Guardando…' : nuevo ? 'Abrir caso' : 'Guardar'}
        </button>
      </div>
    </Modal>
  );
}
