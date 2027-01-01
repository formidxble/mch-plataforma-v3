import { describe, expect, it } from 'vitest';
import { comoLector, sinSoloLectura } from '../../apps/web/src/lib/lectura';
import type { SessionUser } from '../../apps/web/src/lib/session';
import type { Rec } from '../../apps/web/src/lib/sync';
import { effectivePerms } from '../../backends/shared/rbac';

const DOC: SessionUser = { id: 'doc', email: '', nombres: '', apellidos: '', role: 'docente', perms: effectivePerms('docente', [], []), courses: ['6a', '5a'], readCourses: ['6b'], replacesUserId: null };
const fila = (course_id: string): Rec => ({ id: `r${course_id}`, rev: 1, course_id });

describe('cursos de solo lectura en la web', () => {
  it('en la web no se mezclan con los cursos propios y la ficha se abre sin nada que escribir', () => {
    const rows = [fila('6a'), fila('6b')];
    expect(sinSoloLectura('student_events', rows, ['6b'])).toEqual([rows[0]]);
    expect(sinSoloLectura('courses', rows, ['6b'])).toBe(rows);
    expect(sinSoloLectura('student_events', rows, undefined)).toBe(rows);
    const l = comoLector(DOC);
    expect(l.courses).toEqual(['6a', '5a', '6b']);
    expect(l.readCourses).toBeUndefined();
    expect(l.perms).toContain('libro.view_fichas');
    expect(l.perms.filter((p) => /create|edit|course_events/.test(p) && p.startsWith('libro'))).toEqual([]);
  });
});
