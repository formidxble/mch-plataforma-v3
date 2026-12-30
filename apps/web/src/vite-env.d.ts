/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URLs `/exec` de los 3 Web Apps (variables del repositorio en GitHub Actions o `.env.local`, nunca en el código). */
  readonly VITE_API_CORE_URL?: string;
  readonly VITE_API_LIBRO_URL?: string;
  readonly VITE_API_MATERIAL_URL?: string;
  /** «si»: existen las páginas de evaluaciones para las familias y se muestra su enlace. */
  readonly VITE_EVALUACIONES_FAMILIAS?: string;
  /** Opcional: permite mostrar el botón de ingreso con Google sin esperar `auth.bootstrap` en frío. */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  readonly VITE_ALLOWED_DOMAIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
