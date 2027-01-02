# 15C · Contrato de Esquema y API de Matrícula Anual (`API_CORE`)

Este documento especifica el esquema headless, la máquina de estados, la matriz de permisos RBAC y el contrato de operaciones de matrícula anual en `API_CORE`. Su contraparte tipada en código reside en [`backends/shared/enrollment.ts`](../backends/shared/enrollment.ts) y la definición de tablas en [`schemas/headless-tables.json`](../schemas/headless-tables.json).

---

## 1. Modelo de datos en `DB_CORE` y límites de responsabilidad

La matrícula anual vive en `DB_CORE` (libro singleton de `API_CORE`) para permitir preparar y formalizar el año escolar siguiente (`active_year + 1`) sin abrir anticipadamente `DB_LIBRO_<AAAA+1>` ni alterar la operación del año activo.

### 1.1 Separación entre identidad, matrícula, declaración y salud

| Tabla (`DB_CORE`) | Prefijo | Propósito | Regla de frontera |
| --- | --- | --- | --- |
| `students` | `stu_` | Identidad permanente del estudiante (`rut`, `rut_norm`, `rutes_anteriores[]`), datos de contacto y vista operativa del año activo (`course_id`, `status`, `matricula`, `nombre_social`, `retiro`, `historial_cursos[]`). | Identificador inmutable a lo largo de toda la trayectoria. Una matrícula del año siguiente no modifica el curso ni el estado del año activo. |
| `enrollments` | `enr_` | Vínculo anual entre estudiante y establecimiento: año, número correlativo, nivel, curso asignado, estado, fechas del ciclo y bitácora inmutable de movimientos. | A lo más una matrícula vigente (no anulada ni eliminada) por `(student_id, anio)`. Define la nómina del año mediante `integraNomina(e, anio)`. |
| `enrollment_forms` | `enf_` | Versiones inmutables de la declaración de matrícula por proceso (`version` 1, 2, ...), aceptaciones y referencias Drive de respaldos documentales. | Una fila por versión: distingue la declaración original de correcciones posteriores. Binarios únicamente en Drive v3 (`drive_id`), nunca base64 en Sheets. |
| `student_health` | `shl_` | Ficha clínica y «qué hacer» administrada por Enfermería (`health_rules.ts`). | **No se duplica información clínica en `enrollments` ni en `enrollment_forms`.** Tener permiso de matrícula no concede lectura clínica ni acceso a `student_health`. |

### 1.2 Definición física de `enrollments` y `enrollment_forms`

Ambas tablas operan bajo el motor headless de `Sheets API v4` en modo `valueInputOption: 'RAW'`, con 4 columnas de payload fragmentable (`payload_0`..`payload_3`), control optimista `rev`, baja lógica `deleted_at` (prohibido `deleteRow()`) y `schema_v = 1`.

#### Tabla `DB_CORE.enrollments`
- **Prefijo de ID:** `enr_`
- **Columnas índice:** `id`, `rev`, `student_id`, `anio`, `numero`, `nivel`, `course_id`, `status`, `updated_at`, `updated_by`, `deleted_at`, `schema_v`
- **Campos del payload:**
  - `anio` (`number`): año escolar al que corresponde la matrícula.
  - `numero` (`string`): correlativo anual de matrícula (único entre matrículas no anuladas/eliminadas del mismo `anio`; vacío mientras no se formaliza). **Regla provisional (sujeta a D-02):** la reutilización del número de una matrícula `anulada` debe ser ratificada o restringida por Secretaría antes del corte productivo.
  - `nivel` (`string`): nivel textual sin letra (ej. `"1° Medio"`, `"4° Básico"`).
  - `course_id` (`string`): identificador de curso en `DB_CORE.courses` (`crs_*`) o `""` si está formalizada pero pendiente de distribución de letra.
  - `status` (`EnrollmentStatus`): `'pendiente' | 'borrador' | 'enviada' | 'matriculada' | 'retirada' | 'anulada'`.
  - Fechas en formato ISO estricto `YYYY-MM-DD` (validadas en calendario real con `esFechaIso`):
    - `fecha_envio?`: envío de prematrícula / declaración.
    - `fecha_matricula?`: fecha oficial de formalización de matrícula.
    - `fecha_ingreso?`: fecha efectiva de ingreso al establecimiento (independiente de `fecha_matricula`). Si la matrícula no la trae, se conserva la de `students.matricula`; enviar `''` la borra de forma expresa.
    - `fecha_retiro?`: fecha de retiro definitivo de matrícula (distinta de una salida durante la jornada registrada en `API_LIBRO`).
    - `fecha_reincorporacion?`: fecha de reingreso tras un retiro previo.
  - `procedencia?` (`string`): curso o establecimiento de procedencia.
  - `movimientos` (`EnrollmentMovement[]`): registro cronológico de acciones aplicadas (`accion`, `fecha`, `actor`, `motivo?`, `requestId`, `origen?`, `anterior?`, `resultado`).

