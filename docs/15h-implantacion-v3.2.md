# 15h · Plan de implantación de V3.1 a V3.2

Publica de una vez los PR #66, #78, #79, #80, #82, #83 y #84. Son una sola entrega: la web nueva necesita las API y las tablas nuevas.

## 1. Qué se publica

| Parte | Antes | Después | Cambio |
|---|---|---|---|
| `api-core` | 0.19.0 | **0.21.0** | Matrícula anual, permisos de Inspectoría y Secretaría, prematrícula apagada, control de reapertura |
| `api-libro` | 0.11.0 | **0.12.0** | Comprueba el curso vigente al crear registros, control de reapertura |
| `api-material` | 0.7.1 | **0.8.0** | Control de reapertura y núcleo común al día |
| `DB_CORE` | — | 4 pestañas nuevas | `enrollments`, `enrollment_forms`, `enrollment_invites`, `enrollment_declarations` |
| Web | `main` actual | Fusión de los PR | Se publica sola al fusionar en `main` |

Publicar **no** activa matrículas, no cambia el año, no mueve estudiantes y no abre la prematrícula familiar.

## 2. Orden

La web va al final. Las API nuevas deben atender a la web actual durante la ventana; la web nueva no funciona con las API anteriores.

| # | Paso | Quién | Listo cuando |
|---|---|---|---|
| 1 | `npm run check` y E2E sobre todos los PR juntos; revisión final | Desarrollo | Todo aprobado |
| 2 | Respaldar los tres servicios en **Mantenimiento → Estado de la plataforma** | Administración | Tres «Respaldado» con la hora del día |
| 3 | Subir el código a los tres proyectos (`clasp push`). Lo publicado no cambia | Desarrollo | El código subido coincide con el compilado |
| 4 | En el editor de `api-core`, ejecutar `bootstrapSpreadsheets` | Cuenta institucional | `DB_CORE` informa las 4 pestañas en `addedSheets`, y todos los libros `drift: []` y `created: false` |
| 5 | Publicar «Nueva versión» de `api-core`, luego `api-libro` y `api-material` | Cuenta institucional | `health` responde 0.21.0, 0.12.0 y 0.8.0 |
| 6 | Fusionar los PR en `main` | Desarrollo | CI y «Publicar frontend» terminan bien |
| 7 | Cerrar las sesiones del personal de Inspectoría y Secretaría (Usuarios → editar a la persona → «Revocar sesiones») | Administración | Vuelven a ingresar con sus permisos nuevos |
| 8 | Prueba corta (sección 3) | Administración e Inspectoría | Todo conforme |

**No publicar con `clasp deploy`:** la aplicación pasaría a ejecutarse con la cuenta de desarrollo y perdería el acceso a los libros.

**Si el paso 4 informa otra cosa:** no seguir. `created: true` indica que falta una propiedad y se creó un libro vacío; `drift` indica que una pestaña no coincide con el esquema.

Hacerlo fuera del horario de clases. Entre los pasos 2 y 6, evitar cargas masivas.

## 3. Prueba corta

Sin crear matrículas de prueba en producción.

- **Administración:** «Revisar de nuevo» muestra los tres servicios sin avisos nuevos y el mismo año activo que antes. El total de estudiantes no cambió.
- **Inspectoría:** ve «Matrícula» y puede abrir una ficha; no ve la activación del año; la asistencia funciona como antes.
- **Secretaría:** consulta la matrícula y no puede editarla.
- **Docente:** «Mi día», sus cursos y un registro real del Libro se guardan. No ve «Matrícula».
- **UTP:** consulta la matrícula; planificación y material abren como antes.
- **Sin sesión:** `#/prematricula` no permite abrir un formulario.

## 4. Volver atrás

| Falla | Acción |
|---|---|
| Antes del paso 5 | Nada que revertir: las pestañas nuevas pueden quedarse vacías |
| Una API nueva falla antes de fusionar | En «Gestionar implementaciones», elegir la versión anterior: `api-core` 22, `api-libro` 16, `api-material` 11 |
| La web falla | Revertir la fusión en `main`; las API nuevas pueden seguir publicadas |
| Web y API | Primero la web; cuando esté publicada, las API |

Volver atrás no borra datos. Si ya se registraron matrículas, quedan guardadas pero la versión anterior no las muestra. No borrar las pestañas ni restaurar un respaldo sobre producción.

## 5. Lo que queda para después

- **Matrícula 2027:** Inspectoría registra o concilia, y Administración revisa y activa. Es un paso aparte, con respaldo propio.
- **Prematrícula familiar:** apagada hasta definir cómo se acredita el apoderado (D-06, `15g`). No crear `PREMATRICULA_FAMILIAR_ANIO`.
- **Retirados a fines de diciembre:** falta decidir si cuentan como año terminado.
