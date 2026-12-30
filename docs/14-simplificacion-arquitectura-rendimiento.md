# 14 · Simplificación de datos, arquitectura modular y rendimiento

> **Fecha de revisión:** diciembre de 2026  
> **Rama analizada:** `t3/simplificar-datos-arquitectura` (base `ee19b63`)  
> **Alcance:** Auditoría completa de base de datos (`schemas/headless-tables.json`), backends (`api-core`, `api-libro`, `api-material`, `shared`), interfaz (`apps/web`), sincronización (`SyncClient` + `IndexedDB` + Service Worker) y optimizaciones aplicadas sin romper la compatibilidad con las planillas de producción **2026**.

---

## 1. Resumen ejecutivo

Se revisó la plataforma completa con tres objetivos: **(a)** simplificar tablas, columnas y formularios repetidos; **(b)** evaluar si conviene cargar módulos "aparte" compartiendo las mismas bases de datos; y **(c)** acelerar la carga, la sincronización y el uso diario de la interfaz.

**Qué se hizo hoy (100% compatible con las planillas 2026 en producción):**
- No se modificó ninguna cabecera física ni se eliminó ninguna funcionalidad de `docs/08` o `docs/09`, por lo que las planillas `DB_CORE`, `DB_GESTION_2026`, `DB_LIBRO_2026` y `DB_MATERIAL` ya migradas siguen funcionando sin cambios.
- Se optimizaron el motor headless (`sheets_engine.ts`), los tres backends (`api-core`, `api-libro`, `api-material`), la persistencia local en `IndexedDB` (ahora **por tabla**), el Service Worker (`mch-static-v3`), la separación de código y CSS en el frontend y los renders más costosos de React.
- **Mejoras medidas destacadas:**
  - `Shell.js`: **253.104 → 57.777 B (-77,2 %)**.
  - `Shell.css`: **65.186 → 9.948 B (-84,7 %)**.
  - `index.css`: **63.601 → 38.033 B (-40,2 %)**.
  - `editors.js`: **79.798 → 13.113 B (-83,6 %)** y `editors.css`: **23.764 → 4.857 B (-79,6 %)**.
  - Monolitos eliminados: `Material` (**242.944 B** → raíz de **5.190 B** + vistas bajo demanda), `Mantenimiento` (**156.657 B** → raíz de **3.771 B** + pantallas bajo demanda) y `Admin` (`Sistema` de **41.932 B** pasa a carga diferida).
  - Pre-filtro por columnas índice en docente (10.000 `student_events`, 2 de 25 cursos): **19,03 → 4,14 ms (4,6× más rápido)** sin parsear JSON de filas ajenas.
  - Escritura en `IndexedDB` al modificar `agreements` junto a 10.000 `student_events`: **3.057.964 → 85 B (-99,997 %)**.
  - Actualización *in-place* sobre 10.000 filas: **0 reescrituras** de índices fragmentados (`mch:idx:`).
- **Conclusión sobre módulos "aparte":** se recomienda mantener una **SPA modular estricta** (ya implementada hoy) en lugar de dividir en múltiples HTML (MPA). Captura casi todo el ahorro de carga inicial manteniendo cambio instantáneo entre **Actividades**, **Libro** y **Material** sobre el mismo `SyncClient`, la misma sesión y la misma cola offline. La nueva persistencia por tabla en `IndexedDB` deja abierta una futura separación a MPA si alguna vez se justifica.
- **Qué queda propuesto para 2027:** los cambios físicos de esquema (recorte de columnas `payload_1..3` vacías, reubicación de `deleted_at`, retiro de tablas heredadas `pme_*`/`pii_quarantine`, consolidación de `staffing_*` y resolución de la colisión de prefijo `res_`) se documentan en la Sección 2.4 tras un prerrequisito clave: hacer que `parseTable()` lea columnas por nombre de encabezado en la fila 1.

---

## 2. Auditoría de base de datos (`schemas/headless-tables.json`)

### 2.1 Radiografía actual

| Métrica | Cantidad | Detalle |
| --- | ---: | --- |
| Libros definidos | 5 | `DB_CORE`, `DB_GESTION`, `DB_LIBRO`, `DB_MATERIAL`, `DB_AUDIT` |
| Pestañas totales | 43 | **37** tablas de datos, **4** `_meta`, **2** `DB_AUDIT` |
| Columnas de índice totales | 359 | **222** de sistema (`id`, `rev`, `updated_at`, `updated_by`, `deleted_at`, `schema_v`) + **137** de dominio |
| Columnas `payload_*` globales | 148 | 37 tablas × 4 (`payload_0..payload_3`, máx. 45.000 caracteres/celda) |

