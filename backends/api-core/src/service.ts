/** Configuración de API_CORE independiente de Apps Script (la usan `main.ts` y las pruebas E2E). */
import { adminActions } from '../../shared/admin';
import type { DriveApi, GoogleTokenInfo, MailSender } from '../../shared/types';
import { coreAdminActions } from './admin_core';
import { coreAuthActions } from './auth';
import { enrollmentActions } from './enrollment_actions';
import { coreGestionActions, coreGetActions } from './gestion';
import { prematriculaActions } from './prematricula_actions';
import { saveCoursesOfYear } from './promotion';
import { CORE_IMPORT_TABLES, CORE_PRESERVE_FIELDS, CORE_REVIVE_TABLES, coreAuthorize, coreLockedCheck, corePreFilter, corePrepareOps, coreRecordFilter } from './policy';

export const CORE_VERSION = '0.21.0';

export function coreService(io: { tokenInfo: () => GoogleTokenInfo; drive: () => DriveApi; mail: () => MailSender; azar?: () => string }) {
  const servedBooks = ['DB_CORE', 'DB_GESTION'];
  return {
    servedBooks,
    authorize: coreAuthorize,
    preFilter: corePreFilter,
    recordFilter: coreRecordFilter,
    prepareOps: corePrepareOps,
    lockedCheck: coreLockedCheck,
    fullSyncTables: ['student_health'],
    actions: {
      ...coreAuthActions(io.tokenInfo),
      ...coreGestionActions(io.drive),
      ...coreAdminActions({ drive: io.drive, mail: io.mail }),
      ...enrollmentActions(),
      ...prematriculaActions(io.azar),
      ...adminActions(servedBooks, { importTables: CORE_IMPORT_TABLES, reviveTables: CORE_REVIVE_TABLES, preserveFields: CORE_PRESERVE_FIELDS, drive: io.drive, beforeYearChange: saveCoursesOfYear }),
    },
    getActions: coreGetActions(),
  };
}