#### Tabla `DB_CORE.enrollment_forms`
- **Prefijo de ID:** `enf_`
- **Columnas índice:** `id`, `rev`, `enrollment_id`, `student_id`, `anio`, `version`, `updated_at`, `updated_by`, `deleted_at`, `schema_v`
- **Campos del payload:**
  - `datos` (`Record<string, unknown>`): respuestas estructuradas de la ficha/declaración (domicilio, madre/padre, apoderado titular y suplente, contactos de emergencia, autorizados). Nunca incluye diagnósticos clínicos ni contraseñas.
  - `aceptaciones` (`string[]`): códigos de compromisos o reglamentos aceptados en esa versión.
  - `documentos` (`string[]`): identificadores `drive_id` de respaldos almacenados vía `Drive API v3`.

### 1.3 Regla única de nómina (`integraNomina`)

Un registro de `enrollments` integra la nómina diaria vigente de un año `anio` **únicamente** cuando se cumplen simultáneamente las cuatro condiciones de `integraNomina(e, anio)`:

1. `!e.deleted_at` (no está eliminado lógicamente),
2. `e.anio === anio`,
3. `e.status === 'matriculada'`, y
4. `e.course_id.trim() !== ''` (tiene curso/letra asignado).

Con esta regla el sistema distingue tres universos sin mezclarlos:
- **Confirmados con curso (`integraNomina === true`):** aparecen una sola vez en asistencia, notas, intervenciones, convivencia, enfermería e informes del curso.
- **Confirmados por distribuir (`status === 'matriculada'` y `course_id === ''`):** son matrículas válidas con número correlativo, visibles en el panel de Inspectoría/UTP para asignar letra, pero excluidas de listas diarias de curso hasta tener `course_id`.
- **Pendientes, borradores, enviadas, retiradas y anuladas:** localizables en Inspectoría según permiso, nunca visibles en listas diarias de curso.

### 1.4 Actualización en caliente (`bootstrapSpreadsheets`)

Al desplegar esta versión sobre un `DB_CORE` ya existente en producción, `bootstrapSpreadsheets()` agrega únicamente las pestañas `enrollments` y `enrollment_forms` con su grilla exacta de columnas e incorpora en `_meta` las claves `table_rev:enrollments = 0` y `table_rev:enrollment_forms = 0`, sin modificar datos ni revisiones de `students` ni de ninguna otra pestaña. Repetir `bootstrapSpreadsheets()` es completamente idempotente.

---

## 2. Máquina de estados y transiciones válidas

### 2.1 Estados (`ENROLLMENT_STATUSES`)

- `pendiente`: continuidad esperada sin confirmación del proceso del año.
- `borrador`: ficha en preparación o reabierta por Inspectoría antes de envío/formalización.
- `enviada`: declaración enviada (p. ej. prematrícula familiar o importación previa a formalización).
- `matriculada`: matrícula formalizada con nivel, fecha de matrícula y número anual único.
- `retirada`: baja formal de matrícula con fecha (incluye traslados mediante `motivo`).
- `anulada`: estado terminal para descartar registros creados por error o desistimientos sin vigencia.

### 2.2 Acciones (`ENROLLMENT_ACTIONS`) y tabla de transiciones

`esTransicionValida(from, accion)` y `estadoResultante(from, accion)` implementan exactamente la siguiente matriz (donde `undefined` representa un alta nueva sin registro previo en `enrollments`):

| Estado origen (`from`) | `registrar_pendiente` | `guardar` | `enviar` | `formalizar` | `corregir` | `asignar` | `retirar` | `reincorporar` | `anular` | `corregir_run` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `undefined` (alta) | `pendiente` | `borrador` | `enviada` | `matriculada` | — | — | — | — | — | — |
| `pendiente` | — | `borrador` | `enviada` | `matriculada` | `pendiente` | — | — | — | `anulada` | `pendiente` |
| `borrador` | — | `borrador` | `enviada` | `matriculada` | `borrador` | — | — | — | `anulada` | `borrador` |
| `enviada` | — | `borrador` | — | `matriculada` | `enviada` | — | — | — | `anulada` | `enviada` |
| `matriculada` | — | — | — | — | `matriculada` | `matriculada` | `retirada` | — | `anulada` | `matriculada` |
| `retirada` | — | — | — | — | `retirada` | — | — | `matriculada` | `anulada` | `retirada` |
| `anulada` (terminal) | — | — | — | — | — | — | — | — | — | — |

Reglas clave de la máquina de estados:
1. **`anulada` es estrictamente terminal:** ninguna acción puede reactivar o editar una matrícula anulada.
2. **Idempotencia previa a la transición:** si una solicitud llega con un `requestId` ya registrado en `movimientos`, el servidor devuelve el `EnrollmentResult` guardado en ese movimiento sin volver a ejecutar la transición ni emitir error por estado ya avanzado.
3. **Reincorporación vs. formalización:** un estudiante `retirada` vuelve a `matriculada` exclusivamente mediante `reincorporar` (conservando su `numero` original y registrando `fecha_reincorporacion`), nunca mediante una segunda `formalizar`.
4. **Traslado de establecimiento:** se registra con `accion: 'retirar'`, `fecha` ISO y `motivo` explícito.
5. **Reapertura de `enviada`:** `guardar` sobre `enviada` devuelve el estado a `borrador`; para corregir datos sin perder el estado `enviada`, usar `corregir`.
6. **Alta en estado `pendiente`:** `registrar_pendiente` permite persistir explícitamente desde `undefined` una fila `Sin iniciar / En proceso / Desbloqueada` o un seguimiento de continuidad pendiente sin convertirla en `borrador`, `enviada` ni `matriculada`.

