/**
 * Documentos imprimibles de matrícula (V3.1 C6). Lógica pura con lista blanca de campos: nada de la ficha clínica ni de
 * claves que esta pantalla no conozca llega al papel.
 */
import type { Enrollment, EnrollmentForm, EnrollmentStudentRecord } from '../../../../../backends/shared/enrollment';
import { formatDate } from '../../lib/dates';
import { ESTADOS, fichaDesde, nombreLegal, PERSONAS, TITULO_PERSONA, type FichaForm } from './matricula';

export interface Compromiso {
  codigo: string;
  label: string;
  obligatorio: boolean;
}

export const compromisos = (anio: number): Compromiso[] => [
  { codigo: `reglamento_interno_${anio}`, label: `Conozco y acepto el reglamento interno ${anio}`, obligatorio: true },
  { codigo: `compromiso_apoderado_${anio}`, label: `Compromiso del apoderado ${anio}: asistencia, puntualidad y reuniones`, obligatorio: true },
  { codigo: 'uso_imagen_institucional', label: 'Autorizo el uso de imagen en actividades institucionales', obligatorio: false },
];

export const DOCUMENTOS_REQUERIDOS: { codigo: string; label: string }[] = [
  { codigo: 'certificado_nacimiento', label: 'Certificado de nacimiento' },
  { codigo: 'certificado_estudios', label: 'Certificado de estudios del año anterior' },
  { codigo: 'informe_personalidad', label: 'Informe de personalidad' },
  { codigo: 'identificacion_apoderado', label: 'Copia de identificación del apoderado titular' },
];

/** Lo que falta entregar o aceptar. */
export function documentosPendientes(f: Pick<FichaForm, 'recibidos' | 'aceptaciones'>, anio: number): string[] {
  return [
    ...DOCUMENTOS_REQUERIDOS.filter((d) => !f.recibidos.includes(d.codigo)).map((d) => d.label),
    ...compromisos(anio)
      .filter((c) => c.obligatorio && !f.aceptaciones.includes(c.codigo))
      .map((c) => `Firma: ${c.label}`),
  ];
}

export type TipoDocumento = 'comprobante' | 'ficha' | 'compromisos';
export const TITULO_DOCUMENTO: Record<TipoDocumento, string> = { comprobante: 'Comprobante de matrícula', ficha: 'Ficha de matrícula', compromisos: 'Compromisos de matrícula' };

export interface Documento {
  titulo: string;
  secciones: { titulo: string; filas: [string, string][] }[];
  firmas: string[];
}

export function documentoMatricula(tipo: TipoDocumento, d: { matricula: Enrollment; student: EnrollmentStudentRecord; form?: EnrollmentForm | undefined; curso: string }): Documento {
  const { matricula: m, student } = d;
  const f = fichaDesde(student, m, d.form);
  const utiles = (filas: [string, string][]) => filas.filter(([, v]) => v !== '');
  const estudiante: [string, string][] = utiles([
    ['Estudiante', nombreLegal(student)],
    ['RUN o identificador', f.rut],
    ['Fecha de nacimiento', formatDate(f.fecha_nacimiento)],
  ]);
  const matricula: [string, string][] = utiles([
    ['Año escolar', String(m.anio)],
    ['N° de matrícula', m.numero],
    ['Estado', ESTADOS[m.status]],
    ['Nivel', m.nivel],
    ['Curso', d.curso || 'Por asignar'],
    ['Fecha de matrícula', formatDate(m.fecha_matricula)],
    ['Fecha de ingreso', formatDate(f.fecha_ingreso)],
    ['Fecha de retiro', m.status === 'retirada' ? formatDate(m.fecha_retiro) : ''],
    ['Procedencia', m.procedencia ?? ''],
  ]);
  const titular: [string, string][] = utiles([
    ['Nombre', f.titular.nombre],
    ['Parentesco', f.titular.parentesco],
    ['Teléfono', f.titular.telefono],
    ['Correo', f.titular.correo],
  ]);
  const secciones: Documento['secciones'] = [
    { titulo: 'Estudiante', filas: estudiante },
    { titulo: 'Matrícula', filas: matricula },
  ];
  if (tipo === 'comprobante') secciones.push({ titulo: 'Apoderado titular', filas: titular });
  if (tipo === 'ficha') {
    secciones.push({ titulo: 'Domicilio y contacto', filas: utiles([['Dirección', f.direccion], ['Comuna', f.comuna], ['Teléfono', f.telefono], ['Correo', f.correo], ['Vive con', f.vive_con]]) });
    for (const q of PERSONAS) {
      const p = f[q];
      secciones.push({ titulo: TITULO_PERSONA[q], filas: utiles([['Nombre', p.nombre], ['RUN', p.run], ['Parentesco', p.parentesco], ['Teléfono', [p.telefono, p.telefono2].filter(Boolean).join(' · ')], ['Correo', p.correo], ['Domicilio', [p.direccion, p.comuna].filter(Boolean).join(', ')]]) });
    }
    secciones.push({ titulo: 'Emergencias', filas: f.emergencias.map((c, i): [string, string] => [`Contacto ${i + 1}`, [c.nombre, c.parentesco, c.telefono].filter(Boolean).join(' · ')]) });
    secciones.push({ titulo: 'Autorizados para retirar', filas: f.autorizados.map((c, i): [string, string] => [`Persona ${i + 1}`, [c.nombre, c.parentesco, c.run, c.telefono].filter(Boolean).join(' · ')]) });
  }
  if (tipo === 'compromisos') {
    secciones.push({ titulo: 'Apoderado titular', filas: titular });
    secciones.push({ titulo: 'Compromisos', filas: compromisos(m.anio).map((c): [string, string] => [c.label, f.aceptaciones.includes(c.codigo) ? 'Aceptado' : 'Pendiente']) });
  }
  const pendientes = documentosPendientes(f, m.anio);
  if (tipo !== 'compromisos' && pendientes.length) secciones.push({ titulo: 'Documentos pendientes', filas: pendientes.map((p, i): [string, string] => [String(i + 1), p]) });
  return { titulo: `${TITULO_DOCUMENTO[tipo]} ${m.anio}`, secciones: secciones.filter((s) => s.filas.length > 0), firmas: ['Apoderado titular', 'Secretaría'] };
}
