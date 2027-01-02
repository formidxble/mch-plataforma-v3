# 15F · V3.1 · Guía de recuperación del cierre de año

Qué hacer si el cierre se interrumpe, cómo comprobar los tres servicios, cuándo se puede reabrir y cómo restaurar un respaldo sin tocar producción. Los comandos del día a día están en [`backends/README.md`](../backends/README.md#cierre-de-año).

No anote en este repositorio ni en incidencias nombres, RUN, identificadores de planillas o archivos ni contenido de registros. Los ejemplos de las pruebas son ficticios.

## 1. Interrupción del cierre

El cierre avanza en este orden en cada servicio: respaldo de cierre, libros del año nuevo, congelamiento, registro de la fecha y revisiones, y `ACTIVE_YEAR` al final. Repetirlo completa lo que falte.

| Lo que se ve | Qué significa | Qué hacer |
|---|---|---|
| «cerrándose ahora» o error `RATE_LIMIT` | Apps Script sigue trabajando, o la marca de un intento cortado aún no vence | Esperar hasta 7 minutos y «Revisar de nuevo» |
| «a medias» | Se creó o congeló parte de los libros; el año activo no cambió | «Completar cierre» |
| Un servicio cerrado y otros «por cerrar» | El cierre quedó a mitad entre servicios | «Completar cierre» |
| Mensaje «No se cambió nada» | Falló una revisión previa (carpeta de respaldos, propiedad o libro) | Corregir lo que indica el mensaje y repetir |

Durante una interrupción:

1. Pedir que nadie registre y no abrir las planillas.
2. Anotar la hora, el servicio y el mensaje.
3. «Revisar de nuevo» y actuar según la tabla. No crear ni borrar `CIERRE_EN_CURSO`, `CIERRE_RESPALDO` ni `ACTIVE_YEAR` para forzar un resultado.

Si el corte ocurre cuando los libros ya están congelados, ese servicio no admite escrituras del año hasta completar el cierre.

## 2. Diagnóstico conjunto

| Consulta | Quién | Qué informa |
|---|---|---|
| `admin.diagnostico` («Revisar de nuevo») | Administración | Año activo, libros abiertos o congelados, bitácoras, carpeta de respaldos y cierre en curso |
| `admin.checkReopen` («Comprobar si se puede reabrir») | Administración o `core.year_close` | Por servicio: `ok`, año activo, año que se reabriría, instante y día del cierre, motivos y revisión de cada libro |

Ninguna de las dos cambia datos, propiedades ni `_meta`. La plataforma junta las tres respuestas de `admin.checkReopen` (`verifyReopenServices`) y responde que no si falta alguna, si un servicio la rechaza o si no coinciden en el año o en el día del cierre.

Los tres servicios deben tener publicada una versión con `admin.checkReopen`; una anterior responde «Acción desconocida» y eso cuenta como no.

## 3. Reapertura, solo el mismo día de Santiago

Reabrir vuelve al año anterior lo que el cierre congeló. **No borra ni restaura datos.**

El día se calcula en `America/Santiago`. Un cierre completado a las 20:00 se puede reabrir hasta las 23:59 de ese día, aunque en UTC ya sea el siguiente; a las 00:00 ya no. Cuenta el día en que **se completó** el cierre en cada servicio: si se cortó un día y se completó otro, vale el segundo, y los tres tienen que haberse completado hoy.

### Motivos de rechazo

| Motivo | Qué hacer |
|---|---|
| No consta un cierre | Comprobar el año activo. Si el cierre está a medias, completarlo antes de comprobar otra vez |
| Sin fecha de cierre (versión anterior) u otro día | No se reabre. Ver la sección 4 |
| Cierre en curso | Esperar 7 minutos |
| Registros en los libros del año nuevo | No se reabre. Ver la sección 4 |
| Cambios en `DB_CORE` o `DB_MATERIAL` después del cierre | No se reabre, aunque el cambio parezca menor (un usuario, un curso, un material). Ver la sección 4 |
| Estudiantes con paso de curso al año nuevo | No se reabre. Deshacer el paso («Corregir» → «Deshacer») no lo habilita, porque también escribe en `DB_CORE`. Ver la sección 4 |
| Matrículas del año nuevo registradas o cambiadas después del cierre | No se reabre sin revisarlas. Las preparadas antes del cierre no lo impiden: siguen guardadas como matrículas del año siguiente |

### Procedimiento

1. Dirección autoriza la reapertura y se avisa que nadie registre.
2. Comprobar los tres servicios desde **Mantenimiento → Año, respaldo y plataforma**. Con cualquier motivo de rechazo, **no ejecutar `reabrirAnio` en ninguno**.
3. Con la cuenta institucional, ejecutar `reabrirAnio` en API_LIBRO, API_MATERIAL y API_CORE, uno tras otro y sin pausas. Cada ejecución repite sus comprobaciones.
4. La pantalla mostrará «cierre incompleto» hasta terminar el tercero. No presionar «Completar cierre».
5. Si uno se niega después de haber reabierto otro, completar el cierre desde la pantalla para que los tres vuelvan al año nuevo, y resolver el motivo antes de intentar de nuevo.
6. «Revisar de nuevo»: los tres deben mostrar el año anterior y sus libros abiertos. Recargar e ingresar otra vez.

La comprobación describe el momento en que se hizo. Una escritura posterior puede hacer que `reabrirAnio` se niegue en un servicio.

## 4. Cuando ya no se puede reabrir

1. Suspender las escrituras del flujo afectado y conservar la bitácora.
2. Identificar qué se escribió y en qué año (bitácora y `sync`).
3. Corregir desde la plataforma, con su trazabilidad. Un año cerrado se sigue consultando.
4. Si se sospecha pérdida o daño, restaurar en una copia aislada (sección 5), comparar y decidir qué conciliar. No sustituir producción sin revisión y autorización.

## 5. Respaldos y restauración aislada

### Qué trae un respaldo

Un JSON por servicio en `BACKUP_FOLDER_ID`, con todas las filas de sus libros, incluidas las eliminadas. No trae la bitácora (`DB_AUDIT`) ni el contenido de los archivos de Drive: solo sus identificadores. El archivo descargado desde «Año, respaldo y plataforma» es otro: solo contiene la dotación.

El respaldo contiene datos personales. Debe quedar en la carpeta restringida; no copiarlo al repositorio, a chats ni a equipos personales.

### Estado de las herramientas

`compareBackupSnapshot` y `restoreBackupIsolated` (`backends/shared/admin.ts`) son funciones del motor probadas con el simulador local. **No hay todavía un botón, una función del editor ni una acción de la API para ejecutarlas sobre Google.** Antes de depender de ellas en una contingencia hay que agregar ese punto de entrada y ensayarlo en planillas de prueba. Ensayo local, con datos ficticios:

```bash
npx vitest run tests/unit/cierre_anio.test.ts
```

### Comparación previa

`compareBackupSnapshot(libro, respaldo.books[clave])` no escribe. Por tabla informa:

- `snapshot` y `current`: registros vigentes; `snapshotDeleted`: eliminados que trae el respaldo.
- `missing`: vigentes en el respaldo y no en el libro.
- `extra`: vigentes en el libro y no en el respaldo.
- `modified`: distinto `rev`. `sameContent: true` indica que solo cambió la revisión, como ocurre después de restaurar.

Además lista `orphans` (un `student_id` o `course_id` que no está en el respaldo). Las fichas y los cursos están en `DB_CORE`: para comprobar un libro del Libro, agregue las pestañas `students` y `courses` del respaldo de API_CORE. Si faltan, el campo aparece en `notChecked`, que no significa que esté bien.

### Restauración

1. Crear una planilla aislada y aprovisionarla con el mismo esquema. Nunca usar los identificadores de las propiedades de producción: la función no puede distinguirlos.
2. `restoreBackupIsolated(libroDestino, respaldo, { userId, drive })`. Exige un destino sin uso. Escribe por el motor, en lotes de hasta 500; cada registro recibe una revisión, autor y fecha nuevos, y los eliminados quedan eliminados.
3. Si se corta, repetir con `onlyMissing: true`.

Con `onlyMissing: true` solo agrega los registros vigentes del respaldo cuyo id no existe en el destino; no reemplaza ni revive ninguno, ni recrea las bajas.

| Informe | Significado |
|---|---|
| `restored` | Se incorporaron |
| `skipped` | Ya estaban (vigentes o eliminados) o eran bajas que no había que recuperar |
| `conflicts` | El destino difiere, la tabla no existe o la fila del respaldo no se puede leer |
| `missingFiles` | Adjunto en la papelera, inaccesible o sin respuesta de Drive |
| `checkedFiles` | Archivos distintos comprobados. `0` sin `drive` significa que no se comprobó nada |

`drive` debe ser la cuenta que necesitará abrir los archivos. La comprobación cubre que existan y no estén en la papelera; no valida su contenido ni quién más puede abrirlos.

## 6. Constancia del ensayo

Registrar sin datos personales: fecha, versión publicada, quién lo hizo (por cargo), falla simulada, resultado del diagnóstico, conteos de la comparación, cantidad de conflictos y de archivos no disponibles, tiempo de recuperación y decisión.
