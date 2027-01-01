import { describe, expect, it, vi } from 'vitest';
import { docenteElegido, docentesVigentes, sesionDocente } from '../../apps/web/src/lib/docenteVisto';
import type { Rec, SyncClient } from '../../apps/web/src/lib/sync';
import { llamarPara, syncPara } from '../../apps/web/src/lib/verComo';

const r = (x: Record<string, unknown>) => ({ rev: 1, ...x }) as Rec;
const USERS = [
  r({ id: 'utp', role: 'directivo_utp', status: 'active', nombres: 'Ulises', apellidos: 'P', assigned_courses: [] }),
  r({ id: 'ana', role: 'docente', status: 'active', nombres: 'Ana', apellidos: 'P', assigned_courses: [] }),
  r({ id: 'doc', role: 'docente', status: 'active', nombres: 'Daniela', apellidos: 'P', assigned_courses: ['a'] }),
  r({ id: 'ree', role: 'docente', status: 'active', nombres: 'Rene', apellidos: 'P', assigned_courses: [], replaces_user_id: 'doc' }),
  r({ id: 'fue', role: 'docente', status: 'inactive', nombres: 'Fue', apellidos: 'P', assigned_courses: ['a'] }),
];
const CURSOS = [r({ id: 'a', name: '6° Básico A' }), r({ id: 'b', name: '5° Básico A' }), r({ id: 'c', name: '6° Básico B' })];
const ev = (id: string, x: Record<string, unknown>) => r({ id, student_id: 's1', course_id: 'a', date: '2026-05-04', area: 'docente', kind: 'anotacion', author_id: 'utp', confidentiality: 'normal', summary: id, ...x });
const TABLAS: Record<string, Rec[]> = {
  students: [r({ id: 's1', course_id: 'a', rut: '1-9' }), r({ id: 's2', course_id: 'b' })],
  student_events: [ev('normal', {}), ev('utp', { area: 'utp', confidentiality: 'area' }), ev('reservado', { confidentiality: 'restricted' }), ev('ajeno', { course_id: 'b' })],
  agreements: [r({ id: 'ag1', event_id: 'normal', course_id: 'a' }), r({ id: 'ag2', event_id: 'utp', course_id: 'a' }), r({ id: 'ag3', event_id: 'utp', course_id: 'a', responsible_id: 'doc' })],
  cases: [r({ id: 'caso', course_ids: ['a'] })],
  workshops: [],
};
const base = () => {
  const escrito = vi.fn();
  const sync = { select: (t: string) => TABLAS[t] ?? [], selectAll: (t: string) => TABLAS[t] ?? [], get: (t: string, id: string) => (TABLAS[t] ?? []).find((x) => x.id === id), mutate: escrito, queueMutate: escrito, sync: vi.fn(async () => {}), pendingWrites: () => 3 };
  return { escrito, sync: sync as unknown as SyncClient & { sync: ReturnType<typeof vi.fn> } };
};
const DOC = sesionDocente(USERS[2]!, USERS, CURSOS);

describe('ver el Libro como un docente', () => {
  it('ofrece docentes activos y arma la sesión como el servidor', () => {
    const d = docentesVigentes(USERS);
    expect(d.map((x) => x.id)).toEqual(['ana', 'doc', 'ree']);
    expect(docenteElegido(d, 'ree')?.id).toBe('ree');
    expect(docenteElegido(d, 'utp')?.id).toBe('doc');
    expect(DOC).toMatchObject({ role: 'docente', courses: ['a'] });
    expect(DOC.readCourses).toEqual(['c']);
    expect(DOC.perms).not.toContain('libro.edit_fichas');
    expect(sesionDocente(USERS[3]!, USERS, CURSOS).courses).toEqual(['a']);
  });

  it('entrega solo lo que el docente recibiría', () => {
    const v = syncPara(base().sync, DOC, undefined, 2026);
    expect(v.select('students').map((x) => [x.id, x.rut])).toEqual([['s1', undefined]]);
    const evs = v.select('student_events');
    expect(evs.map((x) => x.id)).toEqual(['normal', 'utp', 'reservado']);
    expect(evs.map((x) => [x.restricted ?? false, x.summary])).toEqual([[false, 'normal'], [true, undefined], [true, undefined]]);
    expect(v.select('agreements').map((x) => x.id)).toEqual(['ag1', 'ag3']);
    expect(v.select('cases')).toEqual([]);
    expect(v.get('student_events', 'ajeno')).toBeUndefined();
    // Misma referencia mientras nada cambie: las pantallas no se vuelven a dibujar.
    expect(v.select('student_events')).toBe(evs);
  });

  it('no escribe y trae lo que necesita para decidir', async () => {
    const { sync, escrito } = base();
    const v = syncPara(sync, DOC, undefined, 2026);
    await expect(v.mutate([])).rejects.toThrow(/no se guarda/);
    await expect(v.queueMutate([])).rejects.toThrow(/no se guarda/);
    expect(escrito).not.toHaveBeenCalled();
    await v.sync(['agreements']);
    expect(sync.sync).toHaveBeenCalledWith(['agreements', 'student_events'], undefined);
    expect(v.pendingWrites()).toBe(3);
  });

  it('del servidor solo pide lecturas y filtra el año cerrado con los cursos de ese año', async () => {
    const call = vi.fn(async () => ({ year: 2025, tables: { student_events: TABLAS.student_events } }));
    await expect(llamarPara(call, 'files.upload', DOC, undefined, 2026)).rejects.toThrow(/no se guarda/);
    await expect(llamarPara(call, 'mail.send', DOC, undefined, 2026)).rejects.toThrow(/no se guarda/);
    expect(call).not.toHaveBeenCalled();
    const res = (await llamarPara(call, 'archive.read', DOC, { 2025: ['b'] }, 2026)) as { tables: Record<string, Rec[]> };
    expect(res.tables.student_events!.map((x) => x.id)).toEqual(['ajeno']);
  });
});
