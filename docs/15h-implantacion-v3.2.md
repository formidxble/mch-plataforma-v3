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

La web va al final. Las API nuevas atienden a la web actual durante la ventana; la web nueva no funciona con las API anteriores. Hacerlo fuera del horario de clases y sin nadie registrando.

| # | Paso | Quién | Listo cuando |
|---|---|---|---|
| 1 | `npm run check` y E2E sobre todos los PR juntos; revisión final | Desarrollo | Todo aprobado |
| 2 | Comprobar lo previo (sección 2.1) y respaldar los tres servicios en **Mantenimiento → Estado de la plataforma** | Administración | Tres «Respaldado» con la hora del día |
| 3 | Compilar y subir el código a los tres proyectos desde la misma copia probada (`npm run push:gas`). Lo publicado no cambia | Desarrollo | Lo descargado con `clasp pull` **en otra carpeta** es igual a lo compilado |
| 4 | En el editor de `api-core`, ejecutar `bootstrapSpreadsheets` | Cuenta institucional | `DB_CORE` informa las 4 pestañas en `addedSheets`, y todos los libros `drift: []` y `created: false` |
| 5 | Publicar «Nueva versión» de `api-core`, luego `api-libro` y `api-material` | Cuenta institucional | `health` responde 0.21.0, 0.12.0 y 0.8.0 |
| 6 | Fusionar todo en `main` **con una sola actualización** | Desarrollo | CI y «Publicar frontend» terminan bien |
| 7 | Ajustar perfiles y renovar sesiones (sección 2.2) | Administración | Cada perfil ve lo que le corresponde |
| 8 | Prueba corta (sección 3) | Administración e Inspectoría | Todo conforme |

**Una sola actualización de `main`.** Cada fusión que toca la web la publica, sin esperar al CI. Fusionar los PR de a uno dejaría versiones intermedias a la vista. Se fusiona la rama que los reúne, ya probada.

**No publicar con `clasp deploy`:** la aplicación pasaría a ejecutarse con la cuenta de desarrollo y perdería el acceso a los libros.

**La tarea diaria de las 03:00 usa el código subido, no el publicado.** No dejar pasar la noche entre los pasos 3 y 5.

**Si el paso 4 informa otra cosa, no seguir.**

- `created: true`: faltaba una propiedad y se creó un libro vacío, que ya quedó anotado en ella. No borrarlo ni publicar: anotar cuál fue, recuperar el identificador del libro verdadero y corregir la propiedad antes de repetir.
- `drift`: una pestaña no coincide con el esquema. No corregirla a mano.

### 2.1 Antes de empezar

- Los tres servicios responden en «Revisar de nuevo», con el mismo año activo y sin avisos nuevos. Anotar el año y el total de estudiantes.
- En `api-core` existen `DB_CORE_ID`, `DB_GESTION_<año activo>_ID` y `DB_AUDIT_<año activo>_ID`. La bitácora debe ser la del año activo: si solo existe la de otro año, el paso 4 crea una nueva.
- En `api-libro` y `api-material` existe `DB_CORE_ID`, igual a la de `api-core`. Sin ella, el Libro no comprueba el curso vigente ni si la cuenta sigue activa.
- En `api-core` **no** existe `PREMATRICULA_FAMILIAR_ANIO`.
- Anotar qué versión tiene publicada cada API. El 02-01-2027 eran 22, 16 y 11.

### 2.2 Perfiles y sesiones

El perfil «Secretaría» es nuevo: hoy nadie lo tiene. Cerrar la sesión no lo asigna.

1. **Secretaría:** editar a la persona, elegir el perfil «Secretaría», quitar los permisos adicionales que no correspondan y presionar **«Guardar»**.
2. **Inspectoría:** comprobar que su perfil sea el de Inspectoría (paradocente) y que no tenga permisos quitados de matrícula.
3. Volver a abrir a cada persona de Secretaría, Inspectoría y UTP, y presionar **«Revocar sesiones»**. Hacerlo **después** de guardar: ese botón no guarda los cambios del formulario.
4. Pedirles que recarguen la página e ingresen de nuevo. Sin eso, los permisos anteriores duran hasta 6 horas.

