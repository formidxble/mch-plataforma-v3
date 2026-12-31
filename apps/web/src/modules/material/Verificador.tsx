import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { privacyCheck } from '../../lib/coberturaOa';
import { textoDeArchivo } from '../../lib/revisarArchivo';
import { Modal } from '../../ui/kit';
import './trayectorias.css';

/** Revisa en el navegador el nombre y texto de un archivo antes de subirlo: nada se envía ni se guarda. */
export function Verificador({ onClose }: { onClose: () => void }) {
  const [fileName, setFileName] = useState('');
  const [text, setText] = useState('');
  const [fileNotice, setFileNotice] = useState('');
  const [checked, setChecked] = useState(false);
  const found = checked ? privacyCheck(text, fileName) : [];
  const canCheck = Boolean(text.trim() || fileName.trim());
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    const leido = await textoDeArchivo(file);
    setText(leido ?? '');
    setFileNotice(leido === null ? `Se revisó el nombre «${file.name}». De un PDF o una imagen no se lee el contenido: pegue además el texto del documento.` : `Se revisó el nombre y el texto de «${file.name}».`);
    setChecked(true);
  };
  return (
    <Modal title="Revisar un archivo antes de subirlo" onClose={onClose} wide>
        <div className="mt-privacy-body">
          <p className="mt-muted">Pegue el texto del documento, escriba su nombre o elija un archivo. La revisión ocurre solo en este navegador: busca RUN, correos, teléfonos, términos clínicos (Conners, anamnesis, psicopedagógica), planes PACI/PAI/PAEC, fichas de observación o retroalimentación de aula y campos de ficha personal.</p>
          <label className="mt-field">
            <span className="mt-flabel">Nombre del archivo (opcional)</span>
            <input type="text" value={fileName} onChange={(e) => (setFileName(e.target.value), setFileNotice(''), setChecked(false))} placeholder="Ej.: Guia_U2_Fracciones_4B.docx" aria-label="Nombre del archivo a verificar" />
          </label>
          <textarea rows={5} value={text} onChange={(e) => (setText(e.target.value), setChecked(false))} placeholder="Pegue aquí el texto del documento…" aria-label="Texto a verificar" />
          {fileNotice ? <p className="mt-muted small" role="status">{fileNotice}</p> : null}
          <div className="mt-form-actions">
            <button className="mt-btn primary" onClick={() => setChecked(true)} disabled={!canCheck}>
              <ShieldCheck size={14} aria-hidden="true" /> Verificar texto y nombre
            </button>
            <label className="mt-btn">
              Elegir archivo
              <input type="file" accept=".txt,.csv,.md,.docx,.xlsx,.pptx,.pdf,text/plain" className="sr-only" onChange={(e) => void readFile(e.target.files?.[0])} />
            </label>
          </div>
          {checked ? (
            found.length === 0 ? (
              <div className="mt-okbox" role="status">
                Sin datos personales ni documentos internos detectados. Revise igual el contenido antes de subirlo.
              </div>
            ) : (
              <div className="mt-warnbox column" role="status">
                <strong>No lo suba todavía: se detectaron posibles datos personales o contenido sensible.</strong>
                <ul>
                  {found.map((f) => (
                    <li key={f.kind}>
                      {f.label}: {f.count === 1 ? '1 coincidencia' : `${f.count} coincidencias`}
                    </li>
                  ))}
                </ul>
                <span>Quite o reemplace esos datos (por ejemplo, «Estudiante 1») o cambie el archivo antes de volver a verificar.</span>
              </div>
            )
          ) : null}
        </div>
    </Modal>
  );
}
