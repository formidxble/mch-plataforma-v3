/**
 * Avisos a las familias (sin interfaz): arma borradores de Gmail con los apoderados en copia oculta. La plataforma no envía
 * ni guarda el mensaje: lo revisa y envía la persona desde su propio correo.
 */
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const CORREO = /^[^\s@,;<>]+@[^\s@,;<>]+\.[A-Za-z]{2,}$/;

export function correosDe(student: Rec, conSuplente: boolean): string[] {
  const c = obj(student.contacto);
  const t = obj(c.titular);
  const u = obj(c.suplente);
  return [s(t.email) || s(t.correo), ...(conSuplente ? [s(u.email) || s(u.correo)] : [])].map((x) => x.toLowerCase()).filter((x) => CORREO.test(x));
}

export interface Destinatarios {
  correos: string[];
  /** Estudiantes sin ningún correo válido: hay que avisarles de otra forma. */
  sinCorreo: Rec[];
}
export function destinatarios(students: Rec[], conSuplente: boolean): Destinatarios {
  const correos = new Set<string>();
  const sinCorreo: Rec[] = [];
  for (const x of students) {
    const l = correosDe(x, conSuplente);
    if (!l.length) sinCorreo.push(x);
    for (const c of l) correos.add(c);
  }
  return { correos: [...correos], sinCorreo };
}

/** Largo máximo del enlace: más allá, algunos navegadores lo cortan y se perderían destinatarios sin aviso. */
const MAX_URL = 6000;
/** Tope por mensaje: Gmail limita los destinatarios de un correo. */
const MAX_CORREOS = 90;

export const enlaceBorrador = (bcc: string[], asunto: string, texto: string) => `https://mail.google.com/mail/?view=cm&fs=1&bcc=${encodeURIComponent(bcc.join(','))}&su=${encodeURIComponent(asunto)}&body=${encodeURIComponent(texto)}`;

/** Reparte a los destinatarios en los borradores necesarios. Si el texto es demasiado largo para el enlace, devuelve `null`. */
export function borradores(correos: string[], asunto: string, texto: string): { bcc: string[]; url: string }[] | null {
  const out: { bcc: string[]; url: string }[] = [];
  let grupo: string[] = [];
  const cerrar = () => grupo.length && out.push({ bcc: grupo, url: enlaceBorrador(grupo, asunto, texto) });
  for (const c of correos) {
    if (enlaceBorrador([c], asunto, texto).length > MAX_URL) return null;
    if (grupo.length >= MAX_CORREOS || enlaceBorrador([...grupo, c], asunto, texto).length > MAX_URL) {
      cerrar();
      grupo = [];
    }
    grupo.push(c);
  }
  cerrar();
  return out;
}
