/** C6 · Documentos pendientes, vista previa e impresión (con permiso de exportación). */
import { useState } from 'react';
import type { Enrollment, EnrollmentForm, EnrollmentStudentRecord } from '../../../../../backends/shared/enrollment';
import { formatDate, todayIso } from '../../lib/dates';
import { can } from '../../lib/nav';
import { useApp } from '../../ui/context';
import { Card } from '../../ui/kit';
import { PrintDoc } from '../../ui/PrintDoc';
import { documentoMatricula, documentosPendientes, TITULO_DOCUMENTO, type TipoDocumento } from './impresos';
import { fichaDesde, ultimaVersion } from './matricula';

interface Props {
  matricula: Enrollment;
  student: EnrollmentStudentRecord;
  forms: EnrollmentForm[];
  curso: string;
  /** Versión de la declaración que se mira; la vigente si no se indica. */
  version: number | null;
  onVersion: (v: number | null) => void;
}

export function Documentos({ matricula, student, forms, curso, version, onVersion }: Props) {
  const { user } = useApp();
  const exporta = can(user, 'core.enrollment_export');
  const tipos: TipoDocumento[] = matricula.status === 'matriculada' ? ['comprobante', 'ficha', 'compromisos'] : ['ficha', 'compromisos'];
  const [elegido, setElegido] = useState<TipoDocumento>('comprobante');
  const tipo = tipos.includes(elegido) ? elegido : tipos[0]!;
  const form = forms.find((f) => f.version === version) ?? ultimaVersion(forms);
  const pendientes = documentosPendientes(fichaDesde(student, matricula, ultimaVersion(forms)), matricula.anio);
  const doc = documentoMatricula(tipo, { matricula, student, form, curso });

  return (
    <>
      <Card title="Documentos pendientes" className="no-print">
        {pendientes.length ? (
          <ul>
            {pendientes.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No quedan documentos ni compromisos pendientes.</p>
        )}
      </Card>

      <div className="row wrap no-print">
        <div className="field">
          <label htmlFor="sec-doc">Documento</label>
          <select id="sec-doc" value={tipo} onChange={(e) => setElegido(e.target.value as TipoDocumento)}>
            {tipos.map((t) => (
              <option key={t} value={t}>
                {TITULO_DOCUMENTO[t]}
              </option>
            ))}
          </select>
        </div>
        {forms.length > 1 ? (
          <div className="field">
            <label htmlFor="sec-version">Versión de la declaración</label>
            <select id="sec-version" value={form?.version ?? ''} onChange={(e) => onVersion(Number(e.target.value))}>
              {[...forms]
                .sort((a, b) => b.version - a.version)
                .map((f) => (
                  <option key={f.id} value={f.version}>
                    Versión {f.version}
                  </option>
                ))}
            </select>
          </div>
        ) : null}
        {exporta ? (
          <button type="button" onClick={() => window.print()}>
            Imprimir o guardar como PDF
          </button>
        ) : null}
      </div>
      {matricula.status !== 'matriculada' ? <p className="muted small no-print">El comprobante se emite cuando la matrícula está formalizada.</p> : null}
      {!exporta ? <p className="muted small no-print">Vista previa: su perfil no puede imprimir ni exportar documentos de matrícula.</p> : null}

      <div className="sec-doc">
        <PrintDoc title={doc.titulo} subtitle={`Emitido el ${formatDate(todayIso())}`} right={matricula.numero ? `N° ${matricula.numero}` : ''}>
          {doc.secciones.map((s) => (
            <section key={s.titulo}>
              <h3>{s.titulo}</h3>
              <dl>
                {s.filas.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <div className="sec-firmas">
            {doc.firmas.map((f) => (
              <span key={f}>{f}</span>
            ))}
          </div>
        </PrintDoc>
      </div>
    </>
  );
}
