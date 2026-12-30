/** Muro de noticias (`libro_config`, id `lcf_noticia_…`, sin interfaz). Las lee todo el personal: no admite datos de estudiantes. */
import { privacyCheck } from './coberturaOa';
import { ownFields } from './horarios';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');
export const PREFIJO = 'lcf_noticia_';
export const esNoticia = (r: Rec) => r.id.startsWith(PREFIJO);

export interface Noticia {
  titulo: string;
  cuerpo: string;
  desde: string;
  hasta: string;
  destacada: boolean;
}
export const leerNoticia = (r: Rec): Noticia => ({ titulo: s(r.titulo), cuerpo: s(r.cuerpo), desde: s(r.desde), hasta: s(r.hasta), destacada: r.destacada === true });

const orden = (a: Rec, b: Rec) => Number(b.destacada === true) - Number(a.destacada === true) || (s(b.desde) || s(b.publicada_el)).localeCompare(s(a.desde) || s(a.publicada_el));
export const noticiasEn = (config: Rec[], hoy: string) => config.filter((r) => esNoticia(r) && (!s(r.desde) || s(r.desde) <= hoy) && s(r.hasta) >= hoy).sort(orden);
export const todasLasNoticias = (config: Rec[]) => config.filter(esNoticia).sort((a, b) => s(b.hasta).localeCompare(s(a.hasta)));

export function faltaNoticia(n: Noticia): string[] {
  const out: string[] = [];
  if (!n.titulo.trim()) out.push('Escriba un título.');
  if (!n.hasta) out.push('Indique hasta cuándo se muestra.');
  else if (n.desde && n.hasta < n.desde) out.push('La fecha de término es anterior a la de inicio.');
  const datos = privacyCheck(`${n.titulo}\n${n.cuerpo}`).filter((x) => ['rut', 'correo', 'telefono', 'nee', 'plan_nee', 'nomina'].includes(x.kind));
  if (datos.length) out.push(`Quite los datos personales: ${datos.map((x) => x.label.toLowerCase()).join('; ')}.`);
  return out;
}

export const opNoticia = (id: string, n: Noticia, cur?: Rec): MutateOp => ({ table: 'libro_config', op: 'upsert', id, expectedRev: cur?.rev ?? 0, data: { ...(cur ? ownFields(cur) : {}), ...n } });
export const opQuitarNoticia = (r: Rec): MutateOp => ({ table: 'libro_config', op: 'delete', id: r.id, expectedRev: r.rev });