---

## 3. Matriz de permisos RBAC y bloqueo de escritura genérica

### 3.1 Permisos atómicos de matrícula (`ENROLLMENT_PERMS`)

| Permiso | Alcance |
| --- | --- |
| `core.enrollment_read` | Consultar panel anual, identidades históricas y detalle de declaraciones (`enrollment.list`, `enrollment.get`). |
| `core.enrollment_edit` | Crear/editar borradores, registrar envíos, corregir ficha y asignar/cambiar curso (`guardar`, `enviar`, `corregir`, `asignar`). |
| `core.enrollment_formalize` | Formalizar matrículas, retirar de matrícula y reincorporar (`formalizar`, `retirar`, `reincorporar`). |
| `core.enrollment_cancel` | Anular una matrícula con motivo justificado (`anular`). |
| `core.enrollment_identity` | Corregir RUN o migrar de identificador provisorio a RUN definitivo (`corregir_run`), preservando `rutes_anteriores[]`. |
| `core.enrollment_export` | Exportar nóminas, fichas o comprobantes de matrícula bajo auditoría. |
| `core.imports` | Ejecutar cargas y conciliaciones por lote (`enrollment.applyBatch`) desde Administración / Planificación (carga diferida). |

**Quién los tiene (decisión del colegio, 02-01-2027):**

| Perfil | Matrícula |
| --- | --- |
| `paradocente` (Inspectoría) | Consulta, ingresa, corrige, asigna curso, formaliza, retira, reincorpora e imprime, de **todo el colegio** aunque tenga `assigned_courses`. No anula, no corrige RUN ni carga planillas. |
| `secretaria` | Solo consulta e imprime. |
| `directivo_utp` | Solo consulta. |
| `admin` | Todo, incluidos anular, corregir RUN, cargar planillas y activar el año. |

> **Al desplegar:** los permisos viajan en la sesión, que dura hasta 6 horas. Para que el cambio rija de inmediato, subir `session_ver` a las cuentas afectadas y revisar que Secretaría no tenga permisos de matrícula en `perms[]`.

### 3.2 Mapa permiso por operación / acción

| Operación / Acción | Permiso exigido en servidor | Notas |
| --- | --- | --- |
| `enrollment.list` | `core.enrollment_read` | Devuelve registros del año y catálogo de identidades históricas para búsqueda previa al alta. |
| `enrollment.get` | `core.enrollment_read` | Devuelve la matrícula, todas sus versiones en `enrollment_forms` y la ficha de identidad en `students`. |
| `enrollment.save` (`registrar_pendiente`, `guardar`, `enviar`, `corregir`, `asignar`) | `core.enrollment_edit` | No otorga permiso para aprobar planes pedagógicos, leer salud clínica ni importar lotes. |
| `enrollment.save` (`formalizar`, `retirar`, `reincorporar`) | `core.enrollment_formalize` | Valida correlativo anual único y fechas bajo `LockService`. |
| `enrollment.save` (`anular`) | `core.enrollment_cancel` | Exige `motivo` y deja rastro en `movimientos` y `DB_AUDIT_<AAAA>`. |
| `enrollment.save` (`corregir_run`) | `core.enrollment_identity` | Exige `motivo` y verifica que el nuevo RUN no colisione con otro estudiante (`rut_norm` ni `rutes_anteriores[]`). |
| `enrollment.applyBatch` | `core.imports` + permiso correspondiente a cada `accion` de las filas | Módulo lazy-loaded en Administración; máximo 50 filas por solicitud. |
| `enrollment.activateYear` | `core.year_close` (Administración) | Activa en `students` las matrículas formalizadas del nuevo año activo (idempotente). |

### 3.3 Bloqueo obligatorio de `mutate` genérico

- Las tablas `enrollments` y `enrollment_forms` quedan **bloqueadas en `mutate` genérico** (respuesta `FORBIDDEN` incluso para perfiles con `libro.edit_fichas` o `core.enrollment_*`). Toda mutación debe pasar por `enrollment.save` o `enrollment.applyBatch`.
- En `students`, los campos derivados de la matrícula vigente y la identidad formal (`course_id`, `status`, `matricula`, `rut`, `rut_norm`, `rutes_anteriores`) deben protegerse frente a escrituras genéricas no autorizadas para evitar desincronizar `students` y `enrollments`.
- `sync` sobre `enrollments` y `enrollment_forms` exige `core.enrollment_read` (o `admin`); perfiles docentes, PIE, convivencia y enfermería no acceden a `enrollment_forms` ni a datos restringidos de matrícula por `sync`, búsquedas ni exportaciones.

