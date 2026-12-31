/** Ocupación de espacios: qué curso usa cada sala o recinto, por día y bloque, según los horarios por curso. */
import { LayoutGrid } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DIAS_CORTOS } from '../../lib/horarioDocente';
import { choques, ocupacion, resumenEspacios } from '../../lib/horariosCurso';
import { roomTypeLabel } from '../../lib/mantenimiento';
import { Status } from '../../ui/kit';
import { useRecordado } from '../../ui/recordar';
import { BloqueDialog, BloqueReferencia, celdaDe, SALA_KEY, useCelda } from './Bloque';
import { horarioCtx, WeekGrid } from './cargaParts';
import { Chip, MantPage, PanelTitle } from './parts';
import { useStaffing } from './useStaffing';

export function Ocupacion() {
  const s = useStaffing();
  const { plan, units, sessions, codes } = s;
  const [pick, setPick] = useRecordado(SALA_KEY, '');
  const [sedeFilter, setSedeFilter] = useRecordado('dotacion/Ocupacion.sedeFilter', '');
  const todas = useMemo(() => resumenEspacios({ plan, units, sessions, codes }), [plan, units, sessions, codes]);
  const multiSede = plan.sedes.length > 1;
  const filas = useMemo(() => (multiSede && sedeFilter ? todas.filter((f) => f.espacio.sede === sedeFilter) : todas), [todas, multiSede, sedeFilter]);
  const fila = filas.find((f) => f.espacio.id === pick) ?? filas[0];
  const items = useMemo(() => (fila ? ocupacion(fila.espacio.id, { plan, units, sessions, codes }) : []), [fila, plan, units, sessions, codes]);
  const [celda, setCelda] = useCelda();
  const [sesion, setSesion] = useState('');
  const conflictos = useMemo(() => choques(horarioCtx(s)), [plan, units, sessions, s.teachers, s.actividades, codes, s.fet]); // eslint-disable-line react-hooks/exhaustive-deps
  const bloque = sessions.find((x) => x.id === sesion);
  const abrir = (id: string) => {
    const x = sessions.find((y) => y.id === id);
    if (x) setCelda(celdaDe(s, x));
    setSesion(id);
  };
  return (
    <MantPage title="Ocupación de espacios" lede="Qué curso está en cada sala y recinto, bloque por bloque y por sede. Abra un bloque para ver quién la ocupa, si queda lugar y la siguiente hora libre.">
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      {multiSede ? (
        <div className="m-toolbar">
          <span className="m-segs" role="group" aria-label="Filtrar por sede">
            <button className="m-seg" aria-pressed={!sedeFilter} onClick={() => setSedeFilter('')}>
              Todas las sedes ({todas.length})
            </button>
            {plan.sedes.map((sd) => (
              <button key={sd.id} className="m-seg" aria-pressed={sedeFilter === sd.id} onClick={() => setSedeFilter(sd.id)}>
                {sd.nombre} ({todas.filter((f) => f.espacio.sede === sd.id).length})
              </button>
            ))}
          </span>
        </div>
      ) : null}
      {fila ? (
        <section className="m-panel" aria-label={`Ocupación de ${fila.espacio.nombre}`}>
          <div className="m-toolbar m-toolbar--between">
            <div className="m-oc-sel">
              <select className="m-input m-picker__sel" aria-label="Espacio" value={fila.espacio.id} onChange={(e) => setPick(e.target.value)}>
                {filas.map((f) => (
                  <option key={f.espacio.id} value={f.espacio.id}>
                    {f.espacio.nombre} · {f.sede} ({roomTypeLabel(f.espacio.tipo)})
                  </option>
                ))}
              </select>
            </div>
            <div className="m-hc-chips">
              <Chip>{fila.sede}</Chip>
              <Chip>Capacidad: {fila.espacio.capacidad} curso(s) a la vez</Chip>
              <Chip>Uso: {fila.total} h pedagógicas por semana</Chip>
            </div>
          </div>
          <BloqueReferencia s={s} vista="sala" actual={fila.espacio.id} />
          <div className="m-scroll">
            <WeekGrid items={items} onSesion={abrir} choques={conflictos} foco={celda} />
          </div>
        </section>
      ) : null}
      <section className="m-panel">
        <PanelTitle icon={<LayoutGrid size={18} aria-hidden="true" />}>Resumen de espacios</PanelTitle>
        <div className="m-table-wrap">
          <table className="m-table">
            <thead>
              <tr>
                <th>Espacio</th>
                <th>Sede</th>
                <th>Tipo</th>
                <th>Cursos que la tienen como sala</th>
                {DIAS_CORTOS.map((d) => (
                  <th key={d}>{d}</th>
                ))}
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.espacio.id}>
                  <td>
                    <button
                      className="m-link"
                      onClick={() => {
                        setPick(f.espacio.id);
                        window.scrollTo({ top: 0 });
                      }}
                    >
                      {f.espacio.nombre}
                    </button>
                  </td>
                  <td>{f.sede}</td>
                  <td>{roomTypeLabel(f.espacio.tipo)}</td>
                  <td>{f.cursos.join(', ') || '—'}</td>
                  {f.porDia.map((n, i) => (
                    <td key={i}>{n || ''}</td>
                  ))}
                  <td>
                    <strong>{f.total || ''}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {bloque ? <BloqueDialog s={s} x={bloque} motivo={conflictos.get(bloque.id)} vista="sala" onClose={() => setSesion('')} /> : null}
    </MantPage>
  );
}
