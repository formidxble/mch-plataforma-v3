/** Ventanas de edición compartidas por las pantallas de Mantenimiento: ficha del docente y asignación. */
import { useState } from 'react';
import './dotacion.css';
import { contractTotal, esAsistente, fmtN, HOUR_TYPES, hoursOf, saldoProyectado, teacherLoad, type HourKey, type HourType } from '../../lib/dotacion';
import type { Asignatura, Curso, Espacio } from '../../lib/mantenimiento';
import { DIAS, noDisponible, type NoDisponible } from '../../lib/horarioDocente';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { useStaffing } from './useStaffing';
import { Check, Modal, Select, TextArea, TextInput } from '../../ui/kit';

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const DOT: Record<HourType, string> = { SR: 'dot-sr', SEP: 'dot-sep', PIE: 'dot-pie' };

export function Dot({ type }: { type: HourType }) {
  return <span className={`hdot ${DOT[type]}`} aria-hidden="true" />;
}

const HOUR_LABEL: Record<HourKey, string> = { sr_tit: 'SR titular', sr_cta: 'SR contrata', sep_tit: 'SEP titular', sep_cta: 'SEP contrata', pie_tit: 'PIE titular', pie_cta: 'PIE contrata' };

export function TeacherEditor({ anio, record, users, onClose, preset, title }: { anio: number; record: Rec | null; users: Rec[]; onClose: () => void; preset?: { depto?: string }; title?: string }) {
  const { commit } = useApp();
  const s = useStaffing();
  const h0 = record ? hoursOf(record) : null;
  const jefHist0 =
    record?.jef_hist && typeof record.jef_hist === 'object' && !Array.isArray(record.jef_hist)
      ? Object.entries(record.jef_hist as Record<string, unknown>)
          .sort((a, b) => b[0].localeCompare(a[0]))
          .map(([y, c]) => ({ anio: y, curso: str(c) }))
      : [];
  const [f, setF] = useState({
    nombre: str(record?.nombre),
    codigo: str(record?.codigo),
    user_id: str(record?.user_id),
    depto: str(record?.depto) || (preset?.depto ?? ''),
    ciclo: str(record?.ciclo),
    vacante: record?.vacante === true,
    cargo: str(record?.cargo),
    asistente: typeof record?.asistente === 'boolean' ? record.asistente : null,
    sep_funciones: record?.sep_funciones ? fmtN(Number(record.sep_funciones) || 0) : '',
    contrato_anterior:
      record?.contrato_anterior !== null && record?.contrato_anterior !== undefined && record?.contrato_anterior !== ''
        ? fmtN(Number(record.contrato_anterior) || 0)
        : '',
    jef_hist: jefHist0,
    obs: str(record?.obs),
    otras: str(record?.otras),
    no_disponible: noDisponible(record ?? undefined),
    horas: Object.fromEntries(Object.keys(HOUR_LABEL).map((k) => [k, h0 ? fmtN(h0[k as HourKey]).replace(/^0$/, '') : ''])) as Record<HourKey, string>,
  });
  const parse = (v: string) => (v.trim() === '' ? 0 : Number(v.replace(',', '.')));
  const horas = Object.fromEntries(Object.entries(f.horas).map(([k, v]) => [k, parse(v)])) as Record<HourKey, number>;
  const hoursOk = Object.values(horas).every((n) => Number.isFinite(n) && n >= 0 && n <= 44);
  const sepFunciones = parse(f.sep_funciones);
  const sepFuncionesOk = Number.isFinite(sepFunciones) && sepFunciones >= 0 && sepFunciones <= 44;
  const contratoAnterior = f.contrato_anterior.trim() === '' ? null : parse(f.contrato_anterior);
  const contratoAntOk = contratoAnterior === null || (Number.isFinite(contratoAnterior) && contratoAnterior >= 0 && contratoAnterior <= 44);
  const jefYears = f.jef_hist.map((j) => j.anio.trim()).filter(Boolean);
  const jefHistOk =
    f.jef_hist.every((j) => j.anio.trim() === '' || /^20\d{2}$/.test(j.anio.trim())) &&
    new Set(jefYears).size === jefYears.length;
  const total = contractTotal({ id: 'x', rev: 0, horas });
  const totalOk = total <= 60;
  const carga = teacherLoad({ id: record?.id ?? '', rev: 0, depto: f.depto, cargo: f.cargo, asistente: f.asistente, horas }, record ? s.assignments : [], s.tbl);
  const libres = carga.max - carga.aula;
  const ndOk = f.no_disponible.every((x) => x.ini && x.fin && x.ini < x.fin);
  const setNd = (i: number, patch: Partial<NoDisponible>) => setF((x) => ({ ...x, no_disponible: x.no_disponible.map((y, k) => (k === i ? { ...y, ...patch } : y)) }));
  const addNdRange = (ini: string, fin: string, motivo: string) =>
    setF((x) => {
      const next = [...x.no_disponible];
      const key = (r: NoDisponible) => `${r.dia}|${r.ini}|${r.fin}`;
      const seen = new Set(next.map(key));
      for (let dia = 0; dia < 5 && next.length < 30; dia++) {
        const row: NoDisponible = { dia, ini, fin, motivo };
        if (seen.has(key(row))) continue;
        seen.add(key(row));
        next.push(row);
      }
      return { ...x, no_disponible: next };
    });
  const setJef = (i: number, patch: Partial<{ anio: string; curso: string }>) =>
    setF((x) => ({ ...x, jef_hist: x.jef_hist.map((y, k) => (k === i ? { ...y, ...patch } : y)) }));
  const teachers = users.filter((u) => u.status !== 'inactive').sort((a, b) => `${str(a.apellidos)} ${str(a.nombres)}`.localeCompare(`${str(b.apellidos)} ${str(b.nombres)}`, 'es'));
  const linkUser = (id: string) => {
    const u = users.find((x) => x.id === id);
    setF((x) => ({ ...x, user_id: id, nombre: u && !x.nombre ? `${str(u.nombres)} ${str(u.apellidos)}`.trim() : x.nombre }));
  };
  const save = async () => {
    const id = record?.id ?? newId('stt_');
    const jef_hist: Record<string, string> = {};
    for (const j of f.jef_hist) {
      const y = j.anio.trim();
      if (/^20\d{2}$/.test(y) && j.curso.trim()) jef_hist[y] = j.curso.trim().slice(0, 60);
    }
    const data = {
      ...(record ?? {}),
      anio,
      nombre: f.nombre.trim(),
      codigo: f.codigo.trim(),
      user_id: f.user_id,
      depto: f.depto.trim(),
      ciclo: f.ciclo.trim(),
      vacante: f.vacante,
      cargo: f.cargo.trim(),
      asistente: f.asistente,
      sep_funciones: sepFunciones,
      contrato_anterior: contratoAnterior,
      jef_hist,
      obs: f.obs,
      otras: f.otras,
      no_disponible: f.no_disponible,
      horas,
    };
    commit([{ table: 'staffing_teachers', op: 'upsert', id, expectedRev: record?.rev ?? 0, data }], 'Docente guardado.');
    onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Quitar a este docente de la dotación del año? Sus asignaciones quedan sin docente.')) return;
    commit([{ table: 'staffing_teachers', op: 'delete', id: record.id, expectedRev: record.rev }], 'Docente quitado.');
    onClose();
  };
  return (
    <Modal title={title ?? (record ? 'Ficha del docente' : 'Nuevo docente')} onClose={onClose} wide>
      <div className="form">
        <div className="m-saldo" role="status" aria-label={`Saldo ${anio}`}>
          <span>
            Contrato <strong>{fmtN(carga.contrato)} h</strong>
          </span>
          <span>
            Aula asignada <strong>{fmtN(carga.aula)} h</strong>
          </span>
          <span className={libres < 0 ? 'is-high' : ''}>
            {libres < 0 ? 'Sobre el máximo' : 'Disponibles'} <strong>{fmtN(Math.abs(libres))} h</strong> de {carga.max}
          </span>
          <span className="muted">{f.vacante ? 'Cargo vacante' : f.user_id ? 'Con cuenta vinculada' : 'Sin cuenta'}</span>
        </div>
        <div className="row wrap">
          <TextInput label="Nombre" value={f.nombre} onChange={(v) => setF((x) => ({ ...x, nombre: v }))} />
          <TextInput label="Código (como en la dotación, opcional)" value={f.codigo} placeholder="APELLIDO-N" onChange={(v) => setF((x) => ({ ...x, codigo: v }))} />
          <Select label="Cuenta en la plataforma" value={f.user_id} placeholder="Sin cuenta" onChange={linkUser} options={teachers.map((u) => ({ value: u.id, label: `${str(u.apellidos)} ${str(u.nombres)}`.trim() || str(u.email) }))} />
        </div>
        <div className="row wrap">
          <TextInput label="Departamento" value={f.depto} onChange={(v) => setF((x) => ({ ...x, depto: v }))} />
          <TextInput label="Ciclo" value={f.ciclo} onChange={(v) => setF((x) => ({ ...x, ciclo: v }))} />
        </div>
        <TextInput label="Función (asistentes de la educación)" value={f.cargo} placeholder="Ej.: Fonoaudióloga, Asistente de aula, Inspector/a" onChange={(v) => setF((x) => ({ ...x, cargo: v.slice(0, 60) }))} />
        {record?.pie_prof === true ? (
          <p className="small muted">Profesional PIE: sus horas por curso se cargan con el formato de la vista PIE.</p>
        ) : (
          <Check label="Es asistente de la educación (no docente)" checked={esAsistente({ id: '', depto: f.depto, cargo: f.cargo, asistente: f.asistente })} onChange={(v) => setF((x) => ({ ...x, asistente: v }))} />
        )}
        <Check label="Cargo vacante" checked={f.vacante} onChange={(v) => setF((x) => ({ ...x, vacante: v }))} />
        <fieldset className="hours-grid">
          <legend>Horas de contrato (total {fmtN(total)} de 44)</legend>
          {(Object.keys(HOUR_LABEL) as HourKey[]).map((k) => (
            <TextInput key={k} label={HOUR_LABEL[k]} value={f.horas[k]} onChange={(v) => setF((x) => ({ ...x, horas: { ...x.horas, [k]: v } }))} />
          ))}
        </fieldset>
        {!hoursOk || !totalOk ? <div className="alert warn">Cada tipo de hora debe estar entre 0 y 44, y el total no puede superar 60.</div> : total > 44 ? <div className="alert warn">El contrato total supera las 44 horas semanales: revise la ficha.</div> : null}
        <div className="row wrap">
          <TextInput label="Horas SEP en funciones" value={f.sep_funciones} placeholder="0" onChange={(v) => setF((x) => ({ ...x, sep_funciones: v }))} />
          <TextInput label="Contrato año anterior (h)" value={f.contrato_anterior} placeholder="Opcional" onChange={(v) => setF((x) => ({ ...x, contrato_anterior: v }))} />
        </div>
        {!sepFuncionesOk || !contratoAntOk ? <div className="alert warn">Las horas SEP en funciones y el contrato del año anterior deben estar entre 0 y 44.</div> : null}
        <fieldset className="m-nd">
          <legend>Historial de jefaturas por año</legend>
          {f.jef_hist.map((j, i) => (
            <div key={i} className="m-jef__row" role="group" aria-label={`Jefatura anterior ${i + 1}`}>
              <input className="m-input m-input--num" aria-label="Año" placeholder="2026" maxLength={4} value={j.anio} onChange={(e) => setJef(i, { anio: e.target.value })} />
              <input className="m-input" aria-label="Curso" placeholder="Ej.: 1° Medio A" maxLength={60} value={j.curso} onChange={(e) => setJef(i, { curso: e.target.value })} />
              <button type="button" className="ghost danger" onClick={() => setF((y) => ({ ...y, jef_hist: y.jef_hist.filter((_, k) => k !== i) }))}>
                Quitar
              </button>
            </div>
          ))}
          <button
            type="button"
            className="ghost"
            onClick={() => setF((x) => ({ ...x, jef_hist: [...x.jef_hist, { anio: String(anio - 1), curso: '' }] }))}
          >
            Agregar jefatura anterior
          </button>
          {jefHistOk ? null : <div className="alert warn">Cada año del historial debe tener formato AAAA (2000–2099) y no repetirse.</div>}
        </fieldset>
        <TextArea label="Otras funciones" value={f.otras} onChange={(v) => setF((x) => ({ ...x, otras: v }))} rows={2} />
        <fieldset className="m-nd">
          <legend>No disponible (los horarios no usan estas horas)</legend>
          {f.no_disponible.map((x, i) => (
            <div key={i} className="m-nd__row" role="group" aria-label={`No disponible ${i + 1}`}>
              <select aria-label="Día" value={x.dia} onChange={(e) => setNd(i, { dia: Number(e.target.value) })}>
                {DIAS.map((d, k) => (
                  <option key={d} value={k}>
                    {d}
                  </option>
                ))}
              </select>
              <input type="time" aria-label="Desde" value={x.ini} onChange={(e) => setNd(i, { ini: e.target.value })} />
              <input type="time" aria-label="Hasta" value={x.fin} onChange={(e) => setNd(i, { fin: e.target.value })} />
              <input aria-label="Motivo" placeholder="Motivo (opcional)" maxLength={80} value={x.motivo} onChange={(e) => setNd(i, { motivo: e.target.value })} />
              <button type="button" className="ghost danger" onClick={() => setF((y) => ({ ...y, no_disponible: y.no_disponible.filter((_, k) => k !== i) }))}>
                Quitar
              </button>
            </div>
          ))}
          <div className="m-nd__acts">
            <button type="button" className="ghost" disabled={f.no_disponible.length >= 30} onClick={() => setF((x) => ({ ...x, no_disponible: [...x.no_disponible, { dia: 0, ini: '08:00', fin: '13:00', motivo: '' }] }))}>
              Agregar horario no disponible
            </button>
            <button type="button" className="ghost" disabled={f.no_disponible.length >= 30} onClick={() => addNdRange('08:00', '14:00', 'No disponible mañana')}>
              No disp. mañana
            </button>
            <button type="button" className="ghost" disabled={f.no_disponible.length >= 30} onClick={() => addNdRange('14:30', '20:00', 'No disponible tarde')}>
              No disp. tarde
            </button>
          </div>
          {ndOk ? null : <div className="alert warn">En cada horario, «Hasta» debe ser posterior a «Desde».</div>}
        </fieldset>
        <TextArea label="Observaciones" value={f.obs} onChange={(v) => setF((x) => ({ ...x, obs: v }))} rows={2} />
        <div className="row between">
          {record ? (
            <button className="ghost danger" onClick={remove}>
              Quitar de la dotación
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={save} disabled={!f.nombre.trim() || !hoursOk || !totalOk || !sepFuncionesOk || !contratoAntOk || !jefHistOk || !ndOk}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

const llano = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
/** Franja que ya existe escrita de otra manera («electivo 1» por «Electivo 1»); vacío si no hay o si es idéntica. */
export const franjaParecida = (nombre: string, existentes: string[]): string => (existentes.includes(nombre.trim()) ? '' : (existentes.find((x) => x && llano(x) === llano(nombre)) ?? ''));

export interface AssignmentPreset {
  asignatura?: string;
  cursos?: string[];
  franja?: string;
  horas?: number;
  docente_id?: string;
}

export interface TeacherOption {
  id: string;
  label: string;
  apellido: string;
}

export function AssignmentEditor({ anio, record, preset, teachers, courses, subjects, spaces, onClose }: { anio: number; record: Rec | null; preset?: AssignmentPreset; teachers: TeacherOption[]; courses: Pick<Curso, 'id' | 'nombre' | 'ciclo'>[]; subjects: Pick<Asignatura, 'id' | 'nombre'>[]; spaces?: Pick<Espacio, 'id' | 'nombre'>[]; onClose: () => void }) {
  const { commit } = useApp();
  const s = useStaffing();
  const [f, setF] = useState({
    asignatura: str(record?.asignatura) || preset?.asignatura || 'len',
    nombre: str(record?.nombre),
    tipo: (str(record?.tipo) || 'SR') as HourType,
    horas: record ? fmtN(Number(record.horas) || 0) : preset?.horas ? fmtN(preset.horas) : '',
    cursos: record ? arr(record.cursos) : (preset?.cursos ?? []),
    docente_id: record ? str(record.docente_id) : (preset?.docente_id ?? ''),
    franja: record ? str(record.franja) : (preset?.franja ?? ''),
    horas_franja: record && record.horas_franja !== null && record.horas_franja !== undefined ? fmtN(Number(record.horas_franja) || 0) : '',
    espacio: str(record?.espacio),
    bloque: record?.bloque === 1 || record?.bloque === 2 || record?.bloque === 3 ? String(record.bloque) : '',
  });
  const horas = Number(f.horas.replace(',', '.'));
  const horasFranja = f.horas_franja.trim() === '' ? null : Number(f.horas_franja.replace(',', '.'));
  const valid = !(f.franja.trim() && franjaParecida(f.franja, s.assignments.map((a) => str(a.franja)))) && f.cursos.length > 0 && Number.isFinite(horas) && horas > 0 && horas <= 44 && (horasFranja === null || (Number.isFinite(horasFranja) && horasFranja >= 0 && horasFranja <= 44));
  const docente = s.teacherById.get(f.docente_id);
  const saldo = docente ? saldoProyectado(docente, s.assignments, s.tbl, { tipo: f.tipo, horas, ...(record ? { actual: record.id } : {}) }) : null;
  const franjas = [...new Set(s.assignments.map((a) => str(a.franja)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  const parecida = f.franja.trim() ? franjaParecida(f.franja, franjas) : '';
  const ciclos = [...new Set(courses.map((c) => c.ciclo))];
  const toggle = (id: string) => setF((x) => ({ ...x, cursos: x.cursos.includes(id) ? x.cursos.filter((c) => c !== id) : [...x.cursos, id] }));
  const save = async () => {
    const id = record?.id ?? newId('sta_');
    const data = {
      ...(record ?? {}),
      anio,
      asignatura: f.asignatura,
      nombre: f.nombre.trim(),
      tipo: f.tipo,
      horas,
      cursos: f.cursos,
      docente_id: f.docente_id,
      franja: f.franja.trim(),
      horas_franja: f.franja.trim() ? horasFranja : null,
      espacio: f.espacio,
      bloque: f.bloque ? Number(f.bloque) : null,
    };
    commit([{ table: 'staffing_assignments', op: 'upsert', id, expectedRev: record?.rev ?? 0, data }], 'Asignación guardada.');
    onClose();
  };
  const remove = async () => {
    if (!record) return;
    commit([{ table: 'staffing_assignments', op: 'delete', id: record.id, expectedRev: record.rev }], 'Asignación eliminada.');
    onClose();
  };
  return (
    <Modal title={record ? 'Editar asignación' : 'Nueva asignación'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <Select label="Asignatura" value={f.asignatura} onChange={(v) => setF((x) => ({ ...x, asignatura: v }))} options={subjects.map((s) => ({ value: s.id, label: s.nombre }))} />
          <TextInput label="Nombre (electivo o taller, opcional)" value={f.nombre} onChange={(v) => setF((x) => ({ ...x, nombre: v }))} />
        </div>
        <div className="row wrap">
          <TextInput label="Horas" value={f.horas} onChange={(v) => setF((x) => ({ ...x, horas: v }))} />
          <div className="field">
            <span className="field-label">Tipo de hora</span>
            <span className="seg-buttons" role="group" aria-label="Tipo de hora">
              {HOUR_TYPES.map((ty) => (
                <button key={ty} className={`seg-btn ${f.tipo === ty ? 'on' : ''}`} aria-pressed={f.tipo === ty} onClick={() => setF((x) => ({ ...x, tipo: ty }))}>
                  <Dot type={ty} />
                  {ty}
                </button>
              ))}
            </span>
          </div>
          <Select label="Docente" value={f.docente_id} placeholder="Sin docente" onChange={(v) => setF((x) => ({ ...x, docente_id: v }))} options={teachers.slice().sort((a, b) => a.apellido.localeCompare(b.apellido, 'es')).map((r) => ({ value: r.id, label: r.label }))} />
        </div>
        {saldo ? (
          <p className={`m-saldo ${saldo.despues < 0 ? 'is-high' : ''}`} role="status">
            Saldo {saldo.tipo} de {str(docente?.nombre)}: <strong>{fmtN(saldo.antes)} h</strong> → <strong>{fmtN(saldo.despues)} h</strong>
            {saldo.despues < 0 ? ` · supera su máximo de ${saldo.max} h de aula` : ` disponibles de ${saldo.max}`}
          </p>
        ) : null}
        <div className="field">
          <span className="field-label">Cursos ({f.cursos.length})</span>
          {courses.length === 0 ? <p className="small muted">Este año aún no tiene cursos configurados.</p> : null}
          {ciclos.map((ci) => (
            <div key={ci || 'sin-ciclo'} className="chips-row" role="group" aria-label={ci || 'Cursos'}>
              {courses
                .filter((c) => c.ciclo === ci)
                .map((c) => (
                  <button key={c.id} className={`chip ${f.cursos.includes(c.id) ? 'active' : ''}`} aria-pressed={f.cursos.includes(c.id)} onClick={() => toggle(c.id)}>
                    {c.nombre}
                  </button>
                ))}
            </div>
          ))}
        </div>
        <div className="row wrap">
          <TextInput label="Franja (electivos o grupos que van a la misma hora, opcional)" value={f.franja} onChange={(v) => setF((x) => ({ ...x, franja: v }))} />
          {parecida ? (
            <p className="small">
              Ya existe «{parecida}».{' '}
              <button type="button" className="link" onClick={() => setF((x) => ({ ...x, franja: parecida }))}>
                Usar esa franja
              </button>
            </p>
          ) : f.franja.trim() && franjas.includes(f.franja.trim()) ? (
            <p className="small muted">Se suma a la franja «{f.franja.trim()}».</p>
          ) : null}
          {f.franja.trim() ? <TextInput label="Horas de la franja en el horario (opcional)" value={f.horas_franja} onChange={(v) => setF((x) => ({ ...x, horas_franja: v }))} /> : null}
          <Select
            label="Largo de bloque (opcional)"
            value={f.bloque}
            placeholder="Según la asignatura"
            onChange={(v) => setF((x) => ({ ...x, bloque: v }))}
            options={[
              { value: '1', label: '1 hora' },
              { value: '2', label: '2 horas' },
              { value: '3', label: '3 horas' },
            ]}
          />
          {spaces?.length ? <Select label="Sala (opcional)" value={f.espacio} placeholder="Según la asignatura o el curso" onChange={(v) => setF((x) => ({ ...x, espacio: v }))} options={spaces.map((e) => ({ value: e.id, label: e.nombre }))} /> : null}
        </div>
        <div className="row between">
          {record ? (
            <button className="ghost danger" onClick={remove}>
              Eliminar asignación
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={save} disabled={!valid}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