---

## 4. Contrato detallado de API (`API_CORE`)

Todas las operaciones usan el protocolo estándar de [`docs/03-contrato-api.md`](./03-contrato-api.md): `POST` con `{ action, token, reqId, payload }` y respuesta `{ ok: true, rev, data }` o `{ ok: false, error: { code, message, details } }`.

### 4.1 Reglas transversales de escritura

- **Ventana de año permitida:** `enrollment.save` y `enrollment.applyBatch` solo aceptan `anio === active_year` o `anio === active_year + 1`.
  - Si `anio < active_year` → `READONLY_ARCHIVE`.
  - Si `anio > active_year + 1` o no es entero válido → `VALIDATION_ERROR`.
- **Idempotencia (`requestId`):** obligatorio, longitud de 1 a 80 caracteres que cumpla `^[a-zA-Z0-9_-]{1,80}$`. El cliente debe conservar el mismo `requestId` al reintentar una solicitud interrumpida o ante doble clic.
- **Control optimista (`expectedRev`, `expectedStudentRev`):**
  - Para una matrícula nueva: `expectedRev: 0` y omitir `id`.
  - Para un estudiante nuevo: `expectedStudentRev: 0` y omitir `student_id`.
  - Para actualizaciones: enviar las revisiones vigentes conocidas; si alguna cambió en `DB_CORE`, el servidor aborta sin escribir y retorna `CONFLICT` (HTTP 409) con `details` indicando las revisiones actuales del servidor.
- **Validación de campos obligatorios por acción:**
  - `student`: `{ rut, nombres, apellido_paterno, apellido_materno?, fecha_nacimiento?, sexo?, direccion?, comuna?, contacto? }`. En alta de estudiante nuevo exige al menos `rut` (RUN chileno o identificador provisorio), `nombres` y `apellido_paterno`. En `student.contacto`, las claves omitidas (`undefined`) se preservan (fusión parcial para `applyBatch`) y las claves enviadas explícitamente con `null` o `""` se eliminan (limpiando subobjetos que queden vacíos).
  - `form`: `{ datos, aceptaciones: string[], documentos: string[] }`. Cuando viene presente y aporta cambios, crea una nueva fila en `enrollment_forms` con `version = maxVersion + 1`.
  - `formalizar`: exige `nivel` no vacío y fecha ISO válida (`fecha` o `fecha_matricula`). `numero` es string opcional; si se omite, el servidor asigna automáticamente el siguiente correlativo libre del año bajo `LockService`; si se entrega, valida unicidad en `anio`.
  - `asignar`: exige `course_id` no vacío y perteneciente al catálogo de cursos del año.
  - `retirar` y `reincorporar`: exigen `fecha` ISO válida (`esFechaIso`). En traslado se usa `retirar` con `motivo`.
  - `anular` y `corregir_run`: exigen `motivo` no vacío (`corregir_run` exige además el nuevo `student.rut`).
- **Restricción de campos por acción:**
  - `registrar_pendiente`, `guardar`, `enviar` y `corregir` **NO pueden modificar** `student.rut` (exige `corregir_run` con `core.enrollment_identity`), ni el `numero` de una matrícula ya formalizada, ni el `course_id` de una matrícula en estado `matriculada` (exige `asignar`). Cualquier intento se rechaza con `FORBIDDEN` o `VALIDATION_ERROR`.
- **Rechazo de fecha ambigua:** si una solicitud incluye simultáneamente `fecha` y el campo específico de la acción (`fecha_matricula`, `fecha_retiro` o `fecha_reincorporacion`) con valores distintos, el servidor rechaza con `VALIDATION_ERROR`.
- **Atomicidad y auditoría:** todas las validaciones de unicidad (RUN actual, `rutes_anteriores[]`, matrícula vigente por `(student_id, anio)`, `numero` anual) y las escrituras sobre `students`, `enrollments` y `enrollment_forms` de cada operación se ejecutan dentro del mismo `LockService` y se persisten en lotes `RAW` de `Sheets API v4`, incrementando `rev` de forma monotónica y registrando el movimiento en `DB_AUDIT_<AAAA>`.

### 4.2 `enrollment.list`

Lista las matrículas de un año y el directorio de identidades históricas para buscar antes de crear un alta.

- **Permiso:** `core.enrollment_read`
- **Entrada (`payload`):** `{ "anio": number }`
- **Salida (`data`):** `{ "enrollments": Enrollment[], "students": EnrollmentStudentRecord[] }`

### 4.3 `enrollment.get`

Obtiene el detalle completo de una matrícula, su historial de declaraciones versionadas y la identidad asociada.

- **Permiso:** `core.enrollment_read`
- **Entrada (`payload`):** `{ "id": "enr_..." }`
- **Salida (`data`):** `{ "enrollment": Enrollment, "forms": EnrollmentForm[], "student": EnrollmentStudentRecord }`

### 4.4 `enrollment.save`

Ejecuta una acción individual de matrícula con idempotencia por `requestId` y control optimista doble (`expectedRev` + `expectedStudentRev`).

