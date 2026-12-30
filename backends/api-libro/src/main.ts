/**
 * API_LIBRO · Cursos y estudiantes (DB_LIBRO_<AAAA>).
 * RBAC por curso y confidencialidad, evidencias en Drive, PIN de asistencia, años cerrados, IA anonimizada, correo y administración.
 * Solo desde el editor: bootstrapSpreadsheets(), emitirTokenPrueba(), reabrirAnio(), instalarTriggers() y medirCarga().
 */
import { gasCache, gasDrive, gasHttp, gasLock, gasMail, gasSheetsApi, systemClock } from '../../shared/gas_adapters';
import { createGasApp } from '../../shared/gas_app';
import { loadSchema } from '../../shared/schema';
import { medirCarga as medir } from './medir';
import { LIBRO_VERSION, libroService } from './service';

const app = createGasApp({
  service: 'API_LIBRO',
  version: LIBRO_VERSION,
  ...libroService({ drive: gasDrive, http: gasHttp, mail: gasMail }),
  dailyActions: ['admin.backup'],
});

export const doGet = app.doGet;
export const doPost = app.doPost;
export const bootstrapSpreadsheets = app.bootstrapSpreadsheets;
export const emitirTokenPrueba = app.emitirTokenPrueba;
export const reabrirAnio = app.reabrirAnio;
export const tareaDiaria = app.tareaDiaria;
export const instalarTriggers = app.instalarTriggers;

/** Mide la carga y el guardado de notas y leccionario en una planilla temporal con datos inventados. */
export function medirCarga() {
  const r = medir({ sheets: gasSheetsApi(), cache: gasCache(), lock: gasLock(), clock: systemClock }, loadSchema(), gasDrive());
  console.log(JSON.stringify(r, null, 2));
  return r;
}