### 2.2 Tablas obsoletas, solapadas o de uso mixto

| Tabla(s) | Hallazgo | Impacto en BD e interfaz |
| --- | --- | --- |
| `DB_GESTION.pme_projects`, `pme_tasks` | Reemplazadas por `DB_CORE.plan_config` y `plan_tasks`. La ruta `/pme` sigue viva con `hidden: true` ("Carta Gantt (PME) anterior"), `Pme.tsx` (552 líneas) y `lib/gantt.ts` (171 líneas) siguen en el repo, `PrepararAnio.tsx` aún ofrece copiar `pme_*` y `CORE_IMPORT_TABLES` incluye `pme_*` pero no `plan_*`. | Confusión en copias de año nuevo e importaciones. (En esta iteración ya se añadieron `plan_config` y `plan_tasks` a `BASE_TABLES` de `Datos.tsx`.) |
| `DB_CORE.variables` | Cero escritores en el frontend y ausente en `CORE_IMPORT_TABLES`; solo se lee como respaldo en `auth.ts`, `gestion.ts`, `admin_core.ts`, `libroConfig.ts` y `libroAsistencia.ts`. Mismo patrón clave-valor que `DB_CORE.libro_config` (`lcf_<clave>`). | Dos almacenes KV haciendo lo mismo. |
| `DB_MATERIAL.pii_quarantine` | Cero lecturas desde el frontend; `Reubicaciones.tsx` trabaja con `materials.status === 'cuarentena'`. | Tabla adicional que ya se evita leer cuando la reubicación no toca cuarentena. |
| `DB_CORE.plan_config` | Solo 1 fila por año (`plc_<AAAA>`) con tres listas cortas de texto (<1 KB) en una pestaña dedicada de 11 columnas. | Sobre-fragmentación; cabe en la tabla unificada de configuración por año. |
| `staffing_config`, `staffing_teachers`, `staffing_assignments`, `staffing_sessions` | Duplican `courses`, `spaces`, `users`, `weekly_matrix` y `schedule_blocks`. Obligan a emparejamiento difuso por nombre en `publicarHorario.ts` y a un modal manual `LinkUsers`. | Doble mantención de cursos, docentes, salas y bloques. |
| `DB_LIBRO.course_events` | Mezcla tipos de naturaleza distinta: `cierre_traspaso` espeja la conclusión de `course_sections`; `kind: 'repitencia'` funciona como tabla curso-año junto a `consejo_evaluacion` y `students.paso_curso`. Además `ficha: 'plan_AAAA'` en `traspaso_rules.ts` no se usa ni se valida. | Consultas e interfaz más difíciles de razonar. |
| `DB_LIBRO.results` y `externalViewers.dia` | `results` guarda DIA, Condiciones, Lector, Prebásica e incluso conteos de entrevistas en papel (`res_entprev_<AAAA>_<course_id>`). En `schemas/event-catalog.json`, `externalViewers.dia` (`dia_pdf`/`google_site`) tiene cero referencias en código. | Contrato desalineado con la implementación real. |
| **Colisión de `idPrefix`** | Tanto `DB_GESTION.space_bookings` como `DB_LIBRO.results` usan el prefijo `res_`. | Riesgo de confusión al depurar, auditar o cruzar IDs en registros y respaldos. |

### 2.3 Columnas, índices y duplicaciones dentro de `payload`

- **Columnas de índice subutilizadas:** antes de esta revisión solo **1 de 137** columnas de índice de dominio se leía físicamente en Google Sheets (`users.status` en `session_revocation.ts`). Con el nuevo `preFilter` suben a **11 de 137**:
  - `DB_CORE`: `users.status`, `students.course_id`.
  - `DB_GESTION`: `leave_requests.user_id`.
  - `DB_LIBRO`: `student_events.course_id`, `course_events.course_id`, `attendance.course_id`, `grades.course_id`, `evaluations.course_id`, `results.course_id`.
  - `DB_MATERIAL`: `copy_requests.author_id`, `materials.status`.