- **Permiso:** según `ENROLLMENT_ACTION_PERM[accion]`
- **Entrada (`payload`):** `EnrollmentRequest`
- **Salida (`data`):** `EnrollmentResult` (`{ id, student_id, rev, studentRev, numero, status }`)

### 4.5 `enrollment.applyBatch`

Aplica hasta **50 filas** (`ENROLLMENT_BATCH_MAX = 50`) de matrícula conciliada en una misma llamada trazable por lote, **evaluando y devolviendo el resultado discriminado por fila** (no aborta las filas válidas cuando otra falla por conflicto o validación).

- **Permiso:** `core.imports` + permiso correspondiente a cada `accion` incluida en `rows`.
- **Entrada (`payload`):** `{ "lote": string, "rows": EnrollmentRequest[] }` (cada fila incluye su `requestId` estable y su `origen: EnrollmentSource`; si `rows.length === 0` o `rows.length > 50`, responde `VALIDATION_ERROR`).
- **Salida (`data`):** `{ "lote": string, "applied": number, "failed": number, "results": EnrollmentBatchRowOutcome[] }`, en el mismo orden de `rows`. Cada elemento es:
  - Éxito: `{ index, requestId, ok: true, result: EnrollmentResult }`
  - Fallo aislado de la fila: `{ index, requestId, ok: false, error: { code, message, details? } }`
- **Reanudación segura:** cada fila valida idempotencia (`requestId`), unicidad y revisiones optimistas de forma independiente bajo `LockService`. Si una red se corta a mitad de una migración de varios lotes, reenviar las mismas filas con los mismos `requestId` devuelve `ok: true` con los resultados ya aplicados sin crear duplicados ni avanzar correlativos dos veces; si otro usuario editó una ficha entre la vista previa y el lote, solo esa fila retorna `ok: false` con `code: "CONFLICT"` para volver a conciliar.

### 4.6 `enrollment.activateYear`

Traspasa a `students` las matrículas formalizadas (`status === 'matriculada'`) de `anio` cuando ese año pasa a ser `active_year`. Operación estrictamente idempotente.

- **Permiso:** `core.year_close` (Administración). Formalizar matrículas no lo incluye.
- **Entrada (`payload`):** `{ "anio": number, "dryRun"?: boolean, "repiten"?: string[] }` (exige `anio === active_year`; de lo contrario responde `VALIDATION_ERROR` o `READONLY_ARCHIVE`).
- **Salida (`data`):** `{ "anio": number, "activated": number, "alreadyActive": number, "skipped": number, "porConfirmar": string[], "distintos": string[], "nuevosConCurso": string[], "rev": number }`. `nuevosConCurso` trae a quienes entrarán como matrícula nueva aunque su ficha ya tenía curso, porque su `fecha_ingreso` es de `anio` y no consta que cursaran el anterior: si continúan, se corrige la fecha antes de activar. `porConfirmar` trae los `student_id` sin evidencia suficiente (ver abajo), también con `dryRun`.
- **Reglas de activación:**
  - Estudiante con `students.status === 'prematricula'` (alta nueva registrada cuando `anio` era futuro): pasa a `status: 'activo'`, `course_id: enrollment.course_id`, `promoted_year: anio` y `paso_curso: { anio, desde: '', curso_actual: enrollment.course_id, estado: 'activo', accion: 'nuevo' }`, sin inventar historial del año anterior.
  - Estudiante existente del año anterior con matrícula formalizada en `anio`: preserva su curso previo en `historial_cursos[]` (si no estaba registrado ya), actualiza `course_id: enrollment.course_id`, `status: 'activo'`, `promoted_year: anio` y `paso_curso: { anio, desde: cursoAnterior, estado: estadoAnterior, accion }`, con `accion: 'repite'` si queda en el mismo nivel (mismo curso o paralelo) y `'promueve'` si cambia de nivel.
  - **Mismo nivel sin evidencia de `anio - 1`** (ni `promoted_year`, ni matrícula, ni historial, ni retiro de ese año): puede ser un repitente o una nómina del año nuevo cargada antes de activar. No se escribe historial ni `promoted_year`; se informa en `porConfirmar`. Para confirmar que repiten, se vuelve a llamar con sus `student_id` en `repiten`; los demás quedan sin historial. Una `fecha_ingreso` o un historial más antiguos prueban antigüedad, no el curso del año anterior.
  - **Ingreso en `anio` sin evidencia de `anio - 1`:** entra como `nuevo`. Manda la `fecha_ingreso` de la matrícula y, si no la trae, la de `students`. Si esa fecha se corrige en la matrícula, el paso se vuelve a calcular solo; no use `admin.correctPromotion` para eso.
  - **`students.matricula.origen`:** foto de la ficha (curso, estado, fechas y evidencia) antes de la primera matrícula aplicada en `anio`. El paso de año se calcula siempre desde ella, también al corregir, anular o volver a formalizar. También recuerda qué escribió la matrícula (fecha de ingreso y situación del año anterior), para rehacer solo eso. Es un campo protegido.
  - **Paso de curso con matrícula aplicada** (`admin.correctPromotion`): solo corrige cómo terminó `anio - 1` (`promueve`, `cambia`, `repite` o `nuevo`), desde el curso guardado en `origen`. El curso y el estado de `anio` se cambian únicamente en Matrícula: otro destino, `egresa`, `retira` o `pendiente` responden `VALIDATION_ERROR`, igual que anotar historial cuando no consta el curso anterior. Si una importación deja un curso o estado distinto del de la matrícula, `activateYear` lo informa en `distintos` sin modificarlo.
  - **Fecha de ingreso:** si la matrícula trae una, manda sobre la que cargue después la nómina; corríjala en Matrícula. Si no trae, se conserva la de la ficha.
  - Un nivel que no se reconoce por el nombre del curso también queda en `porConfirmar`. `repiten` rechaza a quien no tenga matrícula formalizada con curso en `anio`.
  - Cargue la nómina del año nuevo **después** de `activateYear` y del paso de curso: si se carga antes, ya no es posible saber el curso anterior.
  - Si el estudiante ya tiene `promoted_year === anio` y `students.course_id === enrollment.course_id` con `status === 'activo'`, se contabiliza en `alreadyActive` sin reescribir.
  - Matrículas no formalizadas (`pendiente`, `borrador`, `enviada`, `anulada`) o sin `course_id` se omiten (`skipped`).
  - Una `retirada` antes de comenzar el año saca al estudiante de la nómina, como si se retirara con el año activo, y se informa en `retirados`. El historial de `anio - 1` conserva que lo terminó. `admin.promoteStudents` también la omite: el paso de curso no devuelve a la nómina a quien ya retiró su matrícula.
  - `repiten` solo vale para quien siga por confirmar: si su matrícula cambió desde la vista previa, responde `CONFLICT`.
  - Sin constancia de `anio - 1`, `students.matricula` guarda `curso_previo` con `curso_previo_dudoso: true`. Es un candidato para revisar: el Libro no lo muestra como curso de ese año.
