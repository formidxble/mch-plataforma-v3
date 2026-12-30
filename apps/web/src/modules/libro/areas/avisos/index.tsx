/** Avisos a las familias: prepara el correo en Gmail con los apoderados en copia oculta. Nada se envía ni se guarda aquí. */
import { Copy, ExternalLink as Abrir } from 'lucide-react';
import { useState } from 'react';
import { borradores, destinatarios } from '../../../../lib/avisosFamilias';
import { nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { str, useApp } from '../../../../ui/context';
import { Check, Empty, Page, Status, TextArea, TextInput } from '../../../../ui/kit';
import { ElegirEstudiantes, useBase } from '../cartas/comun';

export default function Avisos({ path: _path }: { path: string }) {
  const { user, toast } = useApp();
  const base = useBase();
  const [cursos, setCursos] = useState<string[]>([]);
  const [extra, setExtra] = useState<string[]>([]);
  const [suplente, setSuplente] = useState(false);
  const [asunto, setAsunto] = useState('');
  const [texto, setTexto] = useState('');
  const students = base.students.filter((s) => cursos.includes(str(s.course_id)) || extra.includes(s.id));
  const d = destinatarios(students, suplente);
  const lista = borradores(d.correos, asunto.trim(), texto.trim());
  const listo = d.correos.length > 0 && asunto.trim() !== '' && texto.trim() !== '';
  const copiar = (que: string, ok: string) => navigator.clipboard.writeText(que).then(() => toast(ok, 'ok'), () => toast('El navegador no permitió copiar.', 'error'));
  if (!can(user, 'libro.view_fichas')) return <Page title="Avisos a las familias"><Empty>Su perfil no ve los contactos de los apoderados.</Empty></Page>;
  return (
    <Page title="Avisos a las familias" subtitle="Prepara el correo en su Gmail, con los apoderados en copia oculta">
      <Status loading={base.loading} error={base.error} onRetry={base.refresh} />
      <div className="alert info">La plataforma no envía el correo: usted lo revisa y lo envía desde su cuenta. Los apoderados no ven las direcciones de los demás.</div>
      <div className="ca-dos">
        <section className="lib-card">
          <h2 className="lib-h2">Para quién</h2>
          <div className="ca-cursos">
            {base.courses.map((c) => (
              <label key={c.id}>
                <input type="checkbox" checked={cursos.includes(c.id)} onChange={(e) => setCursos(e.target.checked ? [...cursos, c.id] : cursos.filter((x) => x !== c.id))} /> {str(c.name)}
              </label>
            ))}
          </div>
          <h2 className="lib-h2">O estudiantes específicos</h2>
          <ElegirEstudiantes base={base} ids={extra} onChange={setExtra} />
          <Check label="Incluir también al apoderado suplente" checked={suplente} onChange={setSuplente} />
          <p>
            <strong>{d.correos.length}</strong> {d.correos.length === 1 ? 'correo' : 'correos'} de {students.length} {students.length === 1 ? 'estudiante' : 'estudiantes'}
          </p>
          {d.sinCorreo.length ? (
            <details className="ca-aviso">
              <summary>
                {d.sinCorreo.length} sin correo en la ficha: avíseles de otra forma
              </summary>
              <ul>
                {d.sinCorreo.map((s) => (
                  <li key={s.id}>
                    <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>{nombreLista(s)}</a> <small className="muted">{str(base.courseById.get(str(s.course_id))?.name)}</small>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
        <section className="lib-card">
          <h2 className="lib-h2">Mensaje</h2>
          <TextInput label="Asunto" value={asunto} onChange={setAsunto} />
          <TextArea label="Texto" rows={10} value={texto} onChange={setTexto} />
          <p className="muted small">No incluya datos de un estudiante en un aviso a varios apoderados.</p>
          {listo && lista === null ? <p className="ca-aviso">El texto es muy largo para abrirlo en Gmail desde aquí. Copie las direcciones y péguelas en «Cco» de un correo nuevo.</p> : null}
          {listo && lista && lista.length > 1 ? <p className="ca-aviso">Son muchos destinatarios: el aviso va en {lista.length} correos. Envíe todos.</p> : null}
          <div className="ca-barra">
            {listo && lista
              ? lista.map((b, i) => (
                  <a key={i} className="lib-primary" href={b.url} target="_blank" rel="noopener noreferrer">
                    <Abrir size={15} aria-hidden="true" /> {lista.length > 1 ? `Abrir correo ${i + 1} de ${lista.length} (${b.bcc.length})` : 'Abrir en Gmail'}
                  </a>
                ))
              : null}
            <button className="lib-btn" disabled={!d.correos.length} onClick={() => void copiar(d.correos.join(', '), 'Direcciones copiadas. Péguelas en «Cco».')}>
              <Copy size={15} aria-hidden="true" /> Copiar direcciones
            </button>
          </div>
        </section>
      </div>
    </Page>
  );
}