- **Índices que hoy faltan:** `users.session_ver` (obliga a leer el payload si contiene la marca); `course_id` en `agreements`, `plans` y `evidences`; `confidentiality`, `area` y `uploaded_by` en `evidences` y `plans`; `author_id` en `materials`.
- **Posición de `deleted_at`:** se encuentra al final de `indexColumns` (por ejemplo, columna M en `student_events`), lo que agranda innecesariamente el rango de `statusLastCol()`. Moverla a la columna C (`id`, `rev`, `deleted_at`) acorta cada lectura de estado.
- **Desperdicio de columnas `payload_1..3`:** la configuración global asigna 4 columnas de payload a las 37 tablas. En ~30 tablas pequeñas o medianas, `payload_1..3` están 100 % vacías (~110+ columnas inútiles consumiendo celdas frente al límite de 10 millones de celdas de Google Sheets).
- **Columnas y convenciones inconsistentes:**
  - `courses.anio` está obsoleto porque los `crs_*` se reutilizan entre años.
  - `staffing_config.anio`, `plan_config.anio` y `libro_config.clave` duplican su `id` fijo.
  - Mezcla inglés/español y escalas distintas: `day` (1–7) vs `dia` (0–4); `date_start`/`date_end` vs `date_from`/`date_to` vs `inicio`/`fin`; `author_id` vs `uploaded_by` vs `updated_by`.
- **Campos duplicados dentro del JSON (`payload`):**
  - `material_reviews` copia 8 campos de `materials` más `teacher_names[]`.
  - `materials` repite `kind`/`tipo`/`file_kind`, etiquetas `*_label` y `folder_id`.
  - `absences` triplica `block_materials[]` dentro de `block_coverages[].material`.
  - `schedule_blocks.publicado` serializa sus propios 8 campos.
  - `student_events` duplica datos de accidente (`details.seguro.*` y `details.*_accidente`) y repite 5–6 IDs de actores en entrevistas.
  - `results` duplica `conclusiones` y `conclusiones_detalle`.
  - `course_events.participants[].{nombre,cargo}` duplica `users`.
  - `plans` duplica `actions[].responsable` y `participantes[]`/`shared_with[]`.
  - `students` duplica `rut_norm` y `historial_cursos[].curso_nombre`.

### 2.4 Hoja de ruta de esquema 2027 (requiere migración controlada)

**Prerrequisito técnico obligatorio:** modificar `parseTable()` en `backends/shared/sheets_engine.ts` para resolver el índice de cada columna dinámicamente a partir de los nombres de encabezado de la fila 1 (en lugar de exigir igualdad posicional exacta). Así los libros `2026` ya cerrados en modo `readonly` seguirán leyéndose intactos mientras los libros `2027` adoptan un esquema más liviano.

| Prioridad | Cambio propuesto para 2027 | Beneficio directo |
| --- | --- | --- |
| Alta | Resolver encabezados dinámicamente en `parseTable()`. | Permite evolucionar el esquema sin migrar archivos históricos cerrados. |
| Alta | Recortar `payload_1..3` en tablas pequeñas y dejar solo `payload_0` (mantener 4 únicamente en tablas grandes como `student_events`, `course_events`, `attendance`, `grades`, `plans`). | Reduce drásticamente celdas vacías y ancho de rangos `batchGet`. |
| Alta | Mover `deleted_at` a la columna C (`id`, `rev`, `deleted_at`) y agregar `session_ver` como índice en `users`. | Acelera comprobación de revocación y rangos de estado. |
| Alta | Agregar índices faltantes: `course_id` en `agreements`/`plans`/`evidences`; `confidentiality`/`area`/`uploaded_by` en `evidences`/`plans`; `author_id` en `materials`. | Extiende el pre-filtro antes de `JSON.parse` a todas las tablas grandes del Libro y Material. |
| Media | Retirar `pme_projects`/`pme_tasks` (tras respaldo) y `pii_quarantine`; unificar `variables`, `libro_config` y `plan_config` en una sola tabla `settings`. | De 37 tablas de datos a ~33 sin perder funcionalidad. |
| Media | Cambiar el prefijo de `DB_LIBRO.results` (ej. `rsl_`) para eliminar la colisión `res_` con `space_bookings`. | IDs inequívocos entre libros. |
| Media | Unificar maestros de `staffing_*` con `courses`, `spaces`, `users`, `weekly_matrix` y `schedule_blocks` (manteniendo solo campos propios de dotación/FET). | Elimina emparejamiento difuso y `LinkUsers`. |
| Baja | Normalizar nombres de fecha/día (`day` 1–7, `date_from`/`date_to`) y eliminar copias dentro de `payload` (`material_reviews`, `absences`, `student_events`, `results`, `course_events.participants`, `students.rut_norm`). | Payloads más pequeños y reglas de validación más simples. |

