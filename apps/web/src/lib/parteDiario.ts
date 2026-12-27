/**
 * Parte diario de Hoy (ventana «Generar 08:00»), como en la plataforma anterior: una tabla con las ausencias
 * agrupadas por motivo y qué pasa con cada bloque (quién cubre o «POR DEFINIR»), las actividades del día y los
 * talleres. Sin interfaz, para poder probarla y para armar el texto, el HTML del correo y la imagen.
 */
import { absenceOn, type Cover, coveragesOf, coverLabel, type CoverageData, modeOf, toMin, tramosOf } from './cobertura';
import { timeRange } from './choques';
import { itemText, parseDetail, sectionRank, startMinutes } from './detalle';
import { activeOn, birthdaysBetween, courseNames, jornadaLabel, matrixOn, personName } from './gestionDiaria';
import { noClassesEvent, routineShortTitle } from './semana';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const norm = (v: unknown) =>
  s(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export interface ParteLine {
  text: string;
  /** Bloque sin reemplazo: se agrega «POR DEFINIR» en rojo. */
  pending?: boolean;
  /** Taller o reforzamiento cancelado por un evento del día: se agrega «CANCELADO» en rojo. */
  cancelled?: boolean;
}
export interface ParteRow {
  /** Columna «Ausente» (o la hora en actividades y talleres). */
  who: string;
  lines: ParteLine[];
  /** Texto en gris (sin clases que cubrir, actividades con detalle). */
  muted?: boolean;
}
export interface ParteGroup {
  title: string;
  rows: ParteRow[];
}

/** Grupos de ausencias por motivo, en el orden del parte de la plataforma anterior. */
const KIND_GROUPS: { title: string; kinds: string[] }[] = [
  { title: 'Licencias médicas', kinds: ['licencia'] },
  { title: 'Administrativos', kinds: ['administrativo', 'admin_medio'] },
  { title: 'Capacitaciones', kinds: ['capacitacion'] },
  { title: 'Salidas pedagógicas', kinds: ['salida_campeonato'] },
];
const OTHER_GROUP = 'Otros permisos';

/** «4° Medio A» → «4ºMA», «6° Básico B» → «6ºB», «Kínder A» → «KA». */
export function courseShort(name: string): string {
  const m = /^(\d)\s*[°º]\s*(medio|b[aá]sico)\s*([a-d])?$/i.exec(name.trim());
  if (m) return `${m[1]}º${/medio/i.test(m[2]!) ? 'M' : ''}${(m[3] ?? '').toUpperCase()}`;
  const p = /^(pre\s*k[ií]nder|k[ií]nder)\s*([a-d])?$/i.exec(name.trim());
  if (p) return `${/^pre/i.test(p[1]!) ? 'PK' : 'K'}${(p[2] ?? '').toUpperCase()}`;
  return name;
}

export interface ParteInput extends CoverageData {
  events: Rec[];
}

const coverKey = (c: Cover): string => (c.user_id ? `u:${c.user_id}` : c.name ? `n:${c.name}` : `s:${c.special ?? ''}`);

const RE_CANCEL_WORD = /\b(sin|suspend\w*|cancel\w*|no\s+hay|no\s+se\s+realiz\w*)\b/;
const RE_CANCEL_TALLER = /\b(sin|suspend\w*|cancel\w*|no\s+hay|no\s+se\s+realiz\w*)\s+(los\s+|las\s+|todos\s+los\s+)?(talleres?|acle)\b|\b(talleres?|acle)\s+(suspendid\w*|cancelad\w*)\b/;
const RE_CANCEL_REF = /\b(sin|suspend\w*|cancel\w*|no\s+hay|no\s+se\s+realiz\w*)\s+(los\s+|todos\s+los\s+)?reforzamientos?\b|\breforzamientos?\s+(suspendid\w*|cancelad\w*)\b/;

/** Motivo por el cual un taller o reforzamiento se marca `CANCELADO` en el parte diario (vacío si sigue vigente). */
export function cancelledRoutineReason(m: Rec, events: Rec[], date: string): string {
  const dayEvents = events.filter((e) => e.date === date && !e.deleted_at);
  const off = noClassesEvent(dayEvents, date);
  if (off) return s(off.title);
  const cat = s(m.category);
  const short = norm(routineShortTitle(m)).trim();
  const mStart = toMin(m.start);
  const mEnd = toMin(m.end);
  const mSpace = s(m.space_id);
  for (const ev of dayEvents) {
    const title = s(ev.title);
    const details = Array.isArray(ev.detail_lines) ? ev.detail_lines.map(s).join(' ') : s(ev.detail_lines);
    const text = norm(`${title} ${details}`);
    if (cat === 'TALLER_ACLE' && RE_CANCEL_TALLER.test(text)) return title;
    if (cat === 'REFORZAMIENTO' && RE_CANCEL_REF.test(text)) return title;
    if (short.length >= 4 && text.includes(short) && RE_CANCEL_WORD.test(text)) return title;
    if (mSpace && s(ev.space_id) === mSpace && s(ev.fixed_override_id) !== m.id && !Number.isNaN(mStart) && !Number.isNaN(mEnd)) {
      const [ea, eb] = timeRange(ev.time);
      if (ea < mEnd && mStart < eb && !(short.length >= 4 && norm(title).includes(short) && !RE_CANCEL_WORD.test(text))) return title;
    }
  }
  return '';
}

function absenceRow(data: ParteInput, a: Rec, date: string, users: Map<string, Rec>, courses: Map<string, Rec>): ParteRow {
  const who = personName(users.get(s(a.user_id))) || s(a.name) || 'Funcionario';
  const nameOf = (id: string) => personName(users.get(id));
  const absNote = s(a.note).trim();
  const mode = modeOf(a);
  if (mode === 'full_period') {
    const rep = nameOf(s(a.replacement_user_id)) || s(a.replacement_name) || 'por definir';
    return { who, lines: [{ text: `Reemplazo: ${rep}${absNote ? ` — ${absNote}` : ''}` }] };
  }
  if (mode === 'sin_reemplazo') return { who, lines: [{ text: absNote ? `Sin reemplazo — ${absNote}` : 'Sin reemplazo' }], muted: true };
  const tramos = tramosOf(data, a, date);
  if (!tramos.length) return { who, lines: [{ text: absNote ? `Sin clases que cubrir — ${absNote}` : 'Sin clases que cubrir' }], muted: true };
  // «No requiere» no aparece en el parte (así lo indica el botón en Hoy).
  const shown = tramos.filter((t) => t.cover?.special !== 'no_requiere');
  if (!shown.length) return { who, lines: [{ text: absNote ? `No requiere reemplazo — ${absNote}` : 'No requiere reemplazo' }], muted: true };

  const covsToday = coveragesOf(a).filter((c) => c.date === date);
  const usedNotes = new Set<string>();
  const lines: ParteLine[] = [];
  const grouped = new Map<string, { label: string; heads: string[]; notes: string[]; lineIndex: number }>();

  for (const t of shown) {
    const course = courses.get(s(t.block.course_id));
    const unit = course ? courseShort(s(course.name)) : s(t.block.subject) || 'sin curso';
    const head = `${t.start}–${t.end} (${unit})`;
    const blockIds = new Set(t.blocks.map((b) => b.id));
    const tNotes = [...new Set([t.note.trim(), ...covsToday.filter((c) => blockIds.has(c.block_id)).map((c) => s(c.note).trim())].filter(Boolean))];
    for (const n of tNotes) usedNotes.add(n);

    if (!t.cover) {
      lines.push({ text: tNotes.length ? `${head} — ${tNotes.join('; ')}` : head, pending: true });
      continue;
    }
    const key = coverKey(t.cover);
    const label = coverLabel(t.cover, nameOf);
    const existing = grouped.get(key);
    if (!existing) {
      const idx = lines.length;
      lines.push({ text: '' });
      grouped.set(key, { label, heads: [head], notes: [...tNotes], lineIndex: idx });
    } else {
      existing.heads.push(head);
      for (const n of tNotes) if (!existing.notes.includes(n)) existing.notes.push(n);
    }
  }

  for (const g of grouped.values()) {
    const noteSuffix = g.notes.length ? ` — ${g.notes.join('; ')}` : '';
    lines[g.lineIndex] = {
      text: g.heads.length === 1 ? `${g.heads[0]!} ${g.label}${noteSuffix}` : `${g.label}: ${g.heads.join(', ')}${noteSuffix}`,
    };
  }

  if (absNote && !usedNotes.has(absNote)) lines.push({ text: `Nota: ${absNote}` });
  return { who, lines };
}

export function parteDiario(data: ParteInput, date: string): ParteGroup[] {
  const users = new Map(data.users.map((u) => [u.id, u]));
  const courses = new Map(data.courses.map((c) => [c.id, c]));
  const groups: ParteGroup[] = [];

  const today = data.absences.filter((a) => absenceOn(a, date)).sort((x, y) => s(x.date_from).localeCompare(s(y.date_from)));
  const used = new Set<string>();
  for (const g of KIND_GROUPS) {
    const list = today.filter((a) => g.kinds.includes(s(a.kind)));
    list.forEach((a) => used.add(a.id));
    if (list.length) groups.push({ title: g.title, rows: list.map((a) => absenceRow(data, a, date, users, courses)) });
  }
  const others = today.filter((a) => !used.has(a.id));
  if (others.length) groups.push({ title: OTHER_GROUP, rows: others.map((a) => absenceRow(data, a, date, users, courses)) });

  const sus = activeOn(data.suspensions, date);
  if (sus.length) groups.push({ title: 'Cursos sin clases', rows: sus.map((x) => ({ who: jornadaLabel(x.jornada), lines: [{ text: [courseNames(x.courses, courses), s(x.reason)].filter(Boolean).join(' · ') }] })) });

  // Todo el día primero; luego estudiantes por hora y al final funcionarios por hora.
  const evs = data.events.filter((e) => e.date === date && !e.deleted_at);
  const allDay = evs.filter((e) => !s(e.time)).sort((x, y) => sectionRank(x.section) - sectionRank(y.section));
  const timed = (list: Rec[]) => list.filter((e) => s(e.time)).sort((x, y) => startMinutes(x) - startMinutes(y));
  const ordered = [...allDay, ...timed(evs.filter((e) => s(e.section) === 'ESTUDIANTES' || !s(e.section))), ...timed(evs.filter((e) => s(e.section) && s(e.section) !== 'ESTUDIANTES'))];
  if (ordered.length) {
    groups.push({
      title: 'Actividades del día',
      rows: ordered.map((e) => {
        const items = parseDetail(e.detail_lines).map((i) => ('sub' in i ? i.sub : [i.hora, itemText(i)].filter(Boolean).join(' ')));
        return { who: s(e.time).replace('-', '–') || 'Todo el día', lines: [{ text: s(e.title) }, ...items.map((text) => ({ text }))], muted: items.length > 0 };
      }),
    });
  }

  const tal = matrixOn(data.matrix, date, ['TALLER_ACLE', 'REFORZAMIENTO']);
  if (tal.length) {
    const title = tal.some((m) => s(m.category) === 'REFORZAMIENTO') ? 'Talleres y reforzamientos' : 'Talleres';
    groups.push({
      title,
      rows: tal.map((m) => {
        const reason = cancelledRoutineReason(m, evs, date);
        if (reason) return { who: `${s(m.start)}–${s(m.end)}`, lines: [{ text: `${s(m.title)} (${reason})`, cancelled: true }], muted: true };
        return { who: `${s(m.start)}–${s(m.end)}`, lines: [{ text: s(m.title) }] };
      }),
    });
  }

  const cum = birthdaysBetween(data.users, date, date);
  if (cum.length) groups.push({ title: 'Cumpleaños', rows: [{ who: 'Todo el día', lines: [{ text: cum.map((b) => personName(b.user)).join(', ') }] }] });
  return groups;
}

const PENDING = 'POR DEFINIR';
const CANCELLED = 'CANCELADO';
const lineText = (l: ParteLine) => `${l.text}${l.pending ? ` ${PENDING}` : ''}${l.cancelled ? ` ${CANCELLED}` : ''}`;

/** Texto para WhatsApp: título, fecha y una línea por fila. */
export function parteText(title: string, subtitle: string, groups: ParteGroup[]): string {
  const out = [`*${title}*`, subtitle, ''];
  for (const g of groups) {
    out.push(`*${g.title.toUpperCase()}*`);
    for (const r of g.rows) {
      const [first, ...rest] = r.lines;
      out.push(`- ${r.who}: ${first ? lineText(first) : ''}`, ...rest.map((l) => `   ${lineText(l)}`));
    }
    out.push('');
  }
  if (!groups.length) out.push('Sin novedades registradas.');
  return out.join('\n').trim();
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Tabla HTML con estilos en línea, para pegar en Gmail con el formato. */
export function parteHtml(title: string, subtitle: string, groups: ParteGroup[]): string {
  const td = 'border:1px solid #94a3b8;padding:6px 10px;vertical-align:top;font:13px Arial,sans-serif;color:#0f172a';
  const rows = groups.flatMap((g) =>
    g.rows.map((r, i) => {
      const lines = r.lines
        .map((l) => `${esc(l.text)}${l.pending ? ` <b style="color:#b91c1c">${PENDING}</b>` : ''}${l.cancelled ? ` <b style="color:#b91c1c">${CANCELLED}</b>` : ''}`)
        .join('<br>');
      const head = i === 0 ? `<td rowspan="${g.rows.length}" style="${td};font-weight:bold">${esc(g.title.toUpperCase())}</td>` : '';
      return `<tr>${head}<td style="${td}">${esc(r.who)}</td><td style="${td}${r.muted ? ';color:#64748b' : ''}">${lines}</td></tr>`;
    }),
  );
  return [
    `<p style="font:bold 15px Arial,sans-serif;margin:0">${esc(title)}</p>`,
    `<p style="font:14px Arial,sans-serif;margin:2px 0 10px">${esc(subtitle)}</p>`,
    `<table style="border-collapse:collapse"><tr><th style="${td}"></th><th style="${td};text-align:left">Ausente</th><th style="${td};text-align:left">Reemplazo</th></tr>${rows.join('')}</table>`,
  ].join('');
}