- **Precedencia con `admin.promoteStudents`:** una matrícula `matriculada` en `toYear` tiene **precedencia** sobre el mapa automático de `admin.promoteStudents`. El paso de curso omite a todo estudiante que ya tenga `promoted_year === toYear` o una matrícula `matriculada` para `toYear` (la cual se aplica vía `enrollment.activateYear`).

---

## 5. Compatibilidad con `students` y revocación de accesos

### 5.1 Convivencia entre año activo y año siguiente

| Escenario | Efecto en `enrollments` | Efecto en `students` |
| --- | --- | --- |
| Matrícula en año **siguiente** (`anio === active_year + 1`) | Crea/actualiza fila `enr_*` del año futuro con su `status`, `numero`, `nivel` y `course_id`. | Si el estudiante es nuevo, crea `stu_*` sin `course_id` activo (`course_id: ""`, `status: "prematricula"`). Si ya existe en el año activo, **no altera `course_id`, `status` ni `matricula` del año activo**; conserva `historial_cursos[]`, `nombre_social` y `retiro`. |
| Matrícula nueva en año **activo** (`anio === active_year`): `formalizar` / `asignar` (sin trayectoria en `active_year - 1`) | Deja `status: "matriculada"` y actualiza `course_id`, `numero` y fechas. | Actualiza en la misma escritura `students.course_id`, `students.status: "activo"`, `promoted_year: anio`, **`paso_curso: { anio, desde: "", curso_actual: course_id, estado: "activo", accion: "nuevo" }`** y metadatos derivados en `students.matricula`, garantizando que no aparezca en el histórico de `active_year - 1`. |
| Matrícula existente en año **activo** (`anio === active_year`): `formalizar` / `asignar` / `reincorporar` | Deja `status: "matriculada"` y actualiza `course_id`, `numero` y fechas. | Actualiza en la misma escritura `students.course_id`, `students.status: "activo"` y metadatos derivados en `students.matricula`, preservando `historial_cursos[]`, `rutes_anteriores[]`, `nombre_social`, `retiro`, `promoted_year` y `paso_curso`. |
| Cambio de año (`active_year` avanza a `anio`) | Mantiene intactas las matrículas formalizadas de `anio`. | Al ejecutar `enrollment.activateYear`, promueve las `prematricula` a `activo` con `paso_curso.accion: 'nuevo'` y traslada los existentes preservando `historial_cursos[]`. |
| Matrícula en año **activo**: `retirar` o `anular` | Cambia `status` a `"retirada"` o `"anulada"`, registra fecha/motivo y limpia su vigencia en nómina. | Limpia `students.course_id` (`""`) y refleja `students.status: "retirado"` (o estado correspondiente si se anuló un alta errónea), sin borrar historial ni registros previos. |

### 5.2 Revocación de accesos ante cambio de curso o retiro

