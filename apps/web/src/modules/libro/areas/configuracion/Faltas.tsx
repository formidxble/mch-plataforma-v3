/** Faltas y medidas del reglamento interno, y plazos de los casos de convivencia (`lcf_faltas`). */
import { ClipboardPaste, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { faltasDe, GRAVEDADES, leerFaltas, LIMITES_PLAZOS, opConfig, plazosConvivencia, type Falta, type Gravedad, type PlazosConvivencia } from '../../../../lib/libroConfig';
import { newId } from '../../../../lib/sync';
import { useApp } from '../../../../ui/context';
import { Modal, Select, TextArea, TextInput } from '../../../../ui/kit';
import type { Base } from '../cartas/comun';

const MAX_TOTAL = 40_000;
const PLAZOS: { k: keyof PlazosConvivencia; label: string; hint: string }[] = [
  { k: 'investigacion_meses', label: 'Meses para terminar la investigación', hint: 'Desde que se inicia o, si no se ha iniciado, desde que se recibió el caso.' },
  { k: 'suspension_dias', label: 'Días hábiles de suspensión de resguardo', hint: 'Máximo por suspensión.' },
];

export function Faltas({ base }: { base: Base }) {
  const { sync, run, toast } = useApp();
  const lista = faltasDe(base.config);
  const vigentes = plazosConvivencia(base.config);
  const [edita, setEdita] = useState<Falta | null>(null);
  const [pegar, setPegar] = useState(false);
  const [f, setF] = useState<Record<string, string>>({ investigacion_meses: String(vigentes.investigacion_meses), suspension_dias: String(vigentes.suspension_dias) });
  const guardar = async (faltas: Falta[], plazos: PlazosConvivencia, ok: string) => {
    if (JSON.stringify(faltas).length > MAX_TOTAL) {
      toast('El listado es demasiado largo para guardarse. Acorte los nombres o las medidas.', 'error');
      return false;
    }
    return !!(await run(() => sync.mutate([opConfig(base.config, 'faltas', { faltas, plazos })]), ok));
  };
  const num = (k: string) => (/^\d+$/.test((f[k] ?? '').trim()) ? Number(f[k]) : NaN);
  const mal = (k: keyof PlazosConvivencia) => !(num(k) >= LIMITES_PLAZOS[k].min && num(k) <= LIMITES_PLAZOS[k].max);
  return (
    <section className="lib-card">
      <h2 className="lib-h2">Faltas del reglamento interno</h2>
      <p className="muted small">Se eligen al registrar una anotación negativa, una suspensión o un caso. Si cambia el listado, lo ya registrado conserva su texto.</p>
      {GRAVEDADES.map((g) => {
        const suyas = lista.filter((x) => x.gravedad === g.value);
        return suyas.length ? (
          <div key={g.value}>
            <h3>{g.label}</h3>
            <ul className="ca-lista">
              {suyas.map((x) => (
                <li key={x.id} className="sin-marca">
                  <div className="dato">
                    <strong>{x.nombre}</strong>
                    <span className="muted small">{x.medidas.length ? `Medidas: ${x.medidas.join(' · ')}` : 'Sin medidas asociadas'}</span>
                  </div>
                  <div className="ca-acc">
                    <button type="button" className="ghost small" aria-label={`Editar ${x.nombre}`} onClick={() => setEdita(x)}>
                      <Pencil size={14} aria-hidden="true" /> Editar
                    </button>
                    <button type="button" className="ghost danger small" aria-label={`Quitar ${x.nombre}`} onClick={() => window.confirm(`¿Quitar «${x.nombre}» del listado?`) && void guardar(lista.filter((y) => y.id !== x.id), vigentes, 'Falta quitada.')}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null;
      })}
      {lista.length === 0 ? <p className="lib-vacio">Aún no hay faltas. Use el listado de su reglamento interno vigente.</p> : null}
      <div className="ca-barra">
        <button type="button" className="lib-btn" onClick={() => setEdita({ id: newId('flt_'), nombre: '', gravedad: 'leve', medidas: [] })}>
          <Plus size={15} aria-hidden="true" /> Agregar falta
        </button>
        <button type="button" className="lib-btn" onClick={() => setPegar(true)}>
          <ClipboardPaste size={15} aria-hidden="true" /> Pegar un listado
        </button>
      </div>
      <h2 className="lib-h2">Plazos de los casos</h2>
      <div className="ca-form">
        {PLAZOS.map((p) => (
          <TextInput key={p.k} label={p.label} type="number" value={f[p.k] ?? ''} onChange={(v) => setF((x) => ({ ...x, [p.k]: v }))} hint={p.hint} error={mal(p.k) ? `Entre ${LIMITES_PLAZOS[p.k].min} y ${LIMITES_PLAZOS[p.k].max}.` : undefined} />
        ))}
      </div>
      <div className="ca-barra fin">
        <button type="button" className="lib-primary" disabled={PLAZOS.some((p) => mal(p.k))} onClick={() => void guardar(lista, { investigacion_meses: num('investigacion_meses'), suspension_dias: num('suspension_dias') }, 'Plazos guardados.')}>
          Guardar plazos de los casos
        </button>
      </div>
      {edita ? <Editor falta={edita} onClose={() => setEdita(null)} onSave={(x) => guardar([...lista.filter((y) => y.id !== x.id), x], vigentes, 'Falta guardada.')} /> : null}
      {pegar ? <Pegar onClose={() => setPegar(false)} onSave={(nuevas) => guardar([...lista, ...nuevas], vigentes, `${nuevas.length} faltas agregadas.`)} /> : null}
    </section>
  );
}

function Editor({ falta, onClose, onSave }: { falta: Falta; onClose: () => void; onSave: (f: Falta) => Promise<boolean> }) {
  const [f, setF] = useState(falta);
  const [medidas, setMedidas] = useState(falta.medidas.join('\n'));
  return (
    <Modal title={falta.nombre ? 'Editar falta' : 'Agregar falta'} onClose={onClose}>
      <TextInput label="Falta" value={f.nombre} onChange={(nombre) => setF({ ...f, nombre: nombre.slice(0, 200) })} />
      <Select label="Gravedad" value={f.gravedad} onChange={(v) => setF({ ...f, gravedad: v as Gravedad })} options={[...GRAVEDADES]} />
      <TextArea label="Medidas que contempla (una por línea)" value={medidas} onChange={setMedidas} />
      <div className="ca-barra fin">
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" disabled={!f.nombre.trim()} onClick={() => void onSave({ ...f, nombre: f.nombre.trim(), medidas: medidas.split('\n').map((m) => m.trim()).filter(Boolean) }).then((ok) => ok && onClose())}>
          Guardar falta
        </button>
      </div>
    </Modal>
  );
}

function Pegar({ onClose, onSave }: { onClose: () => void; onSave: (f: Falta[]) => Promise<boolean> }) {
  const [texto, setTexto] = useState('');
  const { faltas, errores } = leerFaltas(texto, () => newId('flt_'));
  return (
    <Modal title="Pegar un listado de faltas" onClose={onClose} wide>
      <p className="muted small">
        Una falta por línea: gravedad; falta; medidas separadas por «|». También puede pegar tres columnas de una planilla. Ejemplo: <code>Leve; Interrumpir la clase; Conversación | Aviso al apoderado</code>
      </p>
      <TextArea label="Listado" rows={10} value={texto} onChange={setTexto} />
      {errores.length ? <p className="error-text">{errores.slice(0, 5).join(' ')}</p> : null}
      <div className="ca-barra fin">
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" disabled={!faltas.length || errores.length > 0} onClick={() => void onSave(faltas).then((ok) => ok && onClose())}>
          Agregar {faltas.length || ''} faltas
        </button>
      </div>
    </Modal>
  );
}
