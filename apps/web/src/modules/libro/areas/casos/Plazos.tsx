/** Vencimientos de un caso: los del reglamento, los de cada medida y los que agregue Convivencia. */
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { abierto, plazosDe, type Caso, type EstadoPlazo, type Reglas } from '../../../../lib/libroCasos';
import { newId } from '../../../../lib/sync';
import { Badge, Card, Empty, TextInput } from '../../ui';
import type { Cambiar } from './datos';

const TONO = { cumplido: 'neutral', vencido: 'danger', pronto: 'warn', al_dia: 'ok' } as const;
const TEXTO: Record<EstadoPlazo, string> = { cumplido: 'Cumplido', vencido: 'Venció el', pronto: 'Vence el', al_dia: 'Vence el' };
export const InsigniaPlazo = ({ vence, estado }: { vence: string; estado: EstadoPlazo }) => (
  <Badge tone={TONO[estado]}>
    {TEXTO[estado]} {estado === 'cumplido' ? '' : formatDate(vence)}
  </Badge>
);

export function Plazos({ c, reglas, puede, cambiar }: { c: Caso; reglas: Reglas; puede: boolean; cambiar: Cambiar }) {
  const [texto, setTexto] = useState('');
  const [fecha, setFecha] = useState('');
  const lista = plazosDe(c, reglas, todayIso());
  const agregar = async () => {
    if (await cambiar((x) => ({ ...x, plazos: [...x.plazos, { id: newId('plz_'), texto: texto.trim(), fecha, cumplido: false }] }), 'Plazo agregado.')) {
      setTexto('');
      setFecha('');
    }
  };
  return (
    <Card title="Plazos">
      {lista.length ? (
        <ul className="ca-lista">
          {lista.map((p) => {
            const propio = c.plazos.find((x) => x.id === p.id);
            return (
              <li key={p.id} className="sin-marca">
                <div className="dato">
                  <strong>{p.texto}</strong>
                  {p.detalle ? <span className="muted small">{p.detalle}</span> : null}
                </div>
                <div className="ca-acc">
                  <InsigniaPlazo vence={p.vence} estado={p.estado} />
                  {propio && puede ? (
                    <>
                      <button type="button" className="ghost small" aria-label={`${propio.cumplido ? 'Reabrir' : 'Marcar cumplido'}: ${p.texto}`} onClick={() => void cambiar((x) => ({ ...x, plazos: x.plazos.map((y) => (y.id === p.id ? { ...y, cumplido: !y.cumplido } : y)) }), 'Plazo actualizado.')}>
                        {propio.cumplido ? 'Reabrir' : 'Cumplido'}
                      </button>
                      <button type="button" className="ghost danger small" aria-label={`Quitar plazo: ${p.texto}`} onClick={() => void cambiar((x) => ({ ...x, plazos: x.plazos.filter((y) => y.id !== p.id) }), 'Plazo quitado.')}>
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>Sin plazos.</Empty>
      )}
      {puede && abierto(c) ? (
        <div className="cs-agregar">
          <TextInput label="Otro plazo" value={texto} onChange={(v) => setTexto(v.slice(0, 200))} placeholder="Ej.: Entrevista con el apoderado" />
          <TextInput label="Fecha del plazo" type="date" value={fecha} onChange={setFecha} />
          <button type="button" className="lib-btn" disabled={!texto.trim() || !fecha} onClick={() => void agregar()}>
            <Plus size={15} aria-hidden="true" /> Agregar plazo
          </button>
        </div>
      ) : null}
      <p className="muted small">Los días hábiles descuentan sábados, domingos y los feriados del calendario del Libro. Las vacaciones y los interferiados no se descuentan. Confirme los plazos con su reglamento.</p>
    </Card>
  );
}
