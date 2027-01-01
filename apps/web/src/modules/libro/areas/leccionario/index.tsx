/** Área «Leccionario»: las clases del mes según el horario y lo anotado en cada una. */
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { asignaturaDeTexto, idApunte, type Clave } from '../../../../lib/apuntes';
import { suspensionFor } from '../../../../lib/cobertura';
import { formatDate, todayIso } from '../../../../lib/dates';
import { monthLabel } from '../../../../lib/evaluaciones';
import { clasesDe, filasDelMes } from '../../../../lib/leccionario';
import { schoolWeek } from '../../../../lib/semanas';
import { personName, str, useApp, useTables } from '../../../../ui/context';
import { Compartir, ElegirCompartido, ElegirMateria, EstadoGuardado, LETRERO, useApuntes, useCompartidos, useMateria } from '../../apuntes';
import { Card, Empty, Page, Status } from '../../ui';
import { FormClase } from './FormClase';
import { EnTitulo, NavLista } from '../../../../ui/Fecha';

export default function Area() {
  return <Leccionario />;
}

/** Con `cursoFijo` va dentro de la ficha del curso. */
export function Leccionario({ cursoFijo }: { cursoFijo?: string }) {
  const { user, info } = useApp();
  const a = useApuntes();
  const ges = useTables(['class_suspensions', 'school_weeks']);
  const m = useMateria(a, cursoFijo ? { curso: cursoFijo } : {});
  const hoy = todayIso();
  const enElAnio = hoy.startsWith(String(info.activeYear));
  const [mes, setMes] = useState(enElAnio ? hoy.slice(0, 7) : `${info.activeYear}-12`);
  const [abierta, setAbierta] = useState<{ fecha: string; bloque: string } | null>(null);
  const [otra, setOtra] = useState('');
  const c = useCompartidos(a, 'clases');
  const ajena = cursoFijo ? undefined : c.elegido;
  const k: Clave = ajena
    ? { kind: 'clases', course_id: str(ajena.course_id), asignatura: str(ajena.asignatura), periodo: str(ajena.periodo), author_id: str(ajena.author_id) }
    : { kind: 'clases', course_id: m.curso, asignatura: m.asignatura, periodo: mes, author_id: user.id };
  const curso = a.curso.get(k.course_id);
  const rec = a.recs.find((r) => r.id === idApunte(k));
  const catalogo = a.catalogo(curso);
  const bloques = ajena ? [] : a.bloques.filter((b) => b.user_id === user.id && b.type === 'clase' && b.course_id === k.course_id && asignaturaDeTexto(str(b.subject), catalogo)?.id === k.asignatura);
  const weeks = ges.data.school_weeks ?? [];
  const filas = filasDelMes({
    mes: k.periodo,
    hasta: ajena ? `${k.periodo}-31` : hoy,
    bloques,
    clases: clasesDe(rec),
    sinClases: (fecha, b) => {
      const w = weeks.length ? schoolWeek(weeks, fecha) : null;
      return (weeks.length > 0 && (!w || !w.lectiva)) || !!suspensionFor({ suspensions: ges.data.class_suspensions ?? [] }, b.course_id, fecha, b.start, b.end);
    },
  });
  const oa = (id: string) => a.index?.oa.get(id)?.codigo ?? id;
  const elegida = k.course_id && k.asignatura;
  const imprimir = elegida ? (
    <button type="button" className="ghost" onClick={() => window.print()}>
      <Printer size={16} aria-hidden="true" /> Imprimir
    </button>
  ) : null;
  const meses = Array.from({ length: 10 }, (_, i) => `${info.activeYear}-${String(i + 3).padStart(2, '0')}`).concat(mes < `${info.activeYear}-03` ? [mes] : []).sort();
  // Anotar otra fecha parte en el mes que se mira.
  const otraFecha = otra.startsWith(mes) ? otra : mes === hoy.slice(0, 7) ? hoy : `${mes}-01`;
  const cuerpo = (
    <>
      {ajena ? null : (
        <EnTitulo>
          <NavLista label="Mes" pasos={['Mes anterior', 'Mes siguiente']} value={mes} onChange={setMes} opciones={meses.map((x) => ({ id: x, label: monthLabel(x) }))} />
        </EnTitulo>
      )}
      <div className="alert info">{LETRERO}</div>
      <Status loading={a.cargando} error={a.error} onRetry={a.refresh} />
      <Card>
        <div className="row wrap filters">
          {cursoFijo ? null : <ElegirCompartido a={a} c={c} propio="Mis clases" periodo={monthLabel} />}
          {ajena ? null : (
            <>
              <ElegirMateria a={a} m={m} fijo={!!cursoFijo} />
              {elegida ? <Compartir a={a} k={k} /> : null}
              {cursoFijo ? imprimir : null}
            </>
          )}
        </div>
        {!elegida ? <Empty>Elija {cursoFijo ? 'la asignatura' : 'el curso y la asignatura'}. También puede anotar cada clase desde «Mi día».</Empty> : null}
        {elegida && !ajena ? (
          <div className="ap-barra">
            <label className="row">
              Anotar otra fecha
              <input type="date" aria-label="Fecha de la clase" min={`${info.activeYear}-01-01`} max={`${info.activeYear}-12-31`} value={otraFecha} onChange={(e) => (setOtra(e.target.value), e.target.value.startsWith(`${info.activeYear}-`) && setMes(e.target.value.slice(0, 7)))} />
            </label>
            <button type="button" className="lib-btn" disabled={!otraFecha.startsWith(String(info.activeYear))} onClick={() => setAbierta({ fecha: otraFecha, bloque: '' })}>
              Anotar
            </button>
            <EstadoGuardado />
          </div>
        ) : null}
        {elegida && !filas.length ? <Empty>Sin clases en este mes.</Empty> : null}
        {elegida
          ? filas.map((f) => (
              <div key={`${f.fecha} ${f.bloque}`} className="ap-dia">
                <b>
                  {formatDate(f.fecha, true)}
                  {f.hora ? <small>{f.hora}</small> : null}
                </b>
                <div>
                  {f.clase ? (
                    <>
                      {f.clase.objetivo ? (
                        <p>
                          <strong>Objetivo:</strong> {f.clase.objetivo}
                        </p>
                      ) : null}
                      {f.clase.hecho ? <p>{f.clase.hecho}</p> : null}
                      {f.clase.pendiente ? (
                        <p>
                          <strong>Pendiente:</strong> {f.clase.pendiente}
                        </p>
                      ) : null}
                      {f.clase.oas.length ? <p className="muted small">{f.clase.oas.map(oa).join(' · ')}</p> : null}
                    </>
                  ) : (
                    <p className="muted">Sin anotación</p>
                  )}
                </div>
                {ajena ? null : (
                  <button type="button" className="lib-btn sm" aria-label={`${f.clase ? 'Editar' : 'Anotar'} clase del ${formatDate(f.fecha)}${f.bloque ? `, ${f.bloque}` : ''}`} onClick={() => setAbierta(f)}>
                    {f.clase ? 'Editar' : 'Anotar'}
                  </button>
                )}
              </div>
            ))
          : null}
      </Card>
      {abierta && curso ? <FormClase curso={curso} fecha={abierta.fecha} bloque={abierta.bloque} asignatura={k.asignatura} onClose={() => setAbierta(null)} /> : null}
    </>
  );
  if (cursoFijo) return cuerpo;
  return (
    <Page title="Leccionario" subtitle={ajena ? `${personName(a.users.get(k.author_id))} · ${str(curso?.name)} · ${a.nombre(k.asignatura)}` : 'Qué se hizo en cada clase, para su propio seguimiento'} actions={imprimir}>
      {cuerpo}
    </Page>
  );
}
