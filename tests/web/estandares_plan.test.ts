import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Catalog } from '../../apps/web/src/lib/catalog';
import { estandaresDeOas, evaluacionDesdeEstandar, loadSugerencias, nivelesDe } from '../../apps/web/src/lib/estandaresPlan';

const json = (n: string) => JSON.parse(readFileSync(new URL(`../../apps/web/public/catalogo/${n}`, import.meta.url), 'utf8'));
const cat = json('oa-catalog.json') as Catalog;
const sug = json('oa-sugerencias.json') as Record<string, string>;
const stds = new Map(cat.estandares_simce.map((s) => [s.id, s]));

describe('estándares SIMCE al planificar', () => {
  it('conserva los 871 vínculos y los 155 estándares', () => {
    const todos = estandaresDeOas(cat.oas, stds);
    expect(todos).toHaveLength(155);
    expect(todos.reduce((n, e) => n + e.oas.length, 0)).toBe(871);
  });

  it('cada OA vinculado tiene su sugerencia para guías y ninguna queda huérfana', () => {
    const vinculados = cat.oas.filter((o) => o.estandares_simce.length).map((o) => o.id);
    expect(Object.keys(sug).sort()).toEqual(vinculados.sort());
    expect(Object.values(sug).every((t) => t.trim().length > 10)).toBe(true);
  });

  it('pone primero los vínculos directos', () => {
    const peso = { directo: 0, progresion: 1, indirecto: 2 };
    const orden = estandaresDeOas(cat.oas.filter((o) => o.curso === '4b' && o.asignatura === 'matematica'), stds).map((e) => peso[e.oas[0]!.vinculo]);
    expect(orden.length).toBeGreaterThan(1);
    expect(orden).toEqual([...orden].sort());
  });

  it('todo estándar entrega al menos un nivel para la evaluación y no inventa los vacíos', () => {
    for (const s of cat.estandares_simce) {
      const ns = nivelesDe(s);
      expect(ns.length, s.codigo).toBeGreaterThan(0);
      expect(evaluacionDesdeEstandar(s, ns[0]!.nivel)).toContain(ns[0]!.texto);
    }
    const sinSobre = cat.estandares_simce.find((s) => !s.descriptor_sobre_adecuado)!;
    expect(evaluacionDesdeEstandar(sinSobre, 'sobre')).toBe('');
  });

  it('si las sugerencias no se descargan, sigue sin ellas y lo reintenta', async () => {
    const malo = vi.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch;
    expect(await loadSugerencias('x', malo)).toEqual({});
    const bueno = vi.fn(async () => new Response(JSON.stringify({ a: 'b' }))) as unknown as typeof fetch;
    expect(await loadSugerencias('x', bueno)).toEqual({ a: 'b' });
  });
});
