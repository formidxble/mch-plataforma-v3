/**
 * Casos de convivencia (`/libro/casos`). Los gestiona quien tiene `libro.protocolos`; el responsable y las personas con
 * acceso los leen. El servidor no entrega nada a nadie más.
 */
import { FolderPlus } from 'lucide-react';
import { useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { abierto, cabe, continuar, crearCaso, etiqueta, ETAPAS, numeroDe, proximoPlazo, type Caso, type DatosCaso } from '../../../../lib/libroCasos';
import { nombreLista } from '../../../../lib/libroRegistro';
import { useApp } from '../../../../ui/context';
import { Badge, Card, Empty, Page, Status, TextInput } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { useRecordado } from '../../../../ui/recordar';
import { VerCaso } from './Caso';
import { useCasos } from './datos';
import { EN_BLANCO, FormCaso } from './FormCaso';
import { InsigniaPlazo } from './Plazos';
import { Pildoras } from '../../../../ui/elegir';
import './casos.css';

const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const VISTAS = [
  { id: 'abiertos', label: 'Abiertos' },
  { id: 'cerrados', label: 'Cerrados' },
  { id: 'todos', label: 'Todos' },
];

export default function Casos({ path }: { path: string }) {
  const id = path.split('/')[3];
  return id ? <VerCaso key={id} id={decodeURIComponent(id)} /> : <Lista />;
}

function Lista() {
  const { user, info, sync, run, toast } = useApp();
  const d = useCasos();
  const [vista, setVista] = useRecordado('casos.vista', 'abiertos');
  const [q, setQ] = useRecordado('casos.q', '');
  const [nuevo, setNuevo] = useState(false);
  const hoy = todayIso();
  const nombres = (c: Caso) => c.participantes.map((p) => nombreLista(d.base.studentById.get(p.student_id)) || 'Estudiante');
  const lista = d.casos
    .filter((c) => (vista === 'todos' ? true : vista === 'abiertos' ? abierto(c) : !abierto(c)))
    .filter((c) => !q.trim() || norm([numeroDe(c.id), c.materia, ...nombres(c)].join(' ')).includes(norm(q.trim())))
    .map((c) => ({ c, plazo: proximoPlazo(c, d.reglas, hoy) }))
    // Primero lo que vence antes.
    .sort((a, b) => (a.plazo?.vence ?? '9').localeCompare(b.plazo?.vence ?? '9') || b.c.id.localeCompare(a.c.id));
  const porContinuar = d.gestiona ? d.anteriores.filter((c) => abierto(c) && !d.casos.some((x) => x.viene_de === c.id)) : [];
  const abrir = async (datos: DatosCaso) => {
    if (!cabe(datos)) {
      toast('El texto es demasiado largo. Acórtelo o súbalo como archivo al caso.', 'error');
      return false;
    }
    const id = await run(() => crearCaso(sync, info.activeYear, datos), 'Caso abierto.');
    if (id) navigate(`/libro/casos/${id}`);
    return !!id;
  };
  return (
    <Page
      title="Casos de convivencia"
      subtitle={d.gestiona ? 'Solo los ven usted, quienes tienen acceso a protocolos y las personas que agregue a cada caso' : 'Casos en los que le dieron acceso'}
      actions={
        d.gestiona ? (
          <button type="button" className="lib-primary" onClick={() => setNuevo(true)}>
            <FolderPlus size={17} aria-hidden="true" /> Abrir caso
          </button>
        ) : null
      }
    >
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      {porContinuar.length ? (
        <Card title={`Quedaron abiertos en ${info.activeYear - 1}`}>
          <ul className="ca-lista">
            {porContinuar.map((c) => (
              <li key={c.id} className="sin-marca">
                <div className="dato">
                  <a href={`#/libro/casos/${c.id}`}>
                    {numeroDe(c.id)} · {c.materia}
                  </a>
                </div>
                <button type="button" className="lib-btn sm" onClick={() => void abrir(continuar(c))}>
                  Continuar en {info.activeYear}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <div className="cs-filtros">
        <Pildoras label="Estado de los casos" opciones={VISTAS} value={vista} onChange={setVista} />
        <TextInput label="Buscar" value={q} onChange={setQ} placeholder="Número, materia o estudiante" />
      </div>
      <Card>
        {lista.length ? (
          <ul className="ca-lista">
            {lista.map(({ c, plazo }) => (
              <li key={c.id} className="sin-marca">
                <div className="dato">
                  <a href={`#/libro/casos/${c.id}`}>
                    {numeroDe(c.id)} · {c.materia}
                  </a>
                  <span className="muted small">{[nombres(c).join(' · '), `recibido el ${formatDate(c.recibido_el)}`].filter(Boolean).join(' — ')}</span>
                </div>
                <div className="ca-acc">
                  <Badge tone={abierto(c) ? 'info' : 'neutral'}>{etiqueta(ETAPAS, c.status)}</Badge>
                  {plazo ? <InsigniaPlazo vence={plazo.vence} estado={plazo.estado} /> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : d.loading ? null : (
          <Empty>{q.trim() ? 'Ningún caso coincide.' : vista === 'abiertos' ? 'No hay casos abiertos.' : 'No hay casos.'}</Empty>
        )}
      </Card>
      {nuevo ? <FormCaso d={d} nuevo inicial={EN_BLANCO(hoy, user.id)} onGuardar={abrir} onClose={() => setNuevo(false)} /> : null}
    </Page>
  );
}

