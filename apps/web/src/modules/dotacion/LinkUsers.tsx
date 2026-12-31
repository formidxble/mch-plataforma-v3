import { useMemo } from 'react';
import { proposeUserLinks } from '../../lib/mantenimiento';
import { str } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { useStaffing } from './useStaffing';

/** Vincula los docentes de la dotación con su cuenta de la plataforma cuando el nombre calza sin dudas. */
export function LinkUsers({ onClose }: { onClose: () => void }) {
  const s = useStaffing();
  const links = useMemo(() => proposeUserLinks(s.teachers, s.users), [s.teachers, s.users]);
  const sinCuenta = s.teachers.filter((t) => !str(t.user_id) && t.vacante !== true).length;
  const apply = async () => {
    const ops = links.map(({ teacherId, userId }) => {
      const t = s.teacherById.get(teacherId)!;
      const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = t;
      return { table: 'staffing_teachers', op: 'upsert' as const, id: teacherId, expectedRev: t.rev, data: { ...rest, user_id: userId } };
    });
    s.commit(ops, `${links.length} docentes vinculados.`);
    onClose();
  };
  return (
    <Modal title="Vincular docentes con su cuenta" onClose={onClose} wide>
      <p>
        {sinCuenta} docentes de la dotación {s.anio} no tienen cuenta vinculada. Se propone la cuenta cuando su primer nombre y su primer apellido aparecen en el nombre del docente y no calzan con otra persona.
      </p>
      {links.length ? (
        <div className="m-table-wrap">
          <table className="m-table m-table--dense">
            <thead>
              <tr>
                <th>Docente (dotación)</th>
                <th>Cuenta de la plataforma</th>
              </tr>
            </thead>
            <tbody>
              {links.map((l) => {
                const u = s.usersById.get(l.userId);
                return (
                  <tr key={l.teacherId}>
                    <td>{str(s.teacherById.get(l.teacherId)?.nombre)}</td>
                    <td>{`${str(u?.nombres)} ${str(u?.apellidos)}`.trim()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-empty">No hay vínculos seguros para proponer. Puede elegir la cuenta en la ficha de cada docente.</p>
      )}
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button onClick={() => void apply()} disabled={!links.length}>
          Vincular {links.length || ''}
        </button>
      </div>
    </Modal>
  );
}
