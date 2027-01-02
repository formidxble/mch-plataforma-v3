import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../../apps/web/src');
const AREAS = join(SRC, 'modules/libro/areas');
const archivos = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? archivos(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
/** Un área con dirección propia tiene `index.tsx`; las demás carpetas son piezas de otras. */
const areas = readdirSync(AREAS, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(AREAS, e.name, 'index.tsx'))).map((e) => e.name);

/** Segunda parte de la ruta que cada área atiende con un nombre fijo. Un área nueva o una vista nueva se agrega aquí. */
const VISTAS: Record<string, string[]> = {
  asistencia: ['planilla', 'panel', 'justificaciones', 'suspensiones'],
  cargas: ['nomina', 'matricula', 'matricula-anual', 'sin-curso', 'notas', 'funcionarios', 'exportar'],
  configuracion: ['cartas', 'correos', 'metas', 'traspaso', 'firmantes', 'normativas', 'faltas', 'evaluaciones', 'variables'],
  enfermeria: ['atenciones', 'accidentes', 'estadisticas', 'seguro', 'salud'],
  entrevistas: ['registrar', 'cita', 'ficha', 'ficha-en-blanco', 'historial', 'registro', 'cartas', 'jefes', 'firmadas', 'acuerdos', 'solicitudes', 'metas', 'correos'],
  informes: ['registros', 'ficha', 'presentaciones', 'certificados'],
  pie: ['registro'],
  planes: ['revision'],
  resultados: ['dia', 'lector', 'prebasica', 'condiciones'],
  reuniones: ['apoderados', 'especiales'],
  riesgos: ['curso', 'imprimir'],
  traspaso: ['mis', 'personas', 'nuevos', 'curso', 'nuevo', 'imprimir'],
};

describe('enlaces entre áreas del Libro', () => {
  const textos = archivos(SRC).map((f) => ({ f: f.slice(SRC.length + 1), t: readFileSync(f, 'utf8') }));
  it('todos llegan a un área y a una vista que existen', () => {
    const rotos: string[] = [];
    let total = 0;
    for (const { f, t } of textos) {
      // Las direcciones antiguas están ahí a propósito.
      if (f === 'lib/atajos.ts') continue;
      for (const m of t.matchAll(/["'`#]\/libro\/([a-z-]+)(?:\/([a-z-]+))?(?=["'`/?])/g)) {
        total++;
        const [, area = '', vista] = m;
        if (area === 'panel' && !vista) continue;
        if (!areas.includes(area) || (vista && !VISTAS[area]?.includes(vista))) rotos.push(`${f}: ${m[0].slice(1)}`);
      }
    }
    expect(rotos).toEqual([]);
    expect(total).toBeGreaterThan(60);
  });
  it('no quedan áreas por construir', () => {
    expect(textos.filter((x) => /PorConstruir/.test(x.t)).map((x) => x.f)).toEqual([]);
  });
});
