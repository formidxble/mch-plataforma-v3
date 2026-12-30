/**
 * Calendario de evaluaciones para las familias: páginas estáticas que arma `scripts/familias/generar.ts` al publicar la
 * web. Quien las visita no consulta a Google ni carga la plataforma. Sin JavaScript.
 */
import nombres from './asignaturasNombres.json';
import { nombreAsignatura } from './apuntes';
import { longDate } from './dates';
import { typeLabel } from './evaluaciones';

export interface EvaluacionPublica {
  fecha: string;
  asignatura: string;
  tipo: string;
}
export interface CursoPublico {
  id: string;
  nombre: string;
}

const CARPETA = 'evaluaciones';
/** `crs_1a` → `1a.html`. El id no cambia aunque cambie el nombre del curso. */
export const archivoCurso = (id: string) => `${id.replace(/^crs_/, '').toLowerCase().replace(/[^a-z0-9_-]/g, '')}.html`;
/** Dirección para compartir con las familias de un curso (o para que elijan el suyo). */
export const enlacePublico = (base: string, curso = '') => new URL(`${CARPETA}/${curso ? archivoCurso(curso) : ''}`, base.split('#')[0]).href;

export function evaluacionesPorDia(list: EvaluacionPublica[]): { fecha: string; items: EvaluacionPublica[] }[] {
  const dias = new Map<string, EvaluacionPublica[]>();
  for (const e of [...list].sort((a, b) => a.fecha.localeCompare(b.fecha))) dias.set(e.fecha, [...(dias.get(e.fecha) ?? []), e]);
  return [...dias.entries()].map(([fecha, items]) => ({ fecha, items }));
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CSS = `*{box-sizing:border-box}body{margin:0;background:#f8fafc;color:#0f172a;font:16px/1.5 system-ui,sans-serif}main{max-width:640px;margin:0 auto;padding:20px 16px 40px}header{display:flex;align-items:center;gap:12px;margin-bottom:16px}header p{margin:0;color:#475569;font-size:14px}h1{margin:0;font-size:22px;line-height:1.25;color:#1e3a68}h2{margin:0 0 6px;font-size:14px;color:#1e3a68}ul{list-style:none;margin:0;padding:0}.dias,.cursos{display:grid;gap:10px}.dias>li{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;break-inside:avoid}.dias ul li{display:flex;justify-content:space-between;gap:12px;padding:6px 0}.dias ul li+li{border-top:1px solid #e2e8f0}.dias span{color:#475569;text-align:right}.cursos{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}.cursos a{display:block;background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:12px 14px;color:#1e3a68;font-weight:600;text-decoration:none}a{color:#1e3a68}summary{margin:16px 0 10px;cursor:pointer;color:#1e3a68;font-weight:600}footer{margin-top:20px;font-size:13px;color:#475569}`;

const pagina = (titulo: string, cuerpo: string, pie: string) => `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="robots" content="noindex">
<title>${esc(titulo)} · Colegio Marina de Chile</title>
<link rel="icon" href="../favicon-32.png">
<style>${CSS}</style>
</head>
<body>
<main>
<header><img src="../escudo.png" alt="" width="40" height="40"><div><p>Colegio Marina de Chile</p><h1>${esc(titulo)}</h1></div></header>
${cuerpo}
<footer>${pie}</footer>
</main>
</body>
</html>
`;

const dias = (l: ReturnType<typeof evaluacionesPorDia>) =>
  `<ul class="dias">${l
    .map(({ fecha, items }) => `<li><h2>${esc(longDate(fecha))}</h2><ul>${items.map((e) => `<li><strong>${esc((nombres as Record<string, string>)[e.asignatura] ?? nombreAsignatura(e.asignatura, []))}</strong><span>${esc(typeLabel(e.tipo))}</span></li>`).join('')}</ul></li>`)
    .join('')}</ul>`;

export const paginaIndice = (cursos: CursoPublico[], hoy: string) =>
  pagina('Calendario de evaluaciones', `<p>Elija el curso:</p><ul class="cursos">${cursos.map((c) => `<li><a href="${archivoCurso(c.id)}">${esc(c.nombre)}</a></li>`).join('')}</ul>`, `Actualizado: ${esc(longDate(hoy))}.`);

export function paginaCurso(curso: CursoPublico, evaluaciones: EvaluacionPublica[], hoy: string): string {
  const proximas = evaluacionesPorDia(evaluaciones.filter((e) => e.fecha >= hoy));
  const pasadas = evaluacionesPorDia(evaluaciones.filter((e) => e.fecha < hoy)).reverse();
  return pagina(
    `Evaluaciones de ${curso.nombre}`,
    `${proximas.length ? dias(proximas) : '<p>No hay evaluaciones agendadas de aquí en adelante.</p>'}${pasadas.length ? `<details><summary>Ver las anteriores</summary>${dias(pasadas)}</details>` : ''}<p><a href="./">Ver otro curso</a></p>`,
    `Actualizado: ${esc(longDate(hoy))}. Las fechas pueden cambiar: ante una duda, vale lo que informe el docente de la asignatura.`,
  );
}