---

## 3. Auditoría de interfaz, flujos y deuda técnica

El frontend suma ~89.757 líneas (320 archivos) y ~19.574 líneas CSS (22 archivos antes de la extracción). Principales puntos de simplificación detectados:

### 3.1 Doble o cuádruple entrada de datos y rutas heredadas
- **Calendario y feriados en 4 sitios distintos:** `PrepararAnio`/`school_weeks`, `Asistencia → Control` (`lcf_calendario`), `Configuración → Evaluaciones` (`lcf_evaluaciones`) y días manuales en `class_suspensions`/`consejo`. Conviene una única fuente de verdad anual.
- **Maestros paralelos:** `courses`/`spaces`/`users`/`weekly_matrix` frente a `staffing_config`/`staffing_teachers`/`NoLectivas`; nombres en texto libre en `plan_config` frente a `users.id`; conteos de entrevistas en papel guardados dentro de `results` frente a registros de `student_events`.
- **Cargas masivas repartidas en 3 rutas:** `/admin/importar`, `/libro/cargas` y `/libro/asistencia/Control`, en contra de `AGENTS.md §2.4` (que exige centralizarlas bajo Administración con carga diferida).
- **Rutas duplicadas o heredadas aún accesibles** (por `Ctrl+K` o enlaces): `/pme`, `/parte-diario` (duplica `ParteDiarioModal`), `/coberturas` (duplica `HoyUtp`), `InicioDocente` (espeja `/libro` `Inicio`) y `Datos → Ingresos` (duplica `/admin/bitacora` `Accesos por persona`).

### 3.2 Divergencias en Libro y cruces en Material
- **Libro frente a `docs/04`:** existen 7 puntos de entrada que escriben en `student_events` con doble catálogo (`schemas/event-catalog.json` frente a `apps/web/src/lib/libroRegistro.ts`, 656 líneas). Enfermería aparece duplicada (`Registrar.tsx` frente a `areas/enfermeria/`), Asistencia tiene 5 entradas, Entrevistas/Acuerdos crecieron en `areas/entrevistas/` (17 archivos), `course_sections` en `traspaso/` (18 archivos) + `riesgos/`, `reuniones`/`consejo` conviven con `Paneo y reuniones`, y `results` convive con `Documentos y DIA`. Además 3 pantallas de configuración están montadas en dos sitios cada una (`MetasEntrevistas`, `PlantillasCorreos`, `ConfigTraspaso`). La ficha de **Curso** tiene 10 pestañas y la de **Estudiante** 11.
- **Material:** `ResultadosDia.tsx` salta a `/libro/resultados/...` (ya desacoplado con carga diferida); `Evaluaciones.tsx` escribe en `DB_LIBRO.evaluations` desde Material; `BancoCiclo` (5 rutas) y `Buscador` duplican filtros; `Trayectorias.tsx` concentra 1.363 líneas (4 sub-aplicaciones en un solo archivo).
- **Primitivas UI y utilidades repetidas:** 9 implementaciones distintas de `Tabs`/`Seg`, 4 cabeceras de página, 6 selectores de estudiante, 6+ selectores de año y helpers duplicados (`shortName`, `monthGrid`, `stepWorkday`, `norm`, `arr`, `obj`, `str`).

### 3.3 Backlog priorizado de optimizaciones pendientes

Las siguientes mejoras no entraron en este ciclo (por requerir cambios de contrato, triggers o rediseño de componentes específicos), y son los próximos candidatos con mejor retorno:

