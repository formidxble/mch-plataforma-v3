/**
 * Solicitudes de permiso por resolver: el funcionario las envía desde el perfil Docente (`PermisoDocente`, con
 * material por bloque) y gestión las resuelve con `leave.resolve` (crea la ausencia y las coberturas de forma
 * atómica) desde «Permisos administrativos».
 */
import { AlertTriangle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { adminDaysByUser, dayMonth2, fmtDays } from '../../lib/ausencias';
import { isClosedYear } from '../../lib/anios';
import { shortList } from '../../lib/choques';
import { absenceKind, type CoverageData, replacementConflicts } from '../../lib/cobertura';
import { formatDate, todayIso } from '../../lib/dates';
import { shortName } from '../../lib/semana';
import { type Rec } from '../../lib/sync';
import { useBooks } from '../../ui/books';
import { personName, str, useApp, useOnce, useTables } from '../../ui/context';
import { ExternalLink, Modal, Select, TextArea } from '../../ui/kit';
import { ABSENCE_REASONS } from './Ausencia';
import { kindLabel, workdays } from './common';
import { CoveragePicker, type Assignment } from './CoveragePicker';
import { AttachmentChips, attachmentsOf } from './leaveAttachments';

const REQUEST_KINDS = ABSENCE_REASONS.filter((k) => k.value !== 'licencia');

const range = (r: Rec) => `${dayMonth2(str(r.date_from))}${r.date_to && r.date_to !== r.date_from ? ` al ${dayMonth2(str(r.date_to))}` : ''}`;

/** Solicitudes pendientes de otros funcionarios (gestión). */
export function PendingRequests({ nameOf }: { nameOf: (id: string) => string }) {
  const { user, info } = useApp();
  // Incluye lo que quedó pendiente en el libro del año recién cerrado.
  const g = useBooks(['leave_requests'], [todayIso(), `${info.activeYear}-06-15`]);
  const [resolving, setResolving] = useState<Rec | null>(null);
  const pending = (g.data.leave_requests ?? []).filter((r) => r.status === 'pendiente' && r.user_id !== user.id).sort((a, b) => str(a.date_from).localeCompare(str(b.date_from)));
  if (!pending.length) return null;
  return (
    <div className="card g-card">
      <div className="g-ch"><h3>
        Solicitudes por resolver <span className="cnt">{pending.length}</span>
      </h3></div>
      {pending.map((r) => (
        <div key={r.id} className="lic-row">
          <span className="dot amber" aria-hidden="true" />
          <span className="lr-n">{nameOf(str(r.user_id))}</span>
          <span>{REQUEST_KINDS.find((k) => k.value === r.kind)?.label ?? kindLabel(r.kind)}</span>
          <span>{range(r)}</span>
          <span className="muted sm clip">{str(r.reason)}</span>
          <span>
            <button className="btn dark sm" onClick={() => setResolving(r)}>
              Resolver
            </button>
          </span>
        </div>
      ))}
      {resolving ? <Resolve request={resolving} onClose={() => setResolving(null)} /> : null}
    </div>
  );
}

const RESOLVE_TABLES = ['absences', 'schedule_blocks', 'class_suspensions', 'weekly_matrix', 'space_bookings'];

export function Resolve({ request, onClose }: { request: Rec; onClose: () => void }) {
  const { sync, info, run, call } = useApp();
  const core = useTables(['users', 'courses']);
  const reqFrom = str(request.date_from);
  const reqTo = str(request.date_to) || reqFrom;
  const reqYear = /^\d{4}/.test(reqFrom) ? Number(reqFrom.slice(0, 4)) : info.activeYear;
  const g = useBooks(RESOLVE_TABLES, [reqFrom, `${reqYear}-06-15`].filter(Boolean));
  const users = core.data.users ?? [];
  const usersMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const person = usersMap.get(str(request.user_id));
  const [busy, once] = useOnce();
  const [decision, setDecision] = useState<'aprobada' | 'rechazada'>('aprobada');
  const [resolution, setResolution] = useState('');
  const [mode, setMode] = useState('blocks');
  const [replacement, setReplacement] = useState('');
  const [totalBlocks, setTotalBlocks] = useState<number | null>(null);
  const [assign, setAssign] = useState<Assignment[]>([]);
  const dates = workdays(reqFrom, reqTo);
  const materials = Array.isArray(request.block_materials) ? (request.block_materials as Record<string, unknown>[]) : [];

  /** Al cubrir por bloques, cada material se ve junto a su clase; en los demás casos, en una lista. */
  const porBloques = decision === 'aprobada' && mode === 'blocks';
  const claseDe = (m: Record<string, unknown>) => {
    const b = (g.data.schedule_blocks ?? []).find((x) => x.id === m.block_id);
    if (!b) return '';
    const curso = str((core.data.courses ?? []).find((c) => c.id === b.course_id)?.name);
    return [`${str(b.start)}–${str(b.end)}`, curso, str(b.subject)].filter(Boolean).join(' · ');
  };
  const contenido = (m: Record<string, unknown>) => {
    const lnk = m.link ?? m.url;
    return (
      <>
        {str(m.instructions) || str(m.text) || 'Sin indicaciones'}
        {lnk ? (
          <>
            {' · '}
            <ExternalLink href={lnk}>Enlace</ExternalLink>
          </>
        ) : null}
        <AttachmentChips items={attachmentsOf(m)} year={reqYear} />
      </>
    );
  };

  const absences = g.data.absences ?? [];
  const userNameOf = (a: Rec) => shortName(usersMap.get(str(a.user_id))) || str(a.name) || 'Funcionario';
  const adminRow = useMemo(() => {
    const res = adminDaysByUser(absences, reqYear, userNameOf);
    return res.rows.find((r) => r.userId === str(request.user_id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [absences, reqYear, request.user_id, usersMap]);
  const samePersonOverlaps = useMemo(
    () => absences.filter((a) => !a.deleted_at && sEq(a.user_id, request.user_id) && str(a.date_from) <= reqTo && (str(a.date_to) || str(a.date_from)) >= reqFrom),
    [absences, request.user_id, reqFrom, reqTo],
  );
  const otherOverlaps = useMemo(
    () => absences.filter((a) => !a.deleted_at && !sEq(a.user_id, request.user_id) && str(a.date_from) <= reqTo && (str(a.date_to) || str(a.date_from)) >= reqFrom),
    [absences, request.user_id, reqFrom, reqTo],
  );
  const repConflicts = useMemo(() => {
    if (decision !== 'aprobada' || mode !== 'full_period' || !replacement) return [];
    const data: CoverageData = {
      users,
      blocks: g.data.schedule_blocks ?? [],
      courses: core.data.courses ?? [],
      absences,
      suspensions: g.data.class_suspensions ?? [],
      matrix: g.data.weekly_matrix ?? [],
      bookings: g.data.space_bookings ?? [],
    };
    return replacementConflicts(data, { ...request, date_from: reqFrom, date_to: reqTo }, replacement);
  }, [decision, mode, replacement, users, g.data, core.data.courses, absences, request, reqFrom, reqTo]);

  /** `leave.resolve` trabaja en el libro activo: una solicitud de un libro cerrado se copia primero (mismo id). */
  const [copied, setCopied] = useState<Rec | null>(null);
  const inActive = async (): Promise<Rec | null> => {
    if (copied) return copied;
    if (!isClosedYear(sync.originOf('leave_requests', request.id), info.activeYear)) return request;
    const res = await run(() => sync.mutate([{ table: 'leave_requests', op: 'upsert', id: request.id, expectedRev: request.rev, data: request }]));
    const copy = (res?.[0]?.record as Rec | undefined) ?? null;
    setCopied(copy);
    return copy;
  };

  const submit = async () => {
    if (decision === 'aprobada' && mode === 'blocks') {
      if (totalBlocks === null) return;
      const pending = totalBlocks - assign.length;
      if (pending > 0 && !window.confirm(`${pending === 1 ? 'Queda 1 bloque' : `Quedan ${pending} bloques`} sin reemplazo. ¿Aprobar de todas formas?`)) return;
    }
    const target = await inActive();
    if (!target) return;
    const res = await run(
      () =>
        call<{ results: { table: string; record?: Rec }[] }>('API_CORE', 'leave.resolve', {
          id: request.id,
          expectedRev: target.rev,
          decision,
          resolution,
          ...(decision === 'aprobada' ? { replacementMode: mode, replacementUserId: replacement, blockCoverages: mode === 'blocks' ? assign : [] } : {}),
        }),
      decision === 'aprobada' ? 'Solicitud aprobada.' : 'Solicitud rechazada.',
    );
    if (!res) {
      void sync.sync(['leave_requests']).catch(() => {});
      return;
    }
    for (const r of res.results) if (r.record) sync.absorb(r.table, [r.record]);
    onClose();
  };

  return (
    <Modal title={`Resolver solicitud de ${personName(person)}`} onClose={onClose} wide>
      <div className="form">
        <p>
          {formatDate(request.date_from, true)}
          {request.date_to && request.date_to !== request.date_from ? ` al ${formatDate(request.date_to, true)}` : ''} · {REQUEST_KINDS.find((k) => k.value === request.kind)?.label ?? kindLabel(request.kind)}
        </p>
        {request.reason ? <p className="muted">{str(request.reason)}</p> : null}
        {g.ready ? (
          <div className="alert info">
            <span>
              Días administrativos usados en {reqYear}: <b>{fmtDays(adminRow?.total ?? 0)}</b>
              {adminRow?.dates.length ? ` (${adminRow.dates.map((d) => `${dayMonth2(d.date)}${d.half ? ' ½' : ''}`).join(', ')})` : ''}
            </span>
          </div>
        ) : null}
        {samePersonOverlaps.length ? (
          <div className="alert warn" role="status">
            <AlertTriangle size={16} aria-hidden="true" />{' '}
            <span>
              <b>Ya tiene una ausencia en estas fechas:</b>{' '}
              {samePersonOverlaps.map((a) => `${absenceKind(a.kind)} (${range(a)})`).join(' · ')}.
            </span>
          </div>
        ) : null}
        {otherOverlaps.length ? (
          <div className="alert info" role="status">
            <span>
              <b>También ausentes en esas fechas ({otherOverlaps.length}):</b>{' '}
              {otherOverlaps
                .slice(0, 6)
                .map((a) => `${userNameOf(a)} · ${absenceKind(a.kind)} (${range(a)})`)
                .join(' · ')}
              {otherOverlaps.length > 6 ? ` · y ${otherOverlaps.length - 6} más` : ''}
            </span>
          </div>
        ) : null}
        {materials.length && !porBloques ? (
          <details open={materials.some((m) => attachmentsOf(m).length > 0)}>
            <summary>Material entregado ({materials.length} bloques)</summary>
            <ul>
              {[...materials].sort((a, b) => `${str(a.date)}${claseDe(a)}`.localeCompare(`${str(b.date)}${claseDe(b)}`)).map((m, i) => (
                <li key={i}>
                  {[formatDate(m.date), claseDe(m)].filter(Boolean).join(' · ')} — {contenido(m)}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <Select label="Decisión" value={decision} onChange={(v) => setDecision(v as typeof decision)} options={[{ value: 'aprobada', label: 'Aprobar' }, { value: 'rechazada', label: 'Rechazar' }]} />
        <TextArea label="Comentario (visible para quien solicita)" value={resolution} onChange={setResolution} rows={2} />
        {decision === 'aprobada' ? (
          <>
            <Select
              label="Reemplazo"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'blocks', label: 'Se cubre por bloques' },
                { value: 'full_period', label: 'Una persona todo el período' },
                { value: 'none', label: 'No requiere reemplazo' },
              ]}
            />
            {mode === 'full_period' ? (
              <>
                <Select
                  label="Reemplazante"
                  value={replacement}
                  onChange={setReplacement}
                  placeholder="Elegir…"
                  options={users.filter((u) => u.status === 'active' && u.id !== request.user_id).map((u) => ({ value: u.id, label: personName(u) }))}
                />
                {repConflicts.length ? (
                  <div className="alert warn" role="status">
                    <AlertTriangle size={16} aria-hidden="true" />{' '}
                    <span>
                      <b>Conflictos horarios del reemplazante:</b> {shortList(repConflicts).join(' · ')}
                    </span>
                  </div>
                ) : null}
              </>
            ) : null}
            {mode === 'blocks' ? <CoveragePicker materials={materials} renderMaterial={contenido} key={request.id} jornada={str(request.jornada)} onReady={setTotalBlocks} userId={str(request.user_id)} dates={dates} value={assign} onChange={setAssign} /> : null}
          </>
        ) : null}
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={() => void once(submit)} disabled={busy || (decision === 'aprobada' && mode === 'blocks' && totalBlocks === null) || (decision === 'aprobada' && mode === 'full_period' && !replacement)}>
            Confirmar
          </button>
        </div>
      </div>
    </Modal>
  );
}

const sEq = (a: unknown, b: unknown) => str(a) !== '' && str(a) === str(b);
