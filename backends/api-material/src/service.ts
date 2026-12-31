/** Configuración de API_MATERIAL independiente de Apps Script (la usan `main.ts` y las pruebas E2E). */
import { adminActions } from '../../shared/admin';
import { aiActions } from '../../shared/ai_mail';
import type { DriveApi, HttpClient } from '../../shared/types';
import { materialActions } from './actions';
import { materialAuthorize, materialPreFilter, materialPrepareOps, materialRecordFilter } from './policy';

export const MATERIAL_VERSION = '0.7.1';

export function materialService(io: { drive: () => DriveApi; http: () => HttpClient }) {
  const servedBooks = ['DB_MATERIAL'];
  const completeTables = { materials: ['material.relocate'], unit_plannings: ['material.relocate'], material_reviews: ['material.relocate'] };
  return {
    servedBooks,
    authorize: materialAuthorize,
    preFilter: materialPreFilter,
    recordFilter: materialRecordFilter,
    prepareOps: materialPrepareOps,
    actions: {
      ...materialActions(io.drive),
      ...aiActions({ perms: ['material.plan_edit'], http: io.http }),
      ...adminActions(servedBooks, {
        completeTables,
        importTables: {
          ...completeTables,
          plan_history_detail: ['material.relocate'],
          plan_history: ['material.relocate'],
          plan_expectations: ['material.relocate'],
          material_reports: ['material.relocate'],
        },
        drive: io.drive,
      }),
    },
  };
}
