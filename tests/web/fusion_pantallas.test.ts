import { describe, expect, it } from 'vitest';
import { atajo } from '../../apps/web/src/lib/atajos';
import { opCitaEnPapel, estadoCita, puedeReabrirCita, opReabrirCita } from '../../apps/web/src/lib/libroEntrevistas';
import { enLista, informesDe } from '../../apps/web/src/lib/libroInformes';
import { filtrar } from '../../apps/web/src/lib/libroReuniones';
import { entradaDe, entradasDe, forProfile, GRUPOS, grupoDe, NAV, navFor, vistaDe } from '../../apps/web/src/lib/nav';
import type { SessionUser } from '../../apps/web/src/lib/session';
import type { Rec } from '../../apps/web/src/lib/sync';
import { effectivePerms, type Role } from '../../backends/shared/rbac';

const user = (role: Role): SessionUser => ({ id: 'u', email: '', nombres: 'N', apellidos: 'A', role, courses: ['*'], perms: effectivePerms(role, [], []) }) as unknown as SessionUser;

describe('páginas que comparten una entrada del menú', () => {
  it('cada vista existe en el menú y pertenece a un solo grupo en cada perfil', () => {
    for (const profile of ['utp', 'docente'] as const) {
      const rutas = GRUPOS.filter((g) => !g.profile || g.profile === profile).flatMap((g) => g.vistas.map((v) => v.path));
      for (const p of rutas) expect(NAV.some((i) => i.path === p), p).toBe(true);
      expect(new Set(rutas).size).toBe(rutas.length);
    }
  });

  it('las secciones de Enfermería son la misma vista; la declaración del seguro, no', () => {
    expect(vistaDe('/libro/enfermeria/accidentes')).toBe('/libro/enfermeria');
    expect(vistaDe('/libro/enfermeria/seguro/sev_1')).toBe('/libro/enfermeria/seguro/sev_1');
    expect(vistaDe('/libro/informes/ficha/estudiante/stu_1')).toBe('/libro/informes');
    expect(vistaDe('/libro/informes/certificados')).toBe('/libro/informes/certificados');
    expect(vistaDe('/libro/reuniones/sev_1')).toBe('/libro/reuniones/sev_1');
  });

  it('un grupo ocupa una entrada y solo ofrece las vistas que la persona puede abrir', () => {
    for (const r of ['docente', 'pie', 'convivencia', 'directivo_utp', 'admin'] as const) {
      const profile = r === 'admin' || r === 'directivo_utp' ? 'utp' : 'docente';
      const items = forProfile(navFor(user(r), 2027), profile);
      const entradas = entradasDe(items, profile);
      expect(new Set(entradas.map((e) => `${e.app} ${e.label}`)).size).toBe(entradas.length);
      for (const i of items) {
        const g = grupoDe(i.path, items, profile);
        if (g) for (const v of g.vistas) expect(items.some((x) => x.path === v.path)).toBe(true);
        // Ninguna página queda sin entrada que la represente.
        if (!i.hidden) expect(entradas.some((e) => e.path === entradaDe(i.path, items, profile)), `${r} ${i.path}`).toBe(true);
      }
    }
  });
});

describe('direcciones antiguas', () => {
  it('llevan a la vista que las reemplaza y conservan los datos de la dirección', () => {
    expect(atajo('/registro/asistencia')).toBe('/libro/asistencia/planilla');
    expect(atajo('/libro/cartas/certificados')).toBe('/libro/informes/certificados');
    expect(atajo('/libro/pie/planes')).toBe('/libro/planes/revision');
    expect(atajo('/libro/cartas/actas')).toBe('/libro/entrevistas/cartas');
    expect(atajo('/libro/asistencia/control')).toBe('/control-asistencia');
    expect(atajo('/registro/enfermeria/seguro/sev_1')).toBe('/libro/enfermeria/seguro/sev_1');
    expect(atajo('/libro/entrevistas/firmadas')).toBe('/libro/entrevistas/registro?copia=sin');
    expect(atajo('/libro/traspaso/plazo')).toBe('/libro/configuracion/traspaso');
    expect(atajo('/licencias?ver=dias')).toBe('/permisos-adm?tipo=licencias&ver=dias');
    expect(atajo('/libro/asistencia')).toBeNull();
  });
  it('ninguna termina en otra dirección antigua', () => {
    for (const p of ['/inicio-docente', '/coberturas', '/parte-diario', '/pme', '/licencias', '/revision-datos', '/sin-clases', '/registro', '/libro/entrevistas/acuerdos']) expect(atajo(atajo(p)!)).toBeNull();
  });
});

describe('entrevista realizada con la ficha en papel', () => {
  const cita = { id: 'agr_1', rev: 4, kind: 'entrevista', status: 'pendiente', due_date: '2026-05-04', history: [] } as unknown as Rec;
  it('se cierra como realizada, sin registro, y se puede reabrir', () => {
    const op = opCitaEnPapel(cita, 'u', 10);
    const a = { ...op.data, rev: 5 } as unknown as Rec;
    expect(op.expectedRev).toBe(4);
    expect(estadoCita(a, '2026-06-01')).toBe('realizada');
    expect(a.event_id).toBeUndefined();
    expect(a.history).toHaveLength(1);
    expect(puedeReabrirCita(a)).toBe(true);
    expect(opReabrirCita(a, 'u', 11).data).toMatchObject({ status: 'pendiente', outcome: null });
  });
});

describe('informes y reuniones', () => {
  it('la asistencia ocupa un lugar en la lista y el historial de otras personas es de UTP', () => {
    const utp = enLista(informesDe({ role: 'directivo_utp' })).map((x) => x.id);
    const conv = enLista(informesDe({ role: 'convivencia' })).map((x) => x.id);
    expect(utp.filter((x) => /asistencia/.test(x))).toEqual(['asistencia']);
    expect(utp).toHaveLength(14);
    expect(conv).toHaveLength(12);
    expect(conv).not.toContain('funcionario');
  });
  it('cada tipo de reunión tiene su propia lista', () => {
    const l = [{ id: 'a', rev: 1, kind: 'reunion_lineal', date: '2026-05-01' }, { id: 'b', rev: 1, kind: 'consejo_evaluacion', date: '2026-05-02' }] as unknown as Rec[];
    const f = { courseId: '', estado: 'todas' as const };
    expect(filtrar(l, 'reunion_lineal', f).map((e) => e.id)).toEqual(['a']);
    expect(filtrar(l, 'reunion_especial', f)).toEqual([]);
  });
});