| Prioridad | Mejora pendiente | Efecto esperado |
| --- | --- | --- |
| Alta | Persistir en `IndexedDB` el flag `fetched` para años cerrados (`activeYear - 1`). | Evita recargar tablas históricas tras pulsar F5. |
| Alta | Quitar `ScriptLock` global de `recordAccess` en `admin_core.ts` (se toma en cada `auth.loginGoogle`). | Elimina contención cuando muchos docentes ingresan a primera hora. |
| Alta | Compactación semanal automática de tombstones (`docs/01 §6`). | Mantiene el tamaño de las planillas y del delta sync bajo control durante años. |
| Media | Auditoría diferida (buffer por lote) en `mutate`, `files.get` y `archive.read`, y caché para `auth.bootstrap` (`DB_CORE.variables`). | Menos latencia en escritura y arranque de sesión. |
| Media | Optimizar `coreLockedCheck` en `space_bookings` (hoy 3 lecturas entre libros) y evitar el doble barrido (`sync` + `tombstoneRevs`) en `admin.importBatch` con `revive: true`. | Reservas e importaciones masivas más rápidas. |
| Media | En `session_revocation.ts`, evitar vaciar `LAST_KNOWN_KEY` en cada invalidación y agregar guarda contra *stampede*. | Menos picos de lectura a `DB_CORE.users` bajo concurrencia. |
| Baja | Optimizar `Planilla.tsx` de Asistencia (hoy re-renderiza ~880 celdas por clic vía `Map` externo + contador) y paginar/virtualizar `Table` (`ui/kit.tsx`), `Timeline`, `Estudiante` `registros`, `Reubicaciones` y lista de `Evaluaciones`. | Mayor fluidez en cursos grandes y pantallas con muchos registros. |
| Baja | Reducir el trabajo de `usePendingActions` (todavía recalcula `reviewData`, 10× `daySummary` y 10× `spaceClashesForDay` al cambiar `DB_GESTION`, aunque ya carga en modo lazy y sin doble suscripción). | Menos uso de CPU en segundo plano para UTP/Admin. |
| Baja | Opcional: extraer los estilos remanentes de `Actividades`, `BancoMaterial`, `GestionDiaria` y `Libro` desde `styles.css` (hoy ya bajó a 38 KB compilados). | Ahorro adicional menor frente al riesgo visual. |

---

## 4. Módulos cargados "aparte" sobre las mismas bases de datos

### 4.1 Acoplamiento real encontrado
Al auditar los imports cruzados entre módulos del frontend se encontraron **solo 15 líneas** de acoplamiento:
- `PrintDoc.tsx` (×11 imports desde fuera de `gestion`) → movido a `apps/web/src/ui/PrintDoc.tsx`.
- `useCatalog.ts` (×1 import cruzado) → movido a `apps/web/src/lib/useCatalog.ts` con índice singleton en memoria (`buildCatalogIndex` en O(N)).
- `ResultadosDia.tsx` (×1 import hacia `libro/areas/resultados`) → convertido a `import()` diferido.
- `Admin.tsx` (×2 imports hacia utilidades de mantenimiento) → `Sistema` e `Importar` convertidos a `React.lazy`, de modo que `mantenimiento.css` no entra en `/admin/usuarios` ni `/admin/bitacora`.

### 4.2 Comparativa: SPA modular estricta vs MPA (múltiples HTML)

| Criterio | SPA modular estricta (**implementada hoy**) | MPA multi-HTML (apps separadas mismo origen) |
| --- | --- | --- |
| Carga inicial (`Login` / `Shell`) | Muy baja: `Shell.js` bajó **-77,2 %** y cada vista (`Material`, `Mantenimiento`, `Admin`, `HoyUtp`, pestañas de `Libro`) descarga solo su JS y CSS. | Similar en primera entrada, con pequeños ahorros adicionales de router. |
| Cambio entre Actividades ↔ Libro ↔ Material | **Instantáneo (0 ms)** sin recargar la página ni re-ejecutar `auth.bootstrap`. | Recarga completa del navegador y nueva inicialización en cada salto. |
| `SyncClient`, caché en RAM y cola offline | **Compartidos en vivo** entre todos los módulos. | Cada página reabre `IndexedDB` y re-sincroniza estado al cambiar de app. |
| Complejidad de despliegue y caché (SW) | Un solo `index.html`, un solo manifiesto PWA y un Service Worker simple (`mch-static-v3`). | Múltiples puntos de entrada, manifests y riesgo de desincronización de versiones. |
| Evolución futura | Al persistir `IndexedDB` **por tabla** (`t:${tabla}`), separar una app puntual a su propio HTML en el futuro es directo si llegara a justificarse. | Requeriría duplicar arranque de sesión y guardas offline desde el primer día. |

**Decisión:** mantener la **SPA modular estricta**. Es más simple, evita recargas entre áreas que comparten datos (`DB_CORE`, `DB_GESTION`, `DB_LIBRO`, `DB_MATERIAL`) y ya entrega el grueso del beneficio de velocidad gracias al code-splitting por vista y a la extracción de CSS.

---

## 5. Optimizaciones aplicadas y resultados medidos (Antes vs Después)

