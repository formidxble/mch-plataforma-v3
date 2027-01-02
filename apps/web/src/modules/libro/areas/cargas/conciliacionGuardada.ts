/**
 * Decisiones de la conciliación, para retomarla tras recargar. Viven en la caché de sesión (`IndexedDB`), que se borra completa
 * al salir o al vencer la sesión; nunca en el almacenamiento permanente del navegador. Guardan identificadores internos, nombres de campos y revisiones: ni
 * el archivo ni sus valores. Si se borran, lo aplicado se reconoce igual por el lote y la fila anotados en cada matrícula.
 */
import { browserStore, type KvStore } from '../../../../lib/store';
import { onLogout } from '../../../../lib/vista';
import type { Decisiones } from './conciliacion';

const CLAVE = 'conciliacion-matricula';
interface Guardado {
  usuario: string;
  lotes: Record<string, { anio: number; decisiones: Decisiones }>;
}

export function crearGuardado(almacen: () => KvStore, alSalir: (fn: () => void) => void) {
  let sesion = 0;
  let cola: Promise<unknown> = Promise.resolve();
  let guardado: Guardado | undefined;
  let abierto: KvStore | undefined;
  const kv = () => (abierto ??= almacen());
  alSalir(() => {
    sesion++;
    guardado = undefined;
    void abierto?.clear().catch(() => {});
  });
  const leer = async (usuario: string): Promise<Guardado> => {
    const mia = sesion;
    if (guardado?.usuario !== usuario) {
      const g = await kv().get<Guardado>(CLAVE).catch(() => undefined);
      if (mia !== sesion) return { usuario, lotes: {} };
      guardado = g?.usuario === usuario ? g : { usuario, lotes: {} };
    }
    return guardado;
  };
  return {
    /** Identifica la sesión: lo que llegue después de cerrarla no se guarda. */
    sesion: () => sesion,
    async lotes(usuario: string): Promise<Guardado['lotes']> {
      return (await leer(usuario)).lotes;
    },
    guardar(usuario: string, lote: string, anio: number, decisiones: Decisiones, mia: number): Promise<void> {
      const tarea = cola.then(async () => {
        if (mia !== sesion) return;
        const g = await leer(usuario);
        if (mia !== sesion) return;
        if (Object.keys(decisiones).length) g.lotes[lote] = { anio, decisiones };
        else delete g.lotes[lote];
        await kv().set(CLAVE, g);
      });
      cola = tarea.catch(() => {});
      return tarea;
    },
  };
}

export const guardado = crearGuardado(browserStore, onLogout);
