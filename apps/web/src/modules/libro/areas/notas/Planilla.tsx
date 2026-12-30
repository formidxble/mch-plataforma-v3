/** Planilla de notas de apoyo: una fila por estudiante en el orden de la lista. Cada nota se guarda al salir de la celda. */
import { CalendarDays, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { semestreDe, type Clave, type Datos } from '../../../../lib/apuntes';
import { formatDate } from '../../../../lib/dates';
import { columnasDe, evaluacionesPorTraer, filasDe, leerNota, leerPegado, MAX_COLUMNAS, ponerColumnas, ponerNotas, promedio, promedioDe, quitarColumna, textoNota, type Columna, type Nota } from '../../../../lib/libroNotas';
import { nombreLista } from '../../../../lib/libroRegistro';
import { newId, type Rec } from '../../../../lib/sync';
import { useApp } from '../../../../ui/context';
import { Empty, Modal, TextInput } from '../../ui';
import { EstadoGuardado, useGuardar } from '../../apuntes';

export function Planilla({ k, rec, students, evals, editable }: { k: Clave; rec: Rec | undefined; students: Rec[]; evals: Rec[]; editable: boolean }) {
  const { toast } = useApp();
  const guardarApunte = useGuardar();
  const guardar = (cambio: (d: Datos) => Datos) => guardarApunte(k, cambio);
  const tabla = useRef<HTMLDivElement>(null);
  const [activa, setActiva] = useState<{ student: string; columna: string } | null>(null);
  const [editando, setEditando] = useState<Columna | null>(null);
  const columnas = columnasDe(rec);
  const filas = filasDe(rec);
  const porTraer = editable ? evaluacionesPorTraer(evals, k, columnas, semestreDe) : [];
  const finales = students.map((x) => promedio(filas[x.id], columnas));
  const ir = (fila: number, col: number) => {
    const el = tabla.current?.querySelector<HTMLInputElement>(`[data-c="${fila}-${col}"]`);
    el?.focus();
    el?.select();
    return !!el;
  };
  const pegar = (e: React.ClipboardEvent, fila: number, col: number) => {
    const texto = e.clipboardData.getData('text');
    if (!/[\n\t]/.test(texto.replace(/\r?\n$/, ''))) return;
    e.preventDefault();
    const { cambios, malas } = leerPegado(texto, { fila, col }, students.map((x) => x.id), columnas.map((c) => c.id));
    if (cambios.length) guardar((d) => ponerNotas(d, cambios));
    toast(`${cambios.length} ${cambios.length === 1 ? 'nota pegada' : 'notas pegadas'}${malas ? `; ${malas} no se reconocieron` : ''}. Revise que coincidan con la lista.`, malas ? 'error' : 'ok');
  };

  return (
    <>
      {editable ? (
        <div className="ap-barra">
          <button type="button" className="lib-btn" disabled={columnas.length >= MAX_COLUMNAS} onClick={() => setEditando({ id: newId('col_'), titulo: '', fecha: '', evaluacion_id: '', peso: 1 })}>
            <Plus size={16} aria-hidden="true" /> Agregar columna
          </button>
          {porTraer.length ? (
            <button type="button" className="lib-btn" onClick={() => guardar((d) => ponerColumnas(d, porTraer))}>
              <CalendarDays size={16} aria-hidden="true" /> Traer del calendario ({porTraer.length})
            </button>
          ) : null}
          {/* El teclado numérico del teléfono no tiene letras. `preventDefault` mantiene el foco en la celda. */}
          <button type="button" className="lib-btn" disabled={!activa} title="No evaluado: no entra al promedio" onPointerDown={(e) => e.preventDefault()} onClick={() => activa && guardar((d) => ponerNotas(d, [{ ...activa, nota: 'NA' }]))}>
            Marcar NA
          </button>
          <EstadoGuardado />
        </div>
      ) : null}
      {!columnas.length ? (
        <Empty>{editable ? 'Agregue una columna o traiga las evaluaciones agendadas en el calendario.' : 'La planilla no tiene columnas.'}</Empty>
      ) : (
        <div className="ap-tabla" ref={tabla}>
          <table aria-label="Notas de apoyo">
            <thead>
              <tr>
                <th scope="col">Estudiante</th>
                {columnas.map((c) => {
                  const detalle = [c.fecha ? formatDate(c.fecha).slice(0, 5) : '', c.peso !== 1 ? `peso ${c.peso}` : ''].filter(Boolean).join(' · ');
                  return (
                    <th key={c.id} scope="col">
                      {editable ? (
                        <button type="button" className="ap-col" title="Editar columna" onClick={() => setEditando(c)}>
                          {c.titulo}
                          {detalle ? <small>{detalle}</small> : null}
                        </button>
                      ) : (
                        <div className="ap-col">
                          {c.titulo}
                          {detalle ? <small>{detalle}</small> : null}
                        </div>
                      )}
                    </th>
                  );
                })}
                <th scope="col">Promedio</th>
              </tr>
            </thead>
            <tbody>
              {students.map((x, fila) => (
                <tr key={x.id}>
                  <th scope="row">
                    {fila + 1}. {nombreLista(x)}
                  </th>
                  {columnas.map((c, col) => {
                    const nota = filas[x.id]?.[c.id];
                    return (
                      <td key={c.id}>
                        {editable ? (
                          <Celda
                            nota={nota}
                            label={`${c.titulo}, ${nombreLista(x)}`}
                            c={`${fila}-${col}`}
                            onFoco={() => setActiva({ student: x.id, columna: c.id })}
                            onFuera={() => setActiva(null)}
                            onNota={(n) => guardar((d) => ponerNotas(d, [{ student: x.id, columna: c.id, nota: n }]))}
                            onMover={(df, dc) => ir(fila + df, col + dc)}
                            onPegar={(e) => pegar(e, fila, col)}
                          />
                        ) : (
                          <span className={typeof nota === 'number' && nota < 40 ? 'ap-baja' : ''}>{textoNota(nota)}</span>
                        )}
                      </td>
                    );
                  })}
                  <td>
                    <strong className={finales[fila] !== null && finales[fila]! < 40 ? 'ap-baja' : ''}>{textoNota(finales[fila]) || '—'}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Promedio del curso</th>
                {columnas.map((c) => (
                  <td key={c.id}>{textoNota(promedioDe(students.map((x) => filas[x.id]?.[c.id]))) || '—'}</td>
                ))}
                <td>{textoNota(promedioDe(finales)) || '—'}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {editando ? <EditarColumna columna={editando} nueva={!columnas.some((c) => c.id === editando.id)} notas={students.filter((x) => filas[x.id]?.[editando.id] !== undefined).length} onGuardar={(c) => guardar((d) => ponerColumnas(d, [c]))} onQuitar={() => guardar((d) => quitarColumna(d, editando.id))} onClose={() => setEditando(null)} /> : null}
    </>
  );
}

function Celda({ nota, label, c, onFoco, onFuera, onNota, onMover, onPegar }: { nota: Nota | undefined; label: string; c: string; onFoco: () => void; onFuera: () => void; onNota: (n: Nota | '') => void; onMover: (df: number, dc: number) => boolean; onPegar: (e: React.ClipboardEvent) => void }) {
  const [txt, setTxt] = useState(textoNota(nota));
  // Llegó otro valor (pegado, NA, otro dispositivo): se muestra el vigente.
  useEffect(() => setTxt(textoNota(nota)), [nota]);
  const leida = leerNota(txt);
  const cerrar = () => {
    onFuera();
    if (leida === null) return; // queda en rojo hasta corregirla; no se guarda
    setTxt(textoNota(leida));
    if (leida !== (nota ?? '')) onNota(leida);
  };
  return (
    <input
      className={`ap-nota ${leida === null ? 'mala' : typeof leida === 'number' && leida < 40 ? 'baja' : ''}`}
      inputMode="decimal"
      autoComplete="off"
      maxLength={5}
      aria-label={label}
      aria-invalid={leida === null}
      title={leida === null ? 'Escriba una nota entre 1,0 y 7,0 o NA' : undefined}
      data-c={c}
      value={txt}
      onChange={(e) => setTxt(e.target.value)}
      onFocus={(e) => {
        onFoco();
        e.target.select();
      }}
      onBlur={cerrar}
      onPaste={onPegar}
      onKeyDown={(e) => {
        const df = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (e.key === 'Escape') setTxt(textoNota(nota));
        if (!df) return;
        e.preventDefault();
        if (!onMover(df, 0)) e.currentTarget.blur();
      }}
    />
  );
}

function EditarColumna({ columna, nueva, notas, onGuardar, onQuitar, onClose }: { columna: Columna; nueva: boolean; notas: number; onGuardar: (c: Columna) => void; onQuitar: () => void; onClose: () => void }) {
  const [f, setF] = useState({ titulo: columna.titulo, fecha: columna.fecha, peso: String(columna.peso) });
  const peso = Number(f.peso);
  const pesoOk = Number.isInteger(peso) && peso >= 1 && peso <= 100;
  return (
    <Modal title={nueva ? 'Agregar columna' : 'Editar columna'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!f.titulo.trim() || !pesoOk) return;
          onGuardar({ ...columna, titulo: f.titulo.trim().slice(0, 120), fecha: f.fecha, peso });
          onClose();
        }}
      >
        <TextInput label="Nombre" value={f.titulo} onChange={(titulo) => setF({ ...f, titulo })} required placeholder="Prueba de fracciones" />
        <TextInput label="Fecha (opcional)" type="date" value={f.fecha} onChange={(fecha) => setF({ ...f, fecha })} />
        <TextInput label="Peso en el promedio" type="number" value={f.peso} onChange={(v) => setF({ ...f, peso: v })} error={pesoOk ? undefined : 'Un número entero de 1 a 100'} hint="Con 1 en todas, valen lo mismo. Una con 2 vale el doble." />
        <div className="row end">
          {nueva ? null : (
            <button
              type="button"
              className="ghost danger"
              onClick={() => {
                if (notas && !window.confirm(`Se borrarán ${notas} ${notas === 1 ? 'nota' : 'notas'} de «${columna.titulo}». ¿Continuar?`)) return;
                onQuitar();
                onClose();
              }}
            >
              Quitar columna
            </button>
          )}
          <button type="submit" disabled={!f.titulo.trim() || !pesoOk}>
            Guardar
          </button>
        </div>
      </form>
    </Modal>
  );
}