### 5.1 Resumen técnico de los cambios aplicados

1. **Backend y motor headless (`backends/`):**
   - `sheets_engine.ts`: omisión de `JSON.parse` en tombstones (`rowToTombstone()`); soporte `preFilter` y `prepareFilter` para filtrar por columnas índice antes de parsear JSON; caché cruda `mch:tbl:` (tope `MAX_TABLE_CACHE_CHARS = 400_000`) para tablas catálogo y libros `readonly`; marca «escribiendo» en la caché de `_meta` **antes** de `sheets.batchUpdate` (un corte no deja una revisión antigua, y una lectura simultánea tampoco la repone); `readByIds()` sin índice lee solo la columna `id` y lo deja guardado (misma versión que `main`); separación `mch:idxrev:` (`<base>:<vigente>`) vs `mch:idx:` para que mutaciones *in-place* no reescriban índices fragmentados dentro del lock; soft-delete agrupado en 2 rangos contiguos; `RECENT_MAX_BATCHES = 48` / `RECENT_MAX_ROWS = 384` con tope de `40.000` caracteres.
   - `gas_adapters.ts` + `gas_globals.d.ts`: `gasProps()` lee `getProperties()` una sola vez por invocación y cachea en memoria.
   - `session_revocation.ts`: evita `JSON.parse` si el string no contiene `'session_ver'`.
   - `router.ts` + políticas: hooks `preFilter` y `syncFilter` activos en `api-core`, `api-libro` y `api-material`. Destacan la reutilización de `student_events` ya leído en sync conjunto con `agreements` (y lectura puntual en delta), `readByIds` en `event.requestAccess`, `leave.resolve`, `admin.correctPromotion` y `files.relocate`, y caché `WeakMap` en `api-libro/src/files.ts`.
2. **Sincronización, `IndexedDB` y Service Worker (`apps/web/src/lib/`, `public/`):**
   - `store.ts` y `sync.ts`: `getMany`/`setMany` en una sola transacción; almacenamiento separado por tabla (`${key}:t:${table}` = `{ rev, rows }`, más `${key}:r:${table}` = `{ base, rev }` si solo avanzó la revisión; con lectura compatible del formato previo); carga diferida por tabla; persistencia mínima (0 escrituras si nada cambió); referencias estables cacheadas en `selectCache`/`selectAllCache`; cooldown de 15 s en `visibilitychange` (tanto en `BookWatcher` como en `books.tsx`, donde además se quitó la doble suscripción al año activo).
   - `sw.js`: versión `mch-static-v3`; `catalogo/oa-catalog.json?v=...` pasa a estrategia *cache-first* limpiando versiones anteriores.
3. **Separación de módulos, CSS y renders (`apps/web/src/`):**
   - `React.lazy` aplicado en `Material.tsx` (14 vistas + `Planificador.tsx` extraído), `Mantenimiento.tsx` (10 pantallas), `Admin.tsx` (`Importar`, `Sistema`), `Hoy.tsx`, `HoyUtp.tsx` (modales y `useTables(['plan_tasks'])` elevado para evitar cascada), `Shell.tsx` (`Hoy`, `PendingActionsBtn`, `MaterialNavBadges`; extraídos `SyncIndicator` e `IdleGuard` para aislar el temporizador de 1 s) y `Libro.tsx` (carga de `course_events`/`grades`/`plans` por pestaña + `useDeferredValue` y memoización en `Curso`/`Estudiantes`/`Estudiante`).
   - Memoizaciones puntuales en `usePlan.ts`, `Horarios.tsx` (`Sabana`), `Datos.tsx`, `MiDia.tsx` (`includeMatrix = false`) y `PendingActionsBtn.tsx`.
   - Extracción de **7 hojas CSS** desde `styles.css` (`curriculo`, `dotacion`, `evaluaciones`, `trayectorias`, `copias`, `revision`, `shell`), además de `phead.css` (desde `horarios.css`) y `accionesPendientes.css` (desde `tramites.css`). El archivo fuente `styles.css` pasó de **82.345 B (4.392 líneas)** a **48.862 B (2.682 líneas)**.

### 5.2 Tamaños de bundles Web (`apps/web/dist/assets/`)

