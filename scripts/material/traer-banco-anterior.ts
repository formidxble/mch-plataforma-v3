/**
 * Trae a esta plataforma lo publicado por el banco anterior (`mch-material`): materiales que faltan y resultados.
 *
 *   node scripts/material/traer-banco-anterior.ts --origen <carpeta public/data> [--cargados datos/convertido/materials.json]
 *
 * Escribe `materials.json` y `material_reports.json` en `datos/convertido/etapa8/` (fuera de Git) y solo muestra conteos.
 * Después se cargan con `scripts/migracion/importar.ts`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Catalog } from '../../apps/web/src/lib/catalog.ts';
import { informes, materiales } from './banco_anterior.ts';

const { values: args } = parseArgs({ options: { origen: { type: 'string' }, cargados: { type: 'string', default: 'datos/convertido/materials.json' } } });
if (!args.origen) {
  console.error('Uso: node scripts/material/traer-banco-anterior.ts --origen <carpeta public/data> [--cargados <materials.json>]');
  process.exit(1);
}
if (!existsSync('datos')) {
  console.error('Ejecute este comando desde la carpeta que contiene `datos/` (ignorada por Git).');
  process.exit(1);
}
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const cat = json(join(raiz, 'apps/web/public/catalogo/oa-catalog.json')) as Catalog;
const ya = new Set<string>((json(args.cargados) as { id: string }[]).map((r) => r.id));
const mat = materiales(json(join(args.origen, 'banco-docente.json')), cat, ya);
const importacion = join(args.origen, 'importacion.json');
const inf = informes(json(join(args.origen, 'evaluacion-dia-simce.json')), existsSync(importacion) ? json(importacion) : null, cat);
const salida = 'datos/convertido/etapa8';
mkdirSync(salida, { recursive: true });
writeFileSync(join(salida, 'materials.json'), JSON.stringify(mat.registros));
writeFileSync(join(salida, 'material_reports.json'), JSON.stringify(inf.registros));
console.log('materials', mat.conteos);
console.log('material_reports', inf.conteos);
