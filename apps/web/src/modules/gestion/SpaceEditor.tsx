/** Ficha de un espacio: el mismo editor en Espacios, en Datos y nóminas y en Revisión de datos. */
import { useState } from 'react';
import { buildingsOf, ownFields } from '../../lib/horarios';
import { shortName } from '../../lib/semana';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Check as CheckBox, Modal, Select, TextInput } from '../../ui/kit';

export function SpaceEditor({ record, building, users, onClose }: { record: Rec | null; building: string; users: Rec[]; onClose: () => void }) {
  const { commit } = useApp();
  const [f, setF] = useState({
    name: str(record?.name),
    edificio: str(record?.edificio) || building,
    ubicacion: str(record?.ubicacion),
    orden: str(record?.orden),
    tipo: str(record?.tipo),
    capacidad: str(record?.capacidad),
    encargado_id: str(record?.encargado_id),
    reservable: record ? record.reservable === true || record.reservable === 'true' : true,
  });
  const [tried, setTried] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setTried(true);
    if (!f.name.trim()) return;
    const data = { ...(record ? ownFields(record) : {}), ...f, name: f.name.trim(), orden: f.orden === '' ? '' : Number(f.orden), capacidad: f.capacidad === '' ? '' : Number(f.capacidad) };
    commit([{ table: 'spaces', op: 'upsert', id: record?.id ?? newId('spc_'), expectedRev: record?.rev ?? 0, data }], 'Espacio guardado.');
    onClose();
  };
  return (
    <Modal title={record ? `Editar ${str(record.name)}` : 'Nuevo espacio'} onClose={onClose}>
      <div className="form">
        <TextInput label="Nombre del espacio" value={f.name} onChange={set('name')} error={tried && !f.name.trim() ? 'Obligatorio' : undefined} />
        <Select label="Edificio / sector" value={f.edificio} onChange={set('edificio')} options={buildingsOf([]).map(([value, label]) => ({ value, label }))} />
        <div className="row">
          <TextInput label="Ubicación" value={f.ubicacion} onChange={set('ubicacion')} placeholder="Ej.: 2° piso, pasillo norte" />
          <TextInput label="Orden en el edificio" type="number" value={f.orden} onChange={set('orden')} />
        </div>
        <div className="row">
          <TextInput label="Tipo" value={f.tipo} onChange={set('tipo')} />
          <TextInput label="Capacidad máxima" type="number" value={f.capacidad} onChange={set('capacidad')} />
        </div>
        <Select label="Funcionario/a responsable" value={f.encargado_id} onChange={set('encargado_id')} placeholder="— Sin encargado —" options={users.filter((u) => u.status !== 'inactive').map((u) => ({ value: u.id, label: shortName(u) }))} />
        <CheckBox label="Los docentes pueden pedir este espacio" checked={f.reservable} onChange={(v) => setF((x) => ({ ...x, reservable: v }))} />
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={save}>Guardar</button>
        </div>
      </div>
    </Modal>
  );
}
