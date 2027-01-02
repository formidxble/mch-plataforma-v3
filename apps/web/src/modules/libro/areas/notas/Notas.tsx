/** Cuerpo de «Mis notas»: lo usan la página del área y la pestaña del curso. */
import { useState } from 'react';
import { idApunte, semestreDe, type Clave } from '../../../../lib/apuntes';
import { todayIso } from '../../../../lib/dates';
import { nombreLista } from '../../../../lib/libroRegistro';
import { enNomina } from '../../../../lib/pasoCurso';
import { str, useApp, useTables } from '../../../../ui/context';
import { Compartir, ElegirCompartido, ElegirMateria, LETRERO, useApuntes, useCompartidos, useMateria } from '../../apuntes';
import { Card, Empty, Status } from '../../ui';
import { Planilla } from './Planilla';
import { EnTitulo, Periodos } from '../../../../ui/Fecha';

const SEMESTRE = { s1: '1° semestre', s2: '2° semestre' } as const;

export function Notas({ cursoFijo }: { cursoFijo?: string }) {
  const { user, info } = useApp();
  const a = useApuntes();
  const st = useTables(['students']);
  const ev = useTables(['evaluations']);
  const m = useMateria(a, cursoFijo ? { curso: cursoFijo } : {});
  const [periodo, setPeriodo] = useState<'s1' | 's2'>(() => semestreDe(todayIso()));
  const c = useCompartidos(a, 'notas');
  const ajena = cursoFijo ? undefined : c.elegido;
  const k: Clave = ajena
    ? { kind: 'notas', course_id: str(ajena.course_id), asignatura: str(ajena.asignatura), periodo: str(ajena.periodo), author_id: str(ajena.author_id) }
    : { kind: 'notas', course_id: m.curso, asignatura: m.asignatura, periodo, author_id: user.id };
  const id = idApunte(k);
  const students = (st.data.students ?? []).filter((x) => enNomina(x, info.activeYear) && x.course_id === k.course_id).sort((x, y) => nombreLista(x).localeCompare(nombreLista(y), 'es'));
  return (
    <>
      <div className="alert info">{LETRERO}</div>
      <Status loading={a.cargando} error={a.error ?? st.error} onRetry={a.refresh} />
      {ajena ? null : (
        <EnTitulo>
          <Periodos label="Semestre" value={periodo} onChange={setPeriodo} opciones={[{ id: 's1', label: SEMESTRE.s1 }, { id: 's2', label: SEMESTRE.s2 }]} />
        </EnTitulo>
      )}
      <Card>
        <div className="row wrap filters">
          {cursoFijo ? null : <ElegirCompartido a={a} c={c} propio="Mis notas" periodo={(p) => SEMESTRE[p as 's1'] ?? p} />}
          {ajena ? null : (
            <>
              <ElegirMateria a={a} m={m} fijo={!!cursoFijo} />
              {k.course_id && k.asignatura ? <Compartir a={a} k={k} /> : null}
            </>
          )}
        </div>
        {!k.course_id || !k.asignatura ? <Empty>Elija {k.course_id ? 'la asignatura' : 'el curso y la asignatura'} para abrir su planilla.</Empty> : <Planilla key={id} k={k} rec={a.recs.find((r) => r.id === id)} students={students} evals={ev.data.evaluations ?? []} editable={!ajena} />}
      </Card>
    </>
  );
}
