/**
 * Datos del estudiante que no vienen de la matrícula (docs/02 `students`): los registra `libro.edit_fichas` y ninguna
 * importación los borra (`CORE_PRESERVE_FIELDS`).
 *
 * - `nombre_social`: cómo pide ser llamado(a). Los documentos oficiales (certificados y actas) usan el nombre legal.
 * - `retiro`: personas autorizadas a retirarlo y, si existe, la restricción. El texto de la restricción lo leen inspectoría,
 *   UTP y administración; los demás solo saben que hay una.
 */
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { HeadlessRecord } from '../../shared/sheets_engine';
import { lista, objeto, texto, type Data } from '../../shared/validar';

export function prepareStudent(raw: Data): Data {
  const data: Data = { ...raw };
  if ('nombre_social' in data) data.nombre_social = texto(data.nombre_social, 'nombre_social', 80);
  if (data.retiro !== undefined && data.retiro !== null) {
    const r = objeto(data.retiro, 'retiro');
    data.retiro = {
      autorizados: lista(r.autorizados, 'autorizados', 10).map((x) => {
        const a = objeto(x, 'autorizados');
        return { nombre: texto(a.nombre, 'nombre', 160, true), relacion: texto(a.relacion, 'relacion', 80), telefono: texto(a.telefono, 'telefono', 40) };
      }),
      restriccion: texto(r.restriccion, 'restriccion', 500),
    };
  }
  return data;
}

export function filtrarRetiro(u: SessionClaims, r: HeadlessRecord): HeadlessRecord {
  const x = r.retiro as Data | null | undefined;
  if (!x || !x.restriccion || isAdmin(u) || ['libro.edit_fichas', 'libro.attendance_edit', 'core.imports'].some((p) => hasPerm(u, p))) return r;
  const { restriccion: _oculta, ...resto } = x;
  return { ...r, retiro: { ...resto, hay_restriccion: true } };
}

/** Noticia del colegio (`libro_config`, id `lcf_noticia_…`): la ven todos los funcionarios, así que no admite datos de estudiantes. */
export function prepareNoticia(id: string, d: Data, now: string, autor: string): Data {
  return {
    clave: id.slice(4),
    titulo: texto(d.titulo, 'titulo', 120, true),
    cuerpo: texto(d.cuerpo, 'cuerpo', 2000),
    desde: texto(d.desde, 'desde', 10),
    hasta: texto(d.hasta, 'hasta', 10, true),
    destacada: d.destacada === true,
    publicada_el: typeof d.publicada_el === 'string' && d.publicada_el ? d.publicada_el : now,
    publicada_por: typeof d.publicada_por === 'string' && d.publicada_por ? d.publicada_por : autor,
  };
}
