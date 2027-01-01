/**
 * Grilla de la semana (Horarios, Mi semana y las hojas impresas): bloques M1–T7 en filas y lunes a viernes en columnas.
 * Las horas seguidas de una misma clase van en una sola tarjeta. Las celdas se identifican como «M3|2».
 */
import { useState, type ReactNode } from 'react';
import { DIAS, tramosDelDia, type BlockRow, type Tramo } from '../../lib/horarios';
import type { Rec } from '../../lib/sync';

/** Edición de la grilla (solo `core.gestion_edit`): arrastrar entre celdas y tocar una celda vacía. */
export interface GridEdit {
  onMove: (from: string, to: string) => void;
  onAdd: (code: string, day: number) => void;
}

interface Props {
  label?: string;
  rows: BlockRow[];
  cells: Map<string, Rec[]>;
  /** Contenido del encabezado de cada día (lunes a viernes); sin esto, solo el nombre. */
  cabecera?: ((dia: number) => ReactNode) | undefined;
  /** Día de hoy (1–5), si está en la semana. */
  hoy?: number | undefined;
  /** Lo que distingue una tarjeta de otra: las seguidas con la misma firma se unen. */
  firma: (b: Rec, dia: number) => string;
  esExtra?: ((b: Rec) => boolean) | undefined;
  render: (grupo: Rec[], dia: number, celda: string, varias: boolean) => ReactNode;
  renderExtra?: ((b: Rec, t: Tramo, dia: number, celda: string) => ReactNode) | undefined;
  /** Al editar, cada bloque queda por separado para poder moverlo. */
  edit?: GridEdit | undefined;
}

export function GrillaHorario({ label = 'Horario semanal', rows, cells, cabecera, hoy, firma, esExtra, render, renderExtra, edit }: Props) {
  const [over, setOver] = useState('');
  const dias = [1, 2, 3, 4, 5].map((d) => tramosDelDia(rows, cells, d, (b) => firma(b, d), { unir: !edit, ...(esExtra ? { esExtra } : {}) }));
  return (
    <div className={edit ? 'hg ed' : 'hg'} role="table" aria-label={label}>
      <div className="hg-row" role="row">
        <div className="hg-c" role="columnheader" aria-label="Bloque" />
        {dias.map((_, i) => (
          <div key={i} className={hoy === i + 1 ? 'hg-d today' : 'hg-d'} role="columnheader">
            {cabecera ? cabecera(i + 1) : <b>{DIAS[i + 1]}</b>}
          </div>
        ))}
      </div>
      {rows.map((r, fila) => (
        <div key={r.code} className="hg-row" role="row">
          <div className={fila && rows[fila - 1]!.end !== r.start ? 'hg-b corte' : 'hg-b'} role="rowheader" style={{ gridRow: fila + 2 }}>
            <b>{r.code}</b>
            <small>
              {r.start}–{r.end}
            </small>
          </div>
          {dias.map((tramos, i) => {
            const t = tramos.find((x) => x.fila === fila);
            if (!t) return null;
            const dia = i + 1;
            const key = `${r.code}|${dia}`;
            const vacia = !t.grupos.length && !t.extras.length;
            return (
              <div
                key={dia}
                className={`hg-cell${fila && rows[fila - 1]!.end !== r.start ? ' corte' : ''}${over === key ? ' over' : ''}`}
                role="cell"
                aria-rowspan={t.alto > 1 ? t.alto : undefined}
                data-cell={key}
                style={{ gridRow: `${fila + 2} / span ${t.alto}`, gridColumn: dia + 1 }}
                onDragOver={
                  edit
                    ? (e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setOver(key);
                      }
                    : undefined
                }
                onDragLeave={edit ? () => setOver((o) => (o === key ? '' : o)) : undefined}
                onDrop={
                  edit
                    ? (e) => {
                        e.preventDefault();
                        setOver('');
                        const from = e.dataTransfer.getData('text/plain');
                        if (from && from !== key) edit.onMove(from, key);
                      }
                    : undefined
                }
                onClick={edit ? (e) => e.target === e.currentTarget && edit.onAdd(r.code, dia) : undefined}
              >
                {t.grupos.map((g) => render(g, dia, key, t.grupos.length > 1))}
                {renderExtra ? t.extras.map((b) => renderExtra(b, t, dia, key)) : null}
                {edit && vacia ? <button className="hg-add" aria-label={`Nuevo bloque ${r.code} ${DIAS[dia]}`} onClick={() => edit.onAdd(r.code, dia)} /> : null}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
