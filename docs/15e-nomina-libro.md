# 15e · Nómina anual en Libro

Cómo usa Libro la matrícula anual ([15c](15c-contrato-matricula.md)). Los docentes no reciben `enrollments`: la fuente es la ficha `students` que deriva `API_CORE`.

## Criterio común (`apps/web/src/lib/pasoCurso.ts`)

| Función | Para qué |
| --- | --- |
| `enNomina(s, añoActivo)` | Lista diaria: activo, con curso y sin continuidad pendiente. |
| `fueraDeNomina(s, añoActivo)` | Motivo por el que no está: retirado, egresado, prematrícula, por confirmar o sin curso. |
| `cursoEnAnio(s, año, añoActivo)` | Curso de un año: historial, paso de curso, `matricula.curso_previo` y, si nada lo movió, el actual. |
| `estudiantesDelCurso` (`libroConsejo.ts`) | Nómina de un curso en un año. En años anteriores, quienes lo terminaron en él. |
| `estudiantesDe` (`libroTraspaso.ts`) | Igual, pero incluye a los retirados que conservan el curso, para contarlos. |
| `vigenteDesde(s)` | Ingreso o reincorporación: antes de esa fecha no se completa asistencia ni se exigen registros. |

Continuidad pendiente: la última marca de la ficha (`promoted_year` o `matricula.anio`) es anterior al año activo. Una ficha sin ninguna marca se considera vigente, porque no hay cómo distinguirla.

## Quién lo usa

| Área | Lista |
| --- | --- |
| Cursos, ficha de curso, Estudiantes, Inicio, Alertas, ventana de registro | `enNomina` |
| Asistencia (planilla, panel, control, carga, justificaciones, suspensiones) | `enNomina` en `areas/asistencia/comun.tsx` |
| Notas del docente, resultados, entrevistas, retiros, enfermería | `enNomina` en los datos de cada área |
| Cartas, certificados, informe al hogar, salidas, talleres y PIE | `enNomina` en `areas/cartas/comun.tsx` |
| Consejo, reuniones, sin reportes, informes y exportaciones | `estudiantesDelCurso` |
| Traspaso y riesgos | `estudiantesDe`; curso nuevo, `enNomina`; procedencia, `cursosDeOrigen` |
| Años anteriores en la ficha | `cursoDelAnio` y `archive.read` |

Los nombres en registros ya hechos se buscan en todas las fichas recibidas, para que lo histórico siga legible.

## Cambio de paralelo

- Los registros conservan su `course_id`; no se trasladan. El docente nuevo ve los de su curso y quienes trabajan con todo el colegio, todos.
- `API_LIBRO` comprueba en `DB_CORE` el curso vigente al crear un registro o asociarlo a otro estudiante (`backends/api-libro/src/nomina.ts`). Rige también para reemplazos y archivos. El autor puede seguir completando o cerrando lo que ya registró.
- Necesita `DB_CORE_ID` en las propiedades de `api-libro`; sin ella no se comprueba.
- La asistencia es un registro por estudiante y mes: el mes del cambio queda entero en el curso de origen.

## Límites conocidos

- Tras un cambio de paralelo, el autor de un registro antiguo puede editarlo, pero no agregarle un acuerdo nuevo: un acuerdo es un registro nuevo sobre un estudiante que ya no está en sus cursos. Lo agrega el docente actual o quien tiene acceso a todo el colegio.
- Quien aparece en `porConfirmar` y **no** repite sigue apareciendo en cada revisión: no hay dónde anotar «no repite». No impide activar ni hacer el paso de curso.