- **Cambio de curso (`asignar` en año activo):** al actualizar `students.course_id` y `enrollments.course_id` en el mismo incremento de `rev`:
  - El docente del curso anterior pierde acceso vigente al estudiante en su siguiente `sync`: `API_CORE` y `API_LIBRO` emiten el `id` en `deletes` para la vista vigente y `student_health` (tabla de `fullSyncTables`) deja de incluir al estudiante.
  - Los registros históricos del curso/año anterior permanecen intactos en su curso de origen y no se trasladan al curso nuevo.
  - El docente del curso nuevo recibe al estudiante una sola vez (`integraNomina === true`).
- **Retiro o anulación (`retirar` / `anular`):** el estudiante sale inmediatamente de `integraNomina` y de las nóminas docentes; sigue localizable por Inspectoría (`core.enrollment_read`) y por equipos con alcance institucional según sus permisos.
- **Limpieza de sesión local:** al cerrar sesión (`auth.logout`) o vencer la inactividad, el cliente borra el JWT y limpia completamente `IndexedDB` para que ninguna caché local conserve fichas de matrícula ni datos restringidos.

---

## 6. Ejemplos JSON (datos 100% ficticios)

> Todos los nombres, RUN, teléfonos, correos, direcciones e identificadores de los ejemplos siguientes son completamente ficticios.

### 6.1 `enrollment.list`

Solicitud:
```json
{
  "action": "enrollment.list",
  "token": "<jwt_hs256>",
  "reqId": "req_list_2027_01",
  "payload": {
    "anio": 2027
  }
}
```

Respuesta:
```json
{
  "ok": true,
  "rev": 412,
  "data": {
    "enrollments": [
      {
        "id": "enr_2027_ejemplo_01",
        "rev": 410,
        "student_id": "stu_ejemplo_01",
        "anio": 2027,
        "numero": "2027-001",
        "nivel": "1° Medio",
        "course_id": "crs_1ma",
        "status": "matriculada",
        "fecha_envio": "2026-12-10",
        "fecha_matricula": "2026-12-14",
        "fecha_ingreso": "2027-03-03",
        "procedencia": "8° Básico A",
        "movimientos": [
          {
            "accion": "formalizar",
            "fecha": "2026-12-14",
            "actor": "usr_secretaria_demo",
            "requestId": "mat-2027-form-001",
            "resultado": {
              "id": "enr_2027_ejemplo_01",
              "student_id": "stu_ejemplo_01",
              "rev": 410,
              "studentRev": 410,
              "numero": "2027-001",
              "status": "matriculada"
            }
          }
        ]
      }
    ],
    "students": [
      {
        "id": "stu_ejemplo_01",
        "rev": 410,
        "rut": "rut-ficticio-01",
        "rut_norm": "ficticio01",
        "rutes_anteriores": ["IPE-2025-0001"],
        "nombres": "Camila Antonia",
        "apellido_paterno": "Rojas",
        "apellido_materno": "Fuentes",
        "course_id": "crs_1ma",
        "status": "activo"
      },
      {
        "id": "stu_ejemplo_02",
        "rev": 388,
        "rut": "rut-ficticio-02",
        "rut_norm": "ficticio02",
        "nombres": "Matías Ignacio",
        "apellido_paterno": "Soto",
        "apellido_materno": "Paredes",
        "course_id": "crs_8ba",
        "status": "activo"
      }
    ]
  }
}
```

### 6.2 `enrollment.get`

Solicitud:
```json
{
  "action": "enrollment.get",
  "token": "<jwt_hs256>",
  "reqId": "req_get_01",
  "payload": {
    "id": "enr_2027_ejemplo_01"
  }
}
```

Respuesta:
```json
{
  "ok": true,
  "rev": 412,
  "data": {
    "enrollment": {
      "id": "enr_2027_ejemplo_01",
      "rev": 410,
      "student_id": "stu_ejemplo_01",
      "anio": 2027,
      "numero": "2027-001",
      "nivel": "1° Medio",
      "course_id": "crs_1ma",
      "status": "matriculada",
      "fecha_envio": "2026-12-10",
      "fecha_matricula": "2026-12-14",
      "fecha_ingreso": "2027-03-03",
      "procedencia": "8° Básico A",
      "movimientos": [
        {
          "accion": "formalizar",
          "fecha": "2026-12-14",
          "actor": "usr_secretaria_demo",
          "requestId": "mat-2027-form-001",
          "resultado": {
            "id": "enr_2027_ejemplo_01",
            "student_id": "stu_ejemplo_01",
            "rev": 410,
            "studentRev": 410,
            "numero": "2027-001",
            "status": "matriculada"
          }
        }
      ]
    },
    "forms": [
      {
        "id": "enf_2027_ejemplo_01_v1",
        "rev": 410,
        "enrollment_id": "enr_2027_ejemplo_01",
        "student_id": "stu_ejemplo_01",
        "anio": 2027,
        "version": 1,
        "datos": {
          "apoderado_titular": {
            "nombre": "Patricia Fuentes Morales",
            "parentesco": "Madre",
            "telefono": "+56900000001",
            "correo": "apoderado.ejemplo@example.com"
          },
          "vive_con": "Madre y padre"
        },
        "aceptaciones": ["reglamento_interno_2027", "uso_imagen_institucional"],
        "documentos": ["drv_ejemplo_certificado_01"]
      }
    ],
    "student": {
      "id": "stu_ejemplo_01",
      "rev": 410,
      "rut": "rut-ficticio-01",
      "rut_norm": "ficticio01",
      "rutes_anteriores": ["IPE-2025-0001"],
      "nombres": "Camila Antonia",
      "apellido_paterno": "Rojas",
      "apellido_materno": "Fuentes",
      "fecha_nacimiento": "2012-05-18",
      "direccion": "Calle Ficticia 123",
      "comuna": "Concepción",
      "course_id": "crs_1ma",
      "status": "activo"
    }
  }
}
```