| Artefacto | Antes (B) | Después (B) | Cambio |
| --- | ---: | ---: | ---: |
| `index*.js` | 276.821 | 280.555 (gzip 87.630) | +1,3 % (incluye `useCatalog` y helpers IDB por tabla) |
| `index*.css` | 63.601 | 38.033 (gzip 8.879) | **-40,2 %** |
| **Portada Login (JS + CSS)** | **340.422** | **318.588 (gzip 96.509)** | **-6,4 %** |
| `Shell*.js` | 253.104 | 57.777 (gzip 17.965) | **-77,2 %** |
| `Shell*.css` | 65.186 | 9.948 (gzip 2.506) | **-84,7 %** |
| `editors*.js` | 79.798 | 13.113 (gzip 4.295) | **-83,6 %** |
| `editors*.css` | 23.764 | 4.857 (gzip 1.457) | **-79,6 %** |
| `Material*.js` (entrada) | 242.944 (monolito) | 5.190 (gzip 1.767) | **Dividido** en 14 vistas lazy (ej. `BancoCiclo` 45.667 B, `Trayectorias` 49.350 B, `Curriculo` 23.123 B) |
| `Material*.css` (global) | 54.160 | 0 en raíz | **Distribuido** en CSS por vista (`curriculo`, `evaluaciones`, `trayectorias`, `copias`, `revision`) |
| `Mantenimiento*.js` (entrada) | 156.657 (monolito) | 3.771 (gzip 1.542) | **Dividido** en 10 pantallas lazy (ej. `HorariosCurso` 30.904 B, `Pie` 29.093 B, `ParametrosFet` 22.369 B, `Asignacion` 21.478 B, `CursosSedes` 20.925 B) |
| `Admin*.js` (entrada) | 49.303 | 9.203 (gzip 3.886) | **-81,3 %** (`Sistema` 41.932 B e `Importar` 16.336 B en lazy) |
| `Libro*.js` | 127.798 | 124.856 (gzip 37.174) | **-2,3 %** (tablas pesadas cargadas por pestaña) |
| `HoyUtp` (nuevo chunk lazy) | incluido en `Shell` | 29.863 B JS + 5.609 B CSS | Cierre estático JS de `#/hoy` UTP: **432.141 B** (antes portada+shell+hoy sumaban **658.712 B** JS+CSS) |

### 5.3 Tamaños de bundles Google Apps Script (`backends/*/dist/Code.js`)

| Backend | Antes (B) | Después (B) | Diferencia |
| --- | ---: | ---: | ---: |
| `api-core` | 218.873 | 227.884 | +9.011 B (+4,1 %) |
| `api-libro` | 197.543 | 206.667 | +9.124 B (+4,6 %) |
| `api-material` | 143.013 | 150.870 | +7.857 B (+5,5 %) |

El ligero aumento (~8–9 KB sin minificar) corresponde a la caché por tabla, separación de `mch:idxrev:`, `preFilter`/`syncFilter` y lecturas puntuales.

### 5.4 Microbenchmarks del motor headless y persistencia local

**Simulador base (`scripts/medir-sincronizacion.ts`):**

| Filas | `completaMs` (antes → después) | `deltaMs` (antes → después) | `sinCambiosMs` | `aplicar100Ms` | `copiarUnaVezMs` |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1.000 | 1,23 → 1,33 | 0,03 → 0,03 | 0,00 → 0,00 | 0,02 → 0,02 | 0,01 → 0,01 |
| 5.000 | 4,56 → 10,76 | 0,01 → 0,01 | 0,00 → 0,00 | 0,89 → 0,94 | 0,88 → 0,93 |
| 10.000 | 8,31 → 12,15 | 0,01 → 0,01 | 0,00 → 0,00 | 1,87 → 2,13 | 1,86 → 2,01 |

*(La carga completa sin pre-filtro en el simulador en memoria refleja el costo extra de construir y mantener el mapa de índices y metadatos de caché; la ganancia real ocurre en llamadas con `preFilter`, delta sync, mutaciones *in-place*, `IndexedDB` y ahorro de `batchGet` en Apps Script.)*

**Benchmarks específicos de las nuevas optimizaciones:**

