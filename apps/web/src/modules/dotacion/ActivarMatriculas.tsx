/**
 * Matrículas ya formalizadas para el año nuevo (Cierre y paso de curso). Va antes del paso de curso: lleva a cada
 * matriculado a su curso y `admin.promoteStudents` lo omite. Quien sigue en el mismo nivel sin prueba de haberlo cursado el
 * año anterior se muestra para que una persona confirme que repite; sin eso no se anota en su historial.
 */
import { useState } from 'react';
import type { EnrollmentActivateYearResult } from '../../../../../backends/shared/enrollment';
import { nombreLista } from '../../lib/libroRegistro';
import type { Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';

export function ActivarMatriculas({ toYear, students, names, onDone }: { toYear: number; students: Rec[]; names: Map<string, string>; onDone: () => Promise<unknown> }) {
  const { call, run } = useApp();
  const [vista, setVista] = useState<EnrollmentActivateYearResult | null>(null);
  const [repiten, setRepiten] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const pedir = async (extra: { dryRun?: true; repiten?: string[] }, aviso?: string) => {
    setBusy(true);
    await run(async () => {
      const r = await call<EnrollmentActivateYearResult>('API_CORE', 'enrollment.activateYear', { anio: toYear, ...extra });
      if (!extra.dryRun) await onDone().catch(() => {});
      // Después de aplicar se vuelve a revisar: lo que quede por confirmar sigue a la vista.
      setVista(extra.dryRun ? r : await call<EnrollmentActivateYearResult>('API_CORE', 'enrollment.activateYear', { anio: toYear, dryRun: true }));
      setRepiten([]);
      return true;
    }, aviso);
    setBusy(false);
  };
  const ficha = (id: string) => students.find((s) => s.id === id);
  const listo = !!vista && !vista.activated && !vista.retirados.length && !repiten.length;
  return (
    <section aria-label={`Matrículas ${toYear}`}>
      <p className="m-p">
        <strong>Primero, las matrículas {toYear}.</strong> Quienes Inspectoría ya matriculó pasan al curso de su matrícula; el resto sigue con el paso de curso de abajo. Cargue la nómina {toYear} solo después de terminar ambos pasos.
      </p>
      {vista ? (
        <p className="m-muted" role="status" data-testid="activar-resumen">
          {vista.activated} por activar · {vista.alreadyActive} al día · {vista.skipped} sin formalizar o sin curso{vista.retirados.length ? ` · ${vista.retirados.length} ${vista.retirados.length === 1 ? 'retirado' : 'retirados'} antes de comenzar` : ''}
        </p>
      ) : null}
      {vista?.porConfirmar.length ? (
        <fieldset>
          <legend>¿Repiten? Están matriculados en el mismo nivel y no consta qué curso hicieron en {toYear - 1}. Marque solo a quienes repiten; los demás quedan sin anotación en su historial.</legend>
          {vista.porConfirmar.map((id) => {
            const s = ficha(id);
            return (
              <label className="check" key={id}>
                <input type="checkbox" checked={repiten.includes(id)} disabled={busy} onChange={(e) => setRepiten((l) => (e.target.checked ? [...l, id] : l.filter((x) => x !== id)))} /> {s ? `${nombreLista(s)} (${names.get(str(s.course_id)) ?? 'sin curso'})` : id}
              </label>
            );
          })}
        </fieldset>
      ) : null}
      {vista?.retirados.length ? (
        <div className="alert info" role="status">
          Retiraron su matrícula {toYear} antes de comenzar el año y saldrán de la nómina: {vista.retirados.map((id) => nombreLista(ficha(id) ?? { id, rev: 0 })).join('; ')}.
        </div>
      ) : null}
      {vista?.nuevosConCurso.length ? (
        <div className="alert warn" role="status">
          Quedarán como matrícula nueva de {toYear}, aunque ya tenían curso: {vista.nuevosConCurso.map((id) => `${nombreLista(ficha(id) ?? { id, rev: 0 })} (${names.get(str(ficha(id)?.course_id)) ?? 'sin curso'})`).join('; ')}. Su fecha de ingreso es de {toYear} y no consta que cursaran {toYear - 1}. Si alguno continúa en el colegio, Inspectoría debe corregir esa fecha en Matrícula <strong>antes de activar</strong>: de lo contrario dejará de figurar en su curso de {toYear - 1}.
        </div>
      ) : null}
      {vista?.distintos.length ? (
        <div className="alert warn" role="status">
          Su curso o estado se cambió en el paso de curso y no coincide con su matrícula: {vista.distintos.map((id) => nombreLista(ficha(id) ?? { id, rev: 0 })).join('; ')}. No se modifican aquí: Inspectoría debe asignarles el curso correcto o registrar el retiro en Matrícula.
        </div>
      ) : null}
      <div className="row">
        <button className="m-btn m-btn--sm" disabled={busy} onClick={() => void pedir({ dryRun: true })}>
          Revisar matrículas {toYear}
        </button>
        {vista && !listo ? (
          <button className="m-btn m-btn--primary m-btn--sm" disabled={busy} onClick={() => void pedir({ repiten }, `Matrículas ${toYear} activadas.`)}>
            Activar matrículas {toYear}
          </button>
        ) : null}
      </div>
    </section>
  );
}
