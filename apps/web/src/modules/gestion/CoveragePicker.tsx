/** Elige quién cubre cada bloque usando `coverage.candidates` (cálculo en el servidor). */
import { useEffect, useState } from 'react';
import { toMin } from '../../lib/cobertura';
import { formatDate } from '../../lib/dates';
import { useApp } from '../../ui/context';
import { Empty } from '../../ui/kit';

export interface Assignment {
  date: string;
  block_id: string;
  start: string;
  end: string;
  user_id: string;
}

interface Candidate {
  userId: string;
  name: string;
  role: string;
  coveragesToday: number;
}
interface BlockCandidates {
  blockId: string;
  start: string;
  end: string;
  courseId: string;
  subject: string;
  candidates: Candidate[];
}

export function CoveragePicker({ userId, dates, value, onChange, jornada, onReady }: { jornada: string; onReady: (n: number | null) => void; userId: string; dates: string[]; value: Assignment[]; onChange: (a: Assignment[]) => void }) {
  const { call } = useApp();
  const [separados, setSeparados] = useState<string[]>([]);
  const [data, setData] = useState<Record<string, BlockCandidates[]>>({});
  const [failed, setFailed] = useState<string[]>([]);
  const [retry, setRetry] = useState(0);
  const datesKey = dates.join(',');

  useEffect(() => {
    let cancelled = false;
    const pendientes = datesKey.split(',').filter((date) => date && !data[date]);
    onReady(null);
    setFailed([]);
    void Promise.all(pendientes.map(async (date) => {
      try {
        const r = await call<{ blocks: BlockCandidates[] }>('API_CORE', 'coverage.candidates', { date, userId, jornada });
        return { date, blocks: r.blocks };
      } catch {
        return { date, blocks: null };
      }
    })).then((results) => {
      if (cancelled) return;
      const next = { ...data };
      for (const r of results) if (r.blocks) next[r.date] = r.blocks;
      const errors = results.filter((r) => !r.blocks).map((r) => r.date);
      setData(next);
      setFailed(errors);
      if (!errors.length) onReady(Object.values(next).flat().length);
    });
    return () => { cancelled = true; };
    // La respuesta se conserva para reintentar solo los días que fallaron.
  }, [call, userId, jornada, datesKey, retry, onReady]);

  const entries = dates.map((date) => [date, data[date] ?? []] as const).filter(([, blocks]) => blocks.length);
  const loading = dates.some((date) => !data[date] && !failed.includes(date));
  if (!loading && !failed.length && !entries.length) return <Empty>No hay bloques de clase que cubrir en esas fechas.</Empty>;

  const pick = (date: string, blocks: BlockCandidates[], uid: string) => {
    const rest = value.filter((a) => !(a.date === date && blocks.some((b) => b.blockId === a.block_id)));
    onChange(uid ? [...rest, ...blocks.map((b) => ({ date, block_id: b.blockId, start: b.start, end: b.end, user_id: uid }))] : rest);
  };

  const filas = (date: string, blocks: BlockCandidates[]) => {
    const grupos: BlockCandidates[][] = [];
    for (const block of blocks) {
      const grupo = grupos[grupos.length - 1];
      const prev = grupo?.[grupo.length - 1];
      const gap = prev ? toMin(block.start) - toMin(prev.end) : Infinity;
      if (grupo && prev && block.courseId && block.courseId === prev.courseId && block.subject === prev.subject && gap >= 0 && gap <= 15) grupo.push(block);
      else grupos.push([block]);
    }
    return grupos.flatMap((grupo) => {
      const key = date + '|' + grupo[0]!.blockId;
      const split = separados.includes(key);
      return (split ? grupo.map((b) => [b]) : [grupo]).map((tramo) => {
        const b = tramo[0]!;
        const candidates = b.candidates.filter((c) => tramo.every((x) => x.candidates.some((y) => c.userId === y.userId)));
        const current = value.find((a) => a.date === date && a.block_id === b.blockId)?.user_id ?? '';
        return (
          <div key={b.blockId} className="coverage-row">
            <span>{b.start}–{tramo[tramo.length - 1]!.end} · {b.subject}
              {tramo.length > 1 ? <button type="button" className="lnk" onClick={() => setSeparados((prev) => [...prev, key])}>Separar {tramo.length} bloques</button> : null}
            </span>
            <select value={current} onChange={(e) => pick(date, tramo, e.target.value)} aria-label={`Cobertura ${b.start} · ${b.subject}`}>
              <option value="">{candidates.length ? 'Sin asignar' : 'Sin candidatos disponibles'}</option>
              {candidates.map((c) => (
                <option key={c.userId} value={c.userId}>{c.name} ({c.role}{c.coveragesToday ? `, ${c.coveragesToday} hoy` : ''})</option>
              ))}
            </select>
          </div>
        );
      });
    });
  };

  return (
    <div className="coverage">
      {loading ? <p role="status">Calculando disponibilidad…</p> : null}
      {failed.length ? <div role="alert">No se pudo consultar {failed.map((d) => formatDate(d)).join(', ')}. <button type="button" onClick={() => setRetry((n) => n + 1)}>Reintentar</button></div> : null}
      {entries.map(([date, blocks]) => (
        <div key={date}>
          <h4>{formatDate(date, true)}</h4>
          {filas(date, blocks)}
        </div>
      ))}
    </div>
  );
}
