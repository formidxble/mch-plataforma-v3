import { describe, expect, it } from 'vitest';
import { coreRecordFilter, corePreFilter } from '../../backends/api-core/src/policy';
import { libroAuthorize, libroPreFilter, libroRecordFilter } from '../../backends/api-libro/src/policy';
import { claimsForYear, type SessionClaims } from '../../backends/shared/jwt_auth';
import { cursosDeLectura } from '../../backends/shared/niveles';
import { effectivePerms } from '../../backends/shared/rbac';
import type { AccessContext } from '../../backends/shared/router';
import type { HeadlessRecord } from '../../backends/shared/sheets_engine';

const CURSOS = [
  { id: '6a', name: '6° Básico A' },
  { id: '6b', name: '6° Básico B' },
  { id: '6c', name: '6° Básico C', status: 'inactivo' },
  { id: '5a', name: '5° Básico A' },
  { id: '5b', name: '5° Básico B' },
  { id: '2ma', name: '2° Medio A' },
];
const DOC = { sub: 'doc', email: '', role: 'docente', perms: effectivePerms('docente', [], []), courses: ['6a', '5a'], readCourses: ['6b'], coursesByYear: { 2025: ['5b'] }, replacesUserId: null, sessionVer: 0, iss: '', iat: 0, exp: 0 } as SessionClaims;
const fila = (course_id: string, x: Record<string, unknown> = {}) => ({ id: 'r1', rev: 1, course_id, student_id: 's', ...x }) as unknown as HeadlessRecord;
const ve = (u: SessionClaims, t: string, r: HeadlessRecord) => !!libroRecordFilter(u, () => new Map())(t, r);

describe('lectura del nivel que rinde Simce', () => {
  it('suma los otros cursos activos del nivel, solo si rinde', () => {
    expect(cursosDeLectura(CURSOS, ['6a', '5a'])).toEqual(['6b']);
    expect(cursosDeLectura(CURSOS, ['5a'])).toEqual([]);
    expect(cursosDeLectura(CURSOS, [])).toEqual([]);
  });

  it('lee las fichas de esos cursos, pero no salud, traspaso ni apuntes, y lo reservado sigue reservado', () => {
    const core = coreRecordFilter(DOC, () => new Map([['s', fila('6b', { id: 's' })]]));
    expect(core('students', fila('6b'))).toBeTruthy();
    expect(core('students', fila('5b'))).toBeNull();
    expect(core('student_health', fila('', { que_hacer: 'Llamar' }))).toBeNull();
    expect(corePreFilter(DOC)!('students', () => '6b')).toBe(true);
    expect(libroPreFilter(DOC)!('student_events', () => '6b')).toBe(true);
    for (const t of ['student_events', 'attendance', 'grades', 'course_events']) {
      expect(ve(DOC, t, fila('6b')), t).toBe(true);
      expect(ve(DOC, t, fila('5b')), t).toBe(false);
    }
    for (const t of ['course_sections', 'evaluations', 'teacher_records']) expect(ve(DOC, t, fila('6b')), t).toBe(false);
    expect(libroRecordFilter(DOC)('student_events', fila('6b', { confidentiality: 'restricted', summary: 'x' }))).toMatchObject({ restricted: true });
  });

  it('no escribe en ellos ni los conserva en un año anterior', () => {
    const op = (course_id: string) => ({ action: 'mutate', tables: ['student_events'], ops: [{ table: 'student_events', op: 'upsert', id: 'sev_1', expectedRev: 0, data: { student_id: 's', course_id, area: 'docente', kind: 'anotacion' } }], current: () => new Map(), currentByIds: () => new Map() }) as unknown as AccessContext;
    expect(libroAuthorize(DOC, op('6a'))).toBe(true);
    expect(libroAuthorize(DOC, op('6b'))).toBe(false);
    expect(claimsForYear(DOC, 2025, 2026)).toMatchObject({ courses: ['5b'] });
    expect(claimsForYear(DOC, 2025, 2026).readCourses).toBeUndefined();
  });
});
