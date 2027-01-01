/** Agenda de entrevistas para imprimir: el mes, el día o las próximas, con los mismos filtros de la pantalla. */
import { addDays, longDate, todayIso } from '../../../../lib/dates';
import { citadores, citasDe, ESTADO_CITA, estadoCita } from '../../../../lib/libroEntrevistas';
import { MONTHS } from '../../../../lib/semana';
import { str } from '../../../../ui/context';
import { PrintDoc } from '../../../../ui/PrintDoc';
import { useRecordado } from '../../../../ui/recordar';
import type { Datos } from './datos';

export type VistaAgenda = 'mes' | 'dia' | 'proximas';
export const DIAS_PROXIMAS = 30;

export function HojaAgenda({ d, dia }: { d: Datos; dia: string }) {
  const hoy = todayIso();
  const [vista] = useRecordado<VistaAgenda>('entrevistas/Agenda.vista', 'mes');
  const [quien] = useRecordado('entrevistas/Agenda.quien', 'todas');
  const [curso] = useRecordado('entrevistas.curso', '');
  const entra = (f: string) => (vista === 'mes' ? f.startsWith(dia.slice(0, 7)) : vista === 'dia' ? f === dia : f >= hoy && f <= addDays(hoy, DIAS_PROXIMAS));
  const citas = citasDe(d.agreements, { userId: quien === 'todas' ? '' : quien, courseId: curso })
    .filter((a) => entra(str(a.due_date)) && (vista !== 'proximas' || estadoCita(a, hoy) === 'agendada'))
    .sort((a, b) => `${str(a.due_date)} ${str(a.time)}`.localeCompare(`${str(b.due_date)} ${str(b.time)}`));
  const periodo = vista === 'mes' ? `${MONTHS[Number(dia.slice(5, 7)) - 1]} ${dia.slice(0, 4)}` : vista === 'dia' ? longDate(dia) : `Próximos ${DIAS_PROXIMAS} días`;
  const dias = [...new Set(citas.map((a) => str(a.due_date)))];
  return (
    <PrintDoc title="Agenda de entrevistas" subtitle={[periodo, quien === 'todas' ? '' : d.persona(quien), curso ? d.curso(curso) : ''].filter(Boolean).join(' · ')}>
      {citas.length ? (
        <table className="ent-hoja">
          <thead>
            <tr>
              <th>Hora</th>
              <th>Estudiante</th>
              <th>Motivo</th>
              <th>Entrevista</th>
              <th>Estado</th>
            </tr>
          </thead>
          {dias.map((f) => (
            <tbody key={f}>
              <tr className="dia">
                <th colSpan={5}>{longDate(f)}</th>
              </tr>
              {citas
                .filter((a) => a.due_date === f)
                .map((a) => (
                  <tr key={a.id}>
                    <td>{str(a.time) || 'Sin hora'}</td>
                    <td>{[d.estudiante(a.scope_id), d.curso(d.studentsById.get(str(a.scope_id))?.course_id ?? a.course_id)].filter(Boolean).join(' · ')}</td>
                    <td>{str(a.motivo) || str(a.text)}</td>
                    <td>{citadores(a).map((id) => d.persona(id)).filter(Boolean).join(', ') || str(a.responsible_name)}</td>
                    <td>{ESTADO_CITA[estadoCita(a, hoy)]?.label}</td>
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      ) : (
        <p>Sin entrevistas agendadas.</p>
      )}
    </PrintDoc>
  );
}