## 3. Prueba corta

Sin crear matrículas de prueba en producción.

- **Administración:** «Revisar de nuevo» muestra los tres servicios sin avisos nuevos, con el mismo año activo y el mismo total de estudiantes.
- **Inspectoría:** ve «Matrícula» y puede abrir una ficha; no ve la activación del año; la asistencia funciona como antes.
- **Secretaría:** consulta la matrícula y no puede editarla.
- **Docente:** «Mi día», sus cursos y un registro real del Libro se guardan. No ve «Matrícula».
- **UTP:** consulta la matrícula; planificación y material abren como antes.
- **Sin sesión:** `#/prematricula` no permite abrir un formulario.

## 4. Volver atrás

Volver atrás no borra datos, pero **deja de ser simple cuando alguien ya usó la matrícula o el perfil «Secretaría»**. Por eso la prueba corta va antes de empezar a matricular.

**Antes de registrar la primera matrícula**

| Falla | Acción |
|---|---|
| Antes del paso 5 | Volver a subir el código anterior. Las pestañas nuevas pueden quedarse vacías |
| Una API nueva falla antes de fusionar | En «Gestionar implementaciones», elegir la versión anotada en 2.1, y volver a subir el código anterior por la tarea diaria |
| La web falla | Revertir la fusión en `main`; las API nuevas pueden seguir publicadas |
| Web y API | Primero la web; cuando esté publicada, las API |

Antes de devolver `api-core` a la versión anterior, devolver a las personas de Secretaría su perfil previo: esa versión no conoce el perfil nuevo y no las deja ingresar.

**Después de registrar matrículas**

No devolver `api-core` ni la web: la versión anterior cuenta como activos a los estudiantes en prematrícula. Suspender las cargas y los cambios de matrícula, y corregir con una versión nueva. Nunca borrar las pestañas ni restaurar un respaldo sobre producción.

## 5. Lo que queda para después

- **Matrícula 2027:** Inspectoría registra, Administración concilia la planilla (Inspectoría no tiene permiso de carga masiva) y después revisa y activa. Es un paso aparte, con respaldo propio.
- **Prematrícula familiar:** apagada hasta definir cómo se acredita el apoderado (D-06, `15g`). No crear `PREMATRICULA_FAMILIAR_ANIO`.
- **Retirados a fines de diciembre:** falta decidir si cuentan como año terminado.
- **Revisar antes de activar un año.** Estos casos no los resuelve el sistema solo:
  - Quien pasa de nivel sin constancia del año anterior se anota como promovido. Conviene contrastar con las actas.
  - Si después de activar se cambia el nivel de una matrícula, la anotación del año anterior se corrige en «Paso de curso».
  - Una matrícula formalizada sin letra no mueve al estudiante hasta que se le asigna curso.
- **Corregir antes de conciliar o activar 2027.** Hallazgos de la revisión final; ninguno ocurre al publicar:
  - La conciliación de un año futuro puede cambiar desde hoy al apoderado titular o suplente sin la confirmación que pide la ficha.
  - La nómina SIGE puede reemplazar la fecha de ingreso de una matrícula formalizada. Mientras tanto, no marcar esos cambios.
  - Quien tiene carga masiva sin lectura de matrícula puede cambiar el curso de una ficha con matrícula anual. No dar ese permiso por separado.
  - La pantalla de Matrícula no anuncia los retiros pendientes al activar. Usar **Mantenimiento**, que sí los muestra.
  - Corregir una matrícula ya retirada, antes de activar, puede dejar activo al estudiante.
  - La confirmación de que repite no detecta todos los cambios posteriores a la vista previa.
- **Escritura interrumpida dos veces seguidas.** Si falla el guardado de un alta y también su limpieza, el Libro puede mostrar esa ficha hasta la siguiente escritura de matrícula.
- **Docente con dos paralelos.** El Libro comprueba que el estudiante esté en alguno de sus cursos, no que el registro lleve exactamente el curso vigente.
