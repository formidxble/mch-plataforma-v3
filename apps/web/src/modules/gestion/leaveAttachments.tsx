/**
 * Adjuntos de solicitudes de permiso (`leave_requests` y `block_coverages[].material`):
 * descarga autorizada vía `API_CORE: leave.getAttachment` o eliminación en borrador antes de enviar.
 */
import { Download, Paperclip, X } from 'lucide-react';
import { useState } from 'react';
import { str, useApp } from '../../ui/context';
import { downloadBase64 } from '../../ui/kit';
import './hoy.css';

export interface LeaveAttachment {
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
}

/** Extrae la lista válida de adjuntos desde un objeto `material`. */
export function attachmentsOf(material: unknown): LeaveAttachment[] {
  if (!material || typeof material !== 'object') return [];
  const raw = (material as Record<string, unknown>).attachments;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && typeof (x as Record<string, unknown>).fileId === 'string')
    .map((x) => ({
      fileId: str(x.fileId),
      name: str(x.name) || 'archivo',
      mimeType: str(x.mimeType) || 'application/octet-stream',
      size: Number(x.size) || 0,
    }));
}

/** Reúne todos los adjuntos únicos de una solicitud `leave_requests`. */
export function allRequestAttachments(req: Record<string, unknown>): LeaveAttachment[] {
  const mats = Array.isArray(req.block_materials) ? req.block_materials : [];
  const seen = new Set<string>();
  const out: LeaveAttachment[] = [];
  for (const m of mats) {
    for (const att of attachmentsOf(m)) {
      if (seen.has(att.fileId)) continue;
      seen.add(att.fileId);
      out.push(att);
    }
  }
  return out;
}

/** Tamaño legible en español (`420 KB`, `1,4 MB`). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** Lista compacta de chips de adjuntos: descarga por API o quita en borrador si se entrega `onRemove`. */
export function AttachmentChips({
  items,
  year,
  onRemove,
}: {
  items: LeaveAttachment[];
  year?: number | undefined;
  onRemove?: (fileId: string) => void;
}) {
  const { call, run } = useApp();
  const [busyId, setBusyId] = useState('');
  if (!items.length) return null;

  const download = async (att: LeaveAttachment) => {
    setBusyId(att.fileId);
    try {
      const res = await run(() =>
        call<{ name: string; mimeType: string; dataBase64: string }>('API_CORE', 'leave.getAttachment', {
          fileId: att.fileId,
          ...(year ? { year } : {}),
        }),
      );
      if (res) downloadBase64(res.name || att.name, res.mimeType || att.mimeType, res.dataBase64);
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="att-chips">
      {items.map((att) => {
        const size = formatBytes(att.size);
        return (
          <span key={att.fileId} className="att-chip">
            <Paperclip size={12} aria-hidden="true" />
            {onRemove ? (
              <span className="att-name" title={att.name}>
                {att.name}
                {size ? <small> ({size})</small> : null}
              </span>
            ) : (
              <button
                type="button"
                className="att-btn"
                disabled={busyId === att.fileId}
                title={`Descargar ${att.name}`}
                onClick={() => void download(att)}
              >
                <span>{att.name}</span>
                {size ? <small>({size})</small> : null}
                <Download size={12} aria-hidden="true" />
              </button>
            )}
            {onRemove ? (
              <button
                type="button"
                className="att-del"
                aria-label={`Quitar ${att.name}`}
                title={`Quitar ${att.name}`}
                onClick={() => onRemove(att.fileId)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}
