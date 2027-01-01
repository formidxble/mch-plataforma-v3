/** Área «Entrevistas» del Libro (docs/09): `/libro/entrevistas[/<sección>[/<id>]]`. */
import { useEffect } from 'react';
import { ClipboardPlus, Printer } from 'lucide-react';
import { solicitudesDe } from '../../../../lib/libroEntrevistas';
import { todayIso } from '../../../../lib/dates';
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { Page, Status } from '../../../../ui/kit';
import { useRecordado } from '../../../../ui/recordar';
import { navigate } from '../../../../ui/router';
import { Solicitudes } from './Acceso';
import { Agenda } from './Agenda';
import { href, ruta, useDatos } from './datos';
import { FichaEnBlanco, FichaEntrevista, HistorialEstudiante } from './Ficha';
import { Jefes } from './Jefes';
import { Registrar } from './Registrar';
import { Registro } from './Registro';
import { Pestanas } from '../../../../ui/elegir';

export default function Area({ path }: { path: string }) {
  const [, , , seccion = '', id = ''] = path.split('/').map(decodeURIComponent);
  if (seccion === 'registrar') return <Registrar studentId={id} />;
  if (seccion === 'cita') return <Registrar citaId={id} />;
  if (seccion === 'ficha') return <FichaEntrevista id={id} />;
  if (seccion === 'ficha-en-blanco') return <FichaEnBlanco studentId={id} />;
  if (seccion === 'historial') return <HistorialEstudiante studentId={id} />;
  if (seccion === 'metas' || seccion === 'correos') return <AConfiguracion id={seccion} />;
  return <Secciones seccion={seccion} id={id} />;
}

/** Metas y correos se editan en un solo lugar: Plantillas y configuración. Los enlaces antiguos llevan ahí. */
function AConfiguracion({ id }: { id: string }) {
  useEffect(() => window.location.replace(`#/libro/configuracion/${id}`), [id]);
  return null;
}

function Secciones({ seccion, id }: { seccion: string; id: string }) {
  const { user } = useApp();
  const d = useDatos();
  const [dia, setDia] = useRecordado('entrevistas/Agenda.dia', () => todayIso());
  const pendientes = solicitudesDe(d.events).filter((x) => x.estado === 'pendiente').length;
  const directivo = can(user, 'libro.edit_fichas');
  const tabs = [
    { id: '', label: 'Agenda' },
    { id: 'registro', label: 'Registro' },
    { id: 'jefes', label: 'Profesores jefes' },
    { id: 'solicitudes', label: pendientes ? `Reservadas (${pendientes})` : 'Reservadas' },
  ];
  const tab = tabs.some((t) => t.id === seccion) ? seccion : '';
  return (
    <Page
      title="Entrevistas"
      subtitle={<>Agenda, registro y copias firmadas. Los compromisos que salen de ellas están en <a href="#/acuerdos">Acuerdos</a>.</>}
      actions={
        <>
          <a className="button-like ghost" href={href('ficha-en-blanco')}>
            <Printer size={16} aria-hidden="true" /> Ficha en blanco
          </a>
          {directivo ? (
            <>
              <a className="button-like ghost" href="#/libro/configuracion/metas">Editar metas</a>
              <a className="button-like ghost" href="#/libro/configuracion/correos">Editar correos</a>
            </>
          ) : null}
          {can(user, 'libro.create_events') ? (
            <a className="button-like" href={`${href('registrar')}${tab === '' && dia < todayIso() ? `?fecha=${dia}` : ''}`}>
              <ClipboardPlus size={16} aria-hidden="true" /> Registrar entrevista
            </a>
          ) : null}
        </>
      }
    >
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <Pestanas label="Secciones de entrevistas" opciones={tabs} value={tab} onChange={(t) => navigate(t ? ruta(t) : ruta())} />
      {tab === '' ? <Agenda d={d} dia={dia} setDia={setDia} /> : null}
      {tab === 'registro' ? <Registro d={d} /> : null}
      {tab === 'jefes' ? <Jefes d={d} courseId={id} /> : null}
      {tab === 'solicitudes' ? <Solicitudes d={d} /> : null}
    </Page>
  );
}
