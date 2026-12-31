/** Un registro resumido en una línea (o dos, en la ficha del curso). Al abrirlo muestra la tarjeta completa con sus acciones. */
import { Flag, Lock, Paperclip } from 'lucide-react';
import { useState } from 'react';
import { anulado, etiquetaEvento, filasEvento, fechaCorta, nombreLista, seguimientoEv, sensibleEv } from '../../lib/libroRegistro';
import type { Rec } from '../../lib/sync';
import { str } from '../../ui/context';
import { RegistroCard, type CardCtx } from './RegistroCard';

/** «14 oct»: el año solo si no es el de la fecha de referencia. */
const corta = (d: unknown, anio: string) => (str(d).startsWith(anio) ? fechaCorta(d).replace(/\s+(de\s+)?\d{4}$/, '') : fechaCorta(d));

export function textoRegistro(e: Rec): string {
  if (e.restricted === true) return 'Registro reservado';
  const filas = filasEvento(e);
  return (filas.find((f) => f.largo) ?? filas[0])?.value.replace(/\s+/g, ' ') ?? '';
}

export function RegistroLinea({ e, ctx, anio, conEstudiante }: { e: Rec; ctx: CardCtx; anio: string; conEstudiante?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const tag = etiquetaEvento(e);
  const st = ctx.students.get(str(e.student_id));
  const acuerdos = (ctx.acuerdos.get(e.id) ?? []).filter((a) => a.status !== 'cumplido').length;
  return (
    <details className={`reg-linea ${anulado(e) ? 'is-anulado' : ''}`} open={abierto} onToggle={(ev) => setAbierto(ev.currentTarget.open)}>
      <summary>
        <time dateTime={str(e.date)}>{corta(e.date, anio)}</time>
        {conEstudiante ? <span className="quien">{nombreLista(st) || 'Estudiante'}</span> : null}
        <span className={`reg-tag ${tag.tono}`}>{tag.label}</span>
        <span className="cuerpo">{anulado(e) ? 'Anulado · ' : ''}{textoRegistro(e)}</span>
        <span className="marcas">
          {acuerdos ? <span>{acuerdos === 1 ? '1 acuerdo' : `${acuerdos} acuerdos`}</span> : null}
          {seguimientoEv(e) && e.restricted !== true ? <Flag size={13} aria-label="Marcado para seguimiento" /> : null}
          {ctx.adjuntos?.get(e.id)?.length ? <Paperclip size={13} aria-label="Con archivo" /> : null}
          {sensibleEv(e) ? <Lock size={13} aria-label="Registro sensible" /> : null}
        </span>
      </summary>
      {abierto ? <RegistroCard e={e} ctx={ctx} {...(conEstudiante ? { conEstudiante } : {})} ancho /> : null}
    </details>
  );
}
