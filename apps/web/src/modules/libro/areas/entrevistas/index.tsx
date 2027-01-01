/** Área «Entrevistas» del Libro (docs/09): `/libro/entrevistas[/<sección>[/<id>]]`. */
import { useEffect, useState } from 'react';
import { ArrowLeft, Plus, Printer } from 'lucide-react';
import { solicitudesDe } from '../../../../lib/libroEntrevistas';
import { todayIso } from '../../../../lib/dates';
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { Page, Status } from '../../../../ui/kit';
import { usePrintSheets } from '../../../../ui/hojas';
import { MenuEnc } from '../../../../ui/MenuEnc';
import { useRecordado } from '../../../../ui/recordar';
import { navigate } from '../../../../ui/router';
import { Solicitudes } from './Acceso';
import { Agenda } from './Agenda';
import { Cartas, emiteCartas } from '../cartas/Cartas';
import { CitaModal } from './Cita';
import { href, ruta, useDatos } from './datos';
import { FichaEnBlanco, FichaEntrevista, HistorialEstudiante } from './Ficha';
import { HojaAgenda } from './HojaAgenda';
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
  const hoy = todayIso();
  const crea = can(user, 'libro.create_events');
  const [agendar, setAgendar] = useState(false);
  const [hojas, imprimir] = usePrintSheets<string>((x) => <HojaAgenda d={d} dia={x} />);
  const tabs = [
    { id: '', label: 'Agenda' },
    { id: 'registro', label: 'Registro' },
    { id: 'cartas', label: 'Cartas' },
    { id: 'jefes', label: 'Profesores jefes' },
    { id: 'solicitudes', label: pendientes ? `Reservadas (${pendientes})` : 'Reservadas' },
  ];
  const tab = tabs.some((t) => t.id === seccion) ? seccion : '';
  const generar = tab === 'cartas' && id === 'generar';
  return (
    <Page
      title="Entrevistas"
      actions={
        <>
          {tab === 'cartas' ? (
            generar ? (
              <button className="btn" onClick={() => navigate(ruta('cartas'))}>
                <ArrowLeft size={15} aria-hidden="true" /> Volver a las cartas
              </button>
            ) : emiteCartas(user) ? (
              <button className="btn" onClick={() => navigate(ruta('cartas', 'generar'))}>
                <Plus size={15} aria-hidden="true" /> Generar cartas
              </button>
            ) : null
          ) : crea ? (
            <>
              <button className="btn" onClick={() => setAgendar(true)}>
                <Plus size={15} aria-hidden="true" /> Agendar
              </button>
              <a className="btn" href={`${href('registrar')}${tab === '' && dia < hoy ? `?fecha=${dia}` : ''}`}>
                <Plus size={15} aria-hidden="true" /> Registrar
              </a>
            </>
          ) : null}
          {/* Las otras pestañas imprimen su propia lista. */}
          {tab === '' ? (
            <MenuEnc
              label="Imprimir"
              derecha
              rotulo={
                <>
                  <Printer size={15} aria-hidden="true" /> Imprimir
                </>
              }
            >
              {(cerrar) => (
                <>
                  <button type="button" disabled={d.loading} onClick={() => (cerrar(), imprimir([dia]))}>
                    Agenda<small>Lo que se ve en pantalla</small>
                  </button>
                  <button type="button" onClick={() => (cerrar(), navigate(ruta('ficha-en-blanco')))}>
                    Ficha en blanco<small>Para completar a mano</small>
                  </button>
                </>
              )}
            </MenuEnc>
          ) : null}
        </>
      }
    >
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <Pestanas label="Secciones de entrevistas" opciones={tabs} value={tab} onChange={(t) => navigate(t ? ruta(t) : ruta())} />
      {tab === '' ? <Agenda d={d} dia={dia} setDia={setDia} /> : null}
      {tab === 'registro' ? <Registro d={d} /> : null}
      {tab === 'cartas' ? <Cartas generar={generar} /> : null}
      {tab === 'jefes' ? <Jefes d={d} courseId={id} /> : null}
      {tab === 'solicitudes' ? <Solicitudes d={d} /> : null}
      {agendar ? <CitaModal fecha={dia >= hoy ? dia : hoy} onClose={() => setAgendar(false)} /> : null}
      {hojas}
    </Page>
  );
}
