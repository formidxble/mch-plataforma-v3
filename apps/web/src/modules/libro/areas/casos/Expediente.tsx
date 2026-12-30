/** Expediente del caso para imprimir. Lo que la persona no puede ver no se menciona. */
import { formatDate, todayIso } from '../../../../lib/dates';
import { etiqueta, ETAPAS, numeroDe, plazosDe, ROLES, TIPOS_MEDIDA, type Caso } from '../../../../lib/libroCasos';
import { anulado, etiquetaEvento, nombreLista } from '../../../../lib/libroRegistro';
import type { Rec } from '../../../../lib/sync';
import { personName, str } from '../../../../ui/context';
import { LineasFirma, Membrete } from '../cartas/comun';
import type { DatosCasos } from './datos';

export function Expediente({ c, d, eventos, archivos }: { c: Caso; d: DatosCasos; eventos: Rec[]; archivos: Rec[] }) {
  const hoy = todayIso();
  const nombre = (id: string) => nombreLista(d.base.studentById.get(id)) || 'Estudiante';
  const responsable = personName(d.base.users.get(c.responsible_id));
  const registros = c.vinculos.map((id) => eventos.find((e) => e.id === id)).filter((e): e is Rec => !!e && e.restricted !== true && !anulado(e));
  const vigentes = archivos.filter((e) => e.retirado !== true);
  return (
    <article className="ca-doc">
      <Membrete titulo="Expediente de convivencia" detalle={`Caso ${numeroDe(c.id)} · Documento reservado · Impreso el ${formatDate(hoy)}`} />
      <h2>Antecedentes</h2>
      <table>
        <tbody>
          <Fila t="Materia" v={c.materia} />
          <Fila t="Etapa" v={etiqueta(ETAPAS, c.status)} />
          <Fila t="Recibido" v={[formatDate(c.recibido_el), c.recibido_por, c.informa].filter(Boolean).join(' · ')} />
          <Fila t="Responsable" v={responsable} />
          <Fila t="Falta del reglamento" v={c.falta} />
          <Fila t="Estudiantes" v={c.participantes.map((p) => `${nombre(p.student_id)} (${[str(d.base.courseById.get(p.course_id)?.name), etiqueta(ROLES, p.rol).toLowerCase()].filter(Boolean).join(', ')})`).join('; ')} />
          <Fila t="Otras personas" v={c.otros} />
          <Fila t="Continúa el caso" v={c.viene_de ? numeroDe(c.viene_de) : ''} />
        </tbody>
      </table>
      {c.relato ? (
        <>
          <h2>Relato de los hechos</h2>
          <p>{c.relato}</p>
        </>
      ) : null}
      <Tabla titulo="Etapas" head={['Etapa', 'Fecha']} rows={c.etapas.map((e) => [etiqueta(ETAPAS, e.etapa), formatDate(e.fecha)])} />
      <Tabla titulo="Plazos" head={['Plazo', 'Vence', 'Estado']} rows={plazosDe(c, d.reglas, hoy).map((p) => [p.texto, formatDate(p.vence), { cumplido: 'Cumplido', vencido: 'Vencido', pronto: 'Pendiente', al_dia: 'Pendiente' }[p.estado]])} />
      <Tabla titulo="Medidas" head={['Medida', 'Tipo', 'Desde', 'Hasta', 'Estado']} rows={c.medidas.map((m) => [m.texto, etiqueta(TIPOS_MEDIDA, m.tipo), formatDate(m.desde), m.hasta ? formatDate(m.hasta) : '', m.terminada ? 'Terminada' : 'Vigente'])} />
      <Tabla titulo="Gestiones realizadas" head={['Fecha', 'Gestión', 'Registró']} rows={[...c.gestiones].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((g) => [formatDate(g.fecha), g.texto, g.por])} />
      <Tabla titulo="Registros relacionados" head={['Fecha', 'Registro', 'Estudiante', 'Contenido']} rows={registros.map((e) => [formatDate(e.date), etiquetaEvento(e).label, nombre(str(e.student_id)), str(e.summary)])} />
      <Tabla titulo="Archivos" head={['Documento']} rows={vigentes.map((e) => [str(e.title) || str(e.file_name)])} />
      {c.resolucion ? (
        <>
          <h2>Resolución</h2>
          <p>{c.resolucion}</p>
        </>
      ) : null}
      <LineasFirma firmas={[{ cargo: 'Responsable del caso', nombre: responsable }, { cargo: 'Dirección', nombre: '' }]} />
    </article>
  );
}

const Fila = ({ t, v }: { t: string; v: string }) =>
  v ? (
    <tr>
      <th>{t}</th>
      <td>{v}</td>
    </tr>
  ) : null;

function Tabla({ titulo, head, rows }: { titulo: string; head: string[]; rows: string[][] }) {
  if (!rows.length) return null;
  return (
    <>
      <h2>{titulo}</h2>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((x, j) => (
                <td key={j}>{x}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
