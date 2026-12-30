/** Pestaña del estudiante: retiros, certificados e informes al hogar del año. Se editan en su propia pantalla. */
import { datosCertificado, tituloCertificado } from '../../../lib/certificados';
import { formatDate } from '../../../lib/dates';
import { SEMESTRES } from '../../../lib/informesHogar';
import { esTramite, nombreLista } from '../../../lib/libroRegistro';
import { detalleRetiro, puedeRetirar } from '../../../lib/libroRetiros';
import { can } from '../../../lib/nav';
import type { Rec } from '../../../lib/sync';
import { str, useApp, useTables } from '../../../ui/context';
import { Badge, Empty } from '../../../ui/kit';
import { Autorizados } from './retiros';

const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export default function PestanaTramites({ student }: { student: Rec }) {
  const { user } = useApp();
  const t = useTables(['student_events']);
  const l = (t.data.student_events ?? []).filter((e) => e.student_id === student.id && esTramite(e)).sort((a, b) => str(b.date).localeCompare(str(a.date)));
  const texto = (e: Rec) => {
    if (e.kind === 'salida') {
      const x = detalleRetiro(e);
      return ['Retiro', `Salió a las ${x.hora_salida}${x.hora_regreso ? ` y volvió a las ${x.hora_regreso}` : ''} con ${x.retira_nombre}. ${x.motivo}`];
    }
    if (e.kind === 'certificado') return [`${tituloCertificado(datosCertificado(e).tipo ?? '')}, folio ${datosCertificado(e).folio}`, datosCertificado(e).finalidad ?? ''];
    return [`Informe al hogar · ${SEMESTRES.find((s) => s.id === obj(e.details).periodo)?.label ?? ''}`, e.status === 'listo' ? 'Listo para entregar' : 'Borrador'];
  };
  return (
    <div className="lib-grid2">
      <section className="lib-card">
        <h2 className="lib-h2">Autorizados a retirar</h2>
        <Autorizados student={student} />
      </section>
      <section className="lib-card">
        <h2 className="lib-h2">Retiros, certificados e informes</h2>
        {l.length === 0 ? <Empty>Sin trámites este año.</Empty> : null}
        <ul className="ca-lista">
          {l.map((e) => (
            <li key={e.id} className="sin-marca">
              <div className="dato">
                <strong>{texto(e)[0]}</strong>
                <span className="linea1">
                  {formatDate(e.date)}
                  {e.status === 'anulado' ? <Badge>Anulado</Badge> : null}
                </span>
                <span className="muted small">{texto(e)[1]}</span>
              </div>
            </li>
          ))}
        </ul>
        <div className="ca-barra">
          {puedeRetirar(user) ? (
            <a className="lib-btn sm" href="#/libro/retiros" aria-label={`Ir a Retiros por ${nombreLista(student)}`}>
              Ir a Retiros
            </a>
          ) : null}
          {can(user, 'libro.edit_fichas') ? (
            <a className="lib-btn sm" href="#/libro/cartas/certificados">
              Emitir certificado
            </a>
          ) : null}
        </div>
      </section>
    </div>
  );
}