| Escenario medido | Resultado |
| --- | --- |
| `preFilter` docente (2 de 25 cursos en 10.000 `student_events`) | **19,03 → 4,14 ms (4,6× más rápido)** |
| Sync conjunto `agreements` + 10.000 `student_events` | Full: **1 sola lectura** (`'student_events'`). Delta: **2 rangos puntuales** (`'student_events'!A1:R1`, `'student_events'!A2:R2`) |
| `mutate` *in-place* sobre 10.000 filas | **3,07 ms**, **`putAllIdxWrites: 0`** (sin reescribir `mch:idx:`) |
| Sincronizaciones en 10 cambios de pantalla seguidos (menos de 30 s), E2E | Docente **23 → 7**; UTP **25 → 9** |
| Persistencia `IndexedDB` tras mutar `agreements` (10.000 `student_events` + `agreements`) | **3.057.964 → 85 B (-99,997 %)**; única clave escrita: `sync:DB_LIBRO:2026:t:agreements` |
| Tabla `readonly` de 10.000 filas (~3 MB serializados) | `fria`: 33,60 ms (`batchGets: 8`), `caliente`: 15,38 ms (`batchGets: 10`). **Nota:** el límite intencional `MAX_TABLE_CACHE_CHARS = 400_000` evita desbordar `CacheService` de Apps Script en tablas gigantes; los catálogos y tablas cerradas ≤ 400 KB sí se sirven con **0 `batchGet`** desde caché |

### 5.5 Segunda revisión (30-12-2026)

Los tiempos en ms de §5.4 son del simulador en memoria: sirven para comparar algoritmos, no predicen lo que nota una persona. En Apps Script pesa sobre todo la cantidad de llamadas, por lo que se agregó el margen de 30 s al abrir una pantalla (`OPEN_FRESH_MS`). «Actualizar», los guardados y la consulta periódica no lo usan.

La revisión encontró y corrigió, cada uno con su prueba, estos defectos de la primera versión de la rama:

| Defecto | Efecto |
| --- | --- |
| Filas y revisión guardadas en claves separadas de `IndexedDB` | Con dos pestañas abiertas, tras recargar faltaban registros. |
| `absorb` (subir un adjunto) sobre una tabla sin leer | La copia local quedaba solo con ese registro. |
| Cargas simultáneas desde la caché anterior | Una pisaba a la otra: tablas vacías en el primer ingreso tras publicar. |
| Falla al leer `IndexedDB` | La tabla quedaba incompleta en vez de pedirse entera. |
| Tabla aún sin leer informada como sincronizada | Podía mostrarse «no hay registros» mientras cargaba. |
| Pantalla abierta mientras otra cargaba la tabla | No recibía el aviso y la pedía completa. |
| `_meta` borrado de la caché durante la escritura | Una lectura simultánea reponía la revisión anterior: cambios ajenos invisibles hasta la siguiente escritura en ese libro o 6 h. |
| `mch:idxrev:` no indicaba a qué índice correspondía | Un índice atrasado parecía vigente. |
| `preFilter` ocultaba el registro de origen de un acuerdo si era de otro curso | El acuerdo aparecía o no según cómo se pidiera. |
| Propiedades en memoria consultadas dentro del lock del cierre de año | No se veía un cierre iniciado por otra ejecución. |

### 5.6 Integración con `main` (30-12-2026)

Se integraron los PR #61, #62, #63, #65, #67 y #68. Versiones resultantes: `API_CORE` 0.17.1, `API_LIBRO` 0.10.1 y `API_MATERIAL` 0.7.1. Los tamaños de §5.2 y §5.3 son anteriores a esta integración.

- **Permisos:** las tablas nuevas (`cases`, `student_health`, `teacher_records`, `workshops`, `plan_history*`, `plan_expectations`, `material_reports`) conservan las reglas de `main`. `tests/unit/filtros_sync.test.ts` comprueba, por perfil y por tabla, que cada persona recibe lo mismo con y sin los filtros previos.
- **Filtros sin conectar:** `gas_app.ts` no pasaba `preFilter` ni `syncFilter` al router. En producción esa mejora no habría tenido efecto; ahora una prueba revisa que llegue toda la configuración de cada servicio.
- **`_meta` tras crear tablas nuevas:** al releerlo se vuelve a guardar en caché; si no, cada solicitud lo habría pedido de nuevo.
- **Precarga del ingreso:** convive con el margen de 30 s y queda guardada por tabla en el equipo.

**Para publicar:** primero las tres API y después la web. Esta rama no agrega tablas ni columnas; las que trae `main` sí requieren `bootstrapSpreadsheets()`, si aún no se ejecutó.

### 5.7 Verificación automatizada (después de integrar)

- `npm run check`: **97 archivos, 1.201 pruebas aprobadas**.
- Playwright E2E completo: **444 aprobadas, 4 omitidas, 0 fallidas**.
- Todo contra el simulador; falta medir en Apps Script con las planillas reales.
