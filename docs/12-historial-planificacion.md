# 12 · Historial de planificaciones, cronograma anual y reporte de brechas

Incorpora a Clases y Material las planificaciones de años anteriores (2025: Drive; 2026: Drive + plataforma de
planificación anterior), el cronograma anual y el reporte de qué faltó por planificar.

## 1. Modelo de planificación del colegio

Se dedujo de los archivos. Cada **nivel + asignatura** debe tener en el año:

1. **Un cronograma anual**: qué OA se trabaja en qué meses (marzo a diciembre), o qué unidades en qué meses.
2. **La planificación de cada unidad** (unidad 0 o diagnóstica opcional, más las unidades del programa, normalmente 4):
   objetivos/OA, habilidad, contenidos, indicadores, tiempo en sesiones, recursos e instrumento de evaluación.
   Encabezado: asignatura, docente(s), nivel, aprendizaje transversal y vinculación con el medio ambiente.
3. **Cierre de OA** (sesiones reales y nivel de logro): se completa después; no se exige.

Educación parvularia (NT1, NT2) planifica por **mes** (marzo a diciembre), no por unidad.

La planificación es por nivel: una sirve a todas las letras, salvo que indique letras.

## 2. Tablas (`DB_MATERIAL`)

### `plan_history` (`plh_`): índice liviano, se sincroniza

Columnas índice: `anio`, `curso`, `asignatura`, `unidad`, `tipo`, `origen`, `estado`.

| Campo | Valor |
| --- | --- |
| `curso` | id del catálogo (`1b`…`8b`, `1m`…`4m`, `hc` electivos de 3° y 4°) o `nt1`, `nt2` |
| `asignatura` | id del catálogo o propio (`religion`, `interculturalidad`, `geometria`, `parvularia`…) |
| `unidad` | `"0"`…`"9"`; vacío en cronogramas; `"mes-03"`…`"mes-12"` en parvularia |
| `tipo` | `unidad`, `cronograma`, `mensual`, `otro` |
| `origen` | `drive`, `plataforma` |
| `estado` | `completa`, `parcial`, `vacia` (plantilla sin llenar) |

Payload: `titulo`, `asignatura_nombre`, `letras[]`, `docentes[]` (nombres), `oas[]` (ids del catálogo), `oa_codigos[]`
(como se escribieron), `resumen` (≤ 400), `inicio`, `termino` (AAAA-MM-DD o vacío), `sesiones_previstas` (número o null),
`sesiones_escritas` (número), `evaluaciones` (número), `faltas[]` (textos cortos), `aprobacion` (texto o vacío),
`archivos[]` (`{nombre, drive_id, tipo}`), `cronograma[]` (`{oa, texto, meses[3..12], sesiones}`; solo tipo `cronograma`),
`detalle_ids[]` (ids de `plan_history_detail`).

### `plan_history_detail` (`phd_`): contenido, **no** se sincroniza

Columnas índice: `anio`. Payload: `transversal`, `medio_ambiente`, `notas`,
`filas[]` (`{objetivo, habilidad, contenidos, indicadores, tiempo, recursos, evaluacion, actividades, sesiones_reales, nivel_logro}`),
`clases[]` (`{n, objetivo, contenido, actividad, indicador, habilidad, recursos, instrumento, oa, evaluacion, realizada}`).
Una planificación larga se reparte en varios detalles (se concatenan `filas` y `clases` en el orden de `detalle_ids`).
Dos planificaciones iguales comparten detalle.

### `plan_expectations` (`pxp_`): qué se debía planificar

Columnas índice: `anio`, `curso`, `asignatura`. Payload: `asignatura_nombre`, `letras[]`, `docentes[]`, `es_electivo`,
`cronograma` (bool), `unidades[]` (`{unidad, nombre, oas[]}`; en parvularia, `mes-03`…`mes-12`), `fuente` (de dónde se dedujo).

## 3. Permisos

- `plan_history`: `material.view`. Quien no es UTP/admin (`material.relocate`) no recibe `faltas` ni `aprobacion`, ni los
  registros `vacia`.
- `plan_history_detail`: nunca por `sync`; solo con la acción `planHistory.detail`, si el registro es visible.
- `plan_expectations`: solo UTP/admin.
- Las tres son de solo lectura (`mutate` rechazado incluso a UTP). Se cargan con `admin.importBatch` (`material.relocate`).

### `planHistory.detail`

`{ id: "plh_…" }` → `{ ok: true, data: { id, transversal, medio_ambiente, notas, filas[], clases[] } }`.

## 4. Reporte de brechas

Para cada `plan_expectations`, contra los `plan_history` del mismo `anio + curso + asignatura`:

- cada unidad exigida: `completa` si hay al menos una completa; si no, `parcial` si hay una parcial; si no, `falta`;
- letras: un plan sin `letras` sirve a todo el nivel. Si la expectativa pide varias letras y los planes son de letras
  específicas, solo queda `completa` cuando todas tienen uno completo; si falta alguna, `parcial` con las letras faltantes.
  Los electivos van sin letras (un grupo que mezcla cursos);
- cronograma: igual, con los registros `cronograma`;
- OA: los de `unidades[].oas` que no aparecen en ningún plan ni cronograma no vacío (solo si la asignatura tiene OA);
- avance = (completas + 0,5 × parciales) / exigidos, contando el cronograma como un exigido más.

Criterio de estado al convertir: `completa` = objetivo u OA, contenidos, indicadores y al menos una evaluación (en la plataforma 2026,
60 % de las clases con contenido propio, o los campos generales de la unidad más una evaluación); `vacia` = plantilla sin llenar. El
cronograma es `completa` con al menos 80 % de sus filas con mes y ambos semestres. Un plan semestral se registra en las dos unidades que
cubre; en párvulos, Educación Parvularia e Inglés se exigen por mes.

La unidad 0 y los planes sin expectativa se muestran, pero no suman ni restan.

## 5. Privacidad

No se cargan nombres de estudiantes, RUN ni diagnósticos: las hojas que no son planificación (listas, evaluaciones
pendientes) se descartan. Los datos reales viven solo en `datos/`, ignorada por Git.
