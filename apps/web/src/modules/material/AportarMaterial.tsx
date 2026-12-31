/** Aportar material: el archivo entra como «Por revisar» hasta que UTP lo publica en el banco (Reubicaciones). */
import { useState } from 'react';
import { MATERIAL_KINDS } from '../../lib/banco';
import { newId, type Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { fileToBase64, MAX_UPLOAD_BYTES, Modal, Select, TextArea, TextInput } from '../../ui/kit';
import { revisarArchivo, type RevisionArchivo } from '../../lib/revisarArchivo';
import { privacyCheck } from '../../lib/coberturaOa';
import { CurriculoFields, OaPicker } from './CurriculoFields';
import type { CatalogIndex } from '../../lib/useCatalog';

export interface ContextoAporte {
  curso: string;
  asignatura: string;
  unidad: string;
  oas?: string[];
}

export function AportarMaterial({ index, inicial, onClose }: { inicial?: ContextoAporte; index: CatalogIndex | null; onClose: () => void }) {
  const { call, run, sync } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ curso: inicial?.curso ?? '', asignatura: inicial?.asignatura ?? '', unidad: inicial?.unidad ?? '', kind: 'guia', oas: inicial?.oas ?? [] as string[], extracto: '', anio: String(new Date().getFullYear()) });
  const [busy, setBusy] = useState(false);
  const tooBig = (file?.size ?? 0) > MAX_UPLOAD_BYTES;
  const [revision, setRevision] = useState<RevisionArchivo | null>(null);
  const [visto, setVisto] = useState(false);
  const elegir = async (x: File | null) => {
    setFile(x);
    setVisto(false);
    setRevision(null);
    if (x) setRevision(await revisarArchivo(x));
  };
  const enTexto = privacyCheck(f.extracto);
  const hallazgos = [...(revision?.hallazgos ?? []), ...enTexto];
  // Con posibles datos personales no se envía hasta que quien sube declara que lo revisó.
  const frena = !!file && (!revision || (hallazgos.length > 0 && !visto));
  const cambiar = (patch: Partial<ContextoAporte>) => {
    const next = { ...f, ...patch };
    const oas = f.oas.filter((id) => {
      const oa = index?.oa.get(id);
      return oa && oa.curso === next.curso && oa.asignatura === next.asignatura && (!next.unidad || oa.unidades.includes(next.unidad));
    });
    const perdidos = f.oas.length - oas.length;
    if (perdidos && !window.confirm(`Se quitarán ${perdidos} objetivos que no pertenecen a la nueva selección. ¿Continuar?`)) return;
    setF({ ...next, oas });
  };
  const submit = async () => {
    if (!file || tooBig || frena) return;
    setBusy(true);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await run(
        () =>
          call<{ record: Rec }>('API_MATERIAL', 'files.upload', {
            id: newId('mat_'),
            name: file.name,
            mimeType: file.type,
            dataBase64,
            curso: f.curso.trim(),
            asignatura: f.asignatura.trim(),
            unidad: f.unidad.trim(),
            kind: f.kind,
            oas: f.oas,
            extracto: f.extracto.trim(),
            ...(/^\d{4}$/.test(f.anio) ? { anio: Number(f.anio) } : {}),
          }),
        'Material enviado a revisión.',
      );
      if (res?.record) {
        sync.absorb('materials', [res.record]);
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Aportar material" onClose={onClose} wide>
      <div className="form">
        <div className="field">
          <label htmlFor="mat-file">Archivo (PDF, imagen u Office, máx. 10 MB)</label>
          <input id="mat-file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.pptx" onChange={(e) => void elegir(e.target.files?.[0] ?? null)} />
          {tooBig ? <small className="error-text">Supera los 10 MB</small> : null}
          {file && !tooBig ? (
            <div role="status" className={hallazgos.length ? 'mt-warnbox column' : 'muted small'}>
              {!revision ? (
                'Revisando el archivo…'
              ) : hallazgos.length ? (
                <>
                  <strong>Puede tener datos personales: {[...new Set(hallazgos.map((h) => h.label))].join(', ')}.</strong>
                  <span>Quítelos y vuelva a elegir el archivo, o confirme si es un falso aviso.</span>
                  <label className="check">
                    <input type="checkbox" checked={visto} onChange={(e) => setVisto(e.target.checked)} /> Lo revisé: no identifica a estudiantes ni familias
                  </label>
                </>
              ) : (
                `Sin datos personales a la vista. Se revisó ${revision.alcance}, solo en este equipo.`
              )}
            </div>
          ) : null}
        </div>
        <div className="row wrap">
          <CurriculoFields index={index} curso={f.curso} asignatura={f.asignatura} unidad={f.unidad} onChange={cambiar} />
        </div>
        <div className="row wrap">
          <Select label="Tipo" value={f.kind} onChange={(v) => setF((x) => ({ ...x, kind: v }))} options={MATERIAL_KINDS} />
          <TextInput label="Año" value={f.anio} onChange={(v) => setF((x) => ({ ...x, anio: v.replace(/\D/g, '').slice(0, 4) }))} />
        </div>
        <div className="field">
          <span className="field-label">Objetivos de Aprendizaje ({f.oas.length})</span>
          <OaPicker index={index} curso={f.curso} asignatura={f.asignatura} unidad={f.unidad} value={f.oas} onChange={(oas) => setF((x) => ({ ...x, oas }))} disabled={false} />
        </div>
        <TextArea label="Descripción breve (sin datos de estudiantes)" value={f.extracto} onChange={(v) => setF((x) => ({ ...x, extracto: v }))} rows={2} />
        <p className="muted small">El material queda pendiente hasta que UTP lo revise y lo publique en el banco.</p>
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={submit} disabled={!file || tooBig || busy || frena}>
            {busy ? 'Subiendo…' : 'Enviar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