### 6.3 `enrollment.save` (alta formalizada de estudiante nuevo sin curso asignado aún)

Solicitud:
```json
{
  "action": "enrollment.save",
  "token": "<jwt_hs256>",
  "reqId": "req_save_01",
  "payload": {
    "requestId": "mat-2027-alta-003",
    "expectedRev": 0,
    "expectedStudentRev": 0,
    "anio": 2027,
    "accion": "formalizar",
    "nivel": "7° Básico",
    "course_id": "",
    "fecha_matricula": "2027-01-05",
    "fecha_ingreso": "2027-03-03",
    "procedencia": "Escuela Ficticia del Sur",
    "student": {
      "rut": "rut-ficticio-03",
      "nombres": "Valentina Paz",
      "apellido_paterno": "Muñoz",
      "apellido_materno": "Vega",
      "fecha_nacimiento": "2014-08-22",
      "direccion": "Pasaje Demo 45",
      "comuna": "Concepción",
      "contacto": {
        "titular": "Carlos Muñoz Díaz",
        "telefono": "+56900000003"
      }
    },
    "form": {
      "datos": {
        "apoderado_titular": {
          "nombre": "Carlos Muñoz Díaz",
          "parentesco": "Padre",
          "telefono": "+56900000003"
        }
      },
      "aceptaciones": ["reglamento_interno_2027"],
      "documentos": []
    }
  }
}
```

Respuesta:
```json
{
  "ok": true,
  "rev": 413,
  "data": {
    "id": "enr_2027_ejemplo_03",
    "student_id": "stu_ejemplo_03",
    "rev": 413,
    "studentRev": 413,
    "numero": "2027-002",
    "status": "matriculada"
  }
}
```

### 6.4 `enrollment.save` (asignación de curso y ejemplo de error `CONFLICT`)

Solicitud de asignación:
```json
{
  "action": "enrollment.save",
  "token": "<jwt_hs256>",
  "reqId": "req_assign_01",
  "payload": {
    "requestId": "mat-2027-asig-003",
    "id": "enr_2027_ejemplo_03",
    "student_id": "stu_ejemplo_03",
    "expectedRev": 413,
    "expectedStudentRev": 413,
    "anio": 2027,
    "accion": "asignar",
    "course_id": "crs_7ba"
  }
}
```

Respuesta si otro usuario modificó la ficha antes (`CONFLICT` / 409):
```json
{
  "ok": false,
  "error": {
    "code": "CONFLICT",
    "message": "La matrícula o la ficha del estudiante fue modificada por otro usuario. Actualice antes de guardar.",
    "details": {
      "id": "enr_2027_ejemplo_03",
      "serverRev": 414,
      "studentId": "stu_ejemplo_03",
      "serverStudentRev": 414
    }
  }
}
```

### 6.5 `enrollment.applyBatch`

Solicitud (máximo 50 filas):
```json
{
  "action": "enrollment.applyBatch",
  "token": "<jwt_hs256>",
  "reqId": "req_batch_01",
  "payload": {
    "lote": "lote-migracion-2027-001",
    "rows": [
      {
        "requestId": "lote-migracion-2027-001-f2",
        "expectedRev": 0,
        "expectedStudentRev": 388,
        "anio": 2027,
        "accion": "formalizar",
        "student_id": "stu_ejemplo_02",
        "numero": "2027-010",
        "nivel": "1° Medio",
        "course_id": "crs_1mb",
        "fecha_matricula": "2026-12-18",
        "fecha_ingreso": "2027-03-03",
        "procedencia": "8° Básico A",
        "origen": {
          "lote": "lote-migracion-2027-001",
          "hoja": "Fichas",
          "fila": 2,
          "estadoOriginal": "Matriculada",
          "modificacion": "2026-12-18T14:20:00Z"
        }
      }
    ]
  }
}
```

Respuesta:
```json
{
  "ok": true,
  "rev": 415,
  "data": {
    "lote": "lote-migracion-2027-001",
    "applied": 1,
    "failed": 0,
    "results": [
      {
        "index": 0,
        "requestId": "lote-migracion-2027-001-f2",
        "ok": true,
        "result": {
          "id": "enr_2027_ejemplo_02",
          "student_id": "stu_ejemplo_02",
          "rev": 415,
          "studentRev": 415,
          "numero": "2027-010",
          "status": "matriculada"
        }
      }
    ]
  }
}
```
