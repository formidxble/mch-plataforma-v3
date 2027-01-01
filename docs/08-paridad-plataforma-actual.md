# 08 · Paridad con la plataforma actual

Comparación entre la plataforma que el colegio usa hoy (`plataforma.colegiomarinadechile.cl`) y `mch-plataforma`. Sirve para decidir el orden de trabajo antes del corte.

- **Sin copiar código:** el inventario se hizo mirando módulos, pantallas y la marca de la plataforma actual. Todo se reescribe desde cero según `docs/` y `schemas/`.
- **Datos públicos:** los catálogos del MINEDUC (OA, ejes, estándares SIMCE) pueden importarse como datos.

Ver la [revisión del 25 de diciembre de 2026](10-revision-paridad.md) para distinguir la cobertura local de la validación en producción.

Leyenda: ✅ existe · 🟡 parcial · ❌ falta.

## 1. Diseño y marca

La plataforma actual tiene una marca común definida en una sola hoja de variables. La plataforma nueva hoy usa una paleta parecida, pero no la misma: barra lateral, radio de 10 px y letra de 15 px.

| Elemento | Plataforma actual | `mch-plataforma` hoy |
|---|---|---|
| Navegación | Barra superior con pestañas por aplicación (Gestión · Material · Libro de Clases) y línea dorada bajo la barra | Barra lateral fija de 236 px |
| Colores | Azul marino `#1e3a68` / `#2d4f85` / `#152b4f`; dorado `#eab308` solo como acento; fondo `#f8fafc` | Azul `#204070`, sin dorado |
| Tarjetas | Blancas, borde fino `#e5e9f0`, radio 14 px, sombra mínima | Radio 10 px |
| Controles | 36 px de alto (40 px en celular), radio 9 px, foco con halo azul | Tamaños por defecto |
| Letra | Fuente del sistema, 14 px (13 px secundaria) | Fuente del sistema, 15 px |
| Estados | Fondo suave + texto + borde (ok, aviso, error, info) | Solo color de texto |
| App instalable | Manifiesto, íconos y color de tema `#152b4f` | ❌ |

**Hecho (ramas `feat/marca-navegacion` y `feat/estetica-anterior`):** la plataforma nueva debe verse igual que la actual; solo cambia la velocidad.
- Variables de marca con esos valores.
- Barra superior azul marino de 46 px: escudo, «Colegio Marina de Chile» y la etiqueta «v3» (también en el ingreso y en la pestaña del navegador), pestañas por aplicación (Actividades · Libro de Clases · Clases y Material), primer nombre y primer apellido del usuario y «Salir». Mantenimiento se abre solo desde el pie del menú de Actividades, en el perfil UTP (pedido del 27-12-2026).
  - **Cambio del 31-12-2026 (pedido del usuario):** en el computador ya no hay barra superior. El menú lateral reúne escudo y versión, «Buscar sección» (también ⌘K o Ctrl+K), el selector Actividades · Libro · Material, las secciones y, al pie, la cuenta con «Salir». El docente, con su menú corto, no ve el selector. Hasta 900 px de ancho se mantiene la barra con el botón de menú.
  - **Cambio del 01-01-2027 (pedido del usuario):** el aviso del año («2027 todavía no tiene libro», «2026 está cerrado») ya no va bajo el título de cada página: es una alerta al pie del menú lateral, sobre el nombre de la persona (`ui/PieMenu.tsx`). Con el menú contraído queda el icono; en el celular está dentro del menú, cuyo botón muestra un punto. En la página solo quedan «Cargando datos de…» y los errores con «Reintentar».
- Menú lateral azul de 248 px por aplicación (Actividades, Clases y Material, Libro de Clases, Mantenimiento):
  - borde dorado de 3 px;
  - encabezado con escudo, título y subtítulo;
  - secciones en mayúsculas e ítems de 12,5 px con barra dorada en el activo;
  - tarjeta inferior con año escolar, perfil y acceso a Mantenimiento;
  - se puede contraer a 60 px.
- Libro de Clases con el menú lateral de la versión v2 publicada (rama `feat/paridad-libro`):
  - el menú solo navega: «Nuevo registro» está en cada página (Seguimiento del Libro, curso y estudiante), no en el menú;
  - al pie, «UTP | Docente» como en Actividades: muestra el Libro con el menú, los cursos y los permisos de un docente elegido en «Ver como», sin guardar nada. Aplica a la copia local las políticas de lectura del servidor (`lib/verComo.ts`); solo para quien ve todo el Libro;
  - «Cursos» de un docente: Jefatura, Clases por ciclo (según el horario) y el resto del nivel si el curso rinde Simce (4°, 6° y 8° Básico, 2° Medio). Las fichas del resto del nivel se abren en solo lectura: el servidor las suma al ingresar (`readCourses`, `backends/shared/niveles.ts`; requiere API_CORE 0.19.0 y API_LIBRO 0.11.0) y no entran en sus listas, alertas ni formularios;
  - «Estudiantes» no lista a nadie sin buscar, salvo la jefatura de quien mira, y no muestra el RUN; «Acuerdos» es una vista de «Seguimiento del Libro»;
  - «Entrevistas»: «+ Agendar», «+ Registrar» e «Imprimir» (agenda o ficha en blanco); metas y correos se editan en «Plantillas y configuración»;
  - secciones «Principal» (Inicio y pendientes, Cursos, Estudiantes) y «Más herramientas» (Registrar, Alertas y agenda, Acuerdos);
  - pie «Libro de Clases · v3» con el nombre y el perfil del usuario.
- Color por ciclo en todos los horarios y calendarios (`lib/secciones.ts`): primer ciclo celeste, segundo amarillo, media naranjo y varios ciclos azul; PIE rosado, externas y horas no lectivas gris, talleres verde. Aplica en Semana, Calendario, Horarios, Mi semana, Espacios, Evaluaciones, Cronograma, Entrevistas y los horarios de Mantenimiento.
- Encabezado de página único (`ui/Encabezado.tsx`), tomado del de «Hoy»: título, tiempo al lado, línea de apoyo y acciones blancas a la derecha, sobre un fondo celeste suave. Ninguna pantalla define el suyo.
- Botones, campos, tarjetas, tablas, avisos, pestañas segmentadas e indicadores de color (`.stats`/`.stat`).
- Menú móvil con selector de aplicación.
- Escudo e íconos del sitio colegiomarinadechile.cl en `apps/web/public/`: `escudo.png`, `favicon-32.png`, `apple-touch-icon.png` e `icon-192.png`. El color de tema es `#152b4f`.

Pendiente: el manifiesto para instalarla como app.

## 2. Libro de Clases (antes «Trayectoria Escolar»)

Es el módulo más grande de la plataforma actual: unas 80 piezas.

| Función actual | Estado | Nota |
|---|---|---|
| Inicio y pendientes, buscador de estudiantes | ✅ | «Hola, <nombre>», Pendientes (acuerdos propios, con vencidos), Registros (30 días), Registro rápido (Entrevista, Anotación positiva, Anotación negativa, Atraso, Observación), bandeja de pendientes con «Marcar como cumplido» y «Sus últimos registros». «Estudiantes»: búsqueda por nombre o RUN y filtro por curso. El panel con indicadores y alertas sigue en «Alertas y agenda» |
| Modal «Nuevo registro» | ✅ | Tipos de la versión anterior por grupo, montados sobre `student_events` y la asistencia mensual (atraso, inasistencia y justificación se guardan en el día de cada estudiante); hasta 8 estudiantes (60 en asistencia, con «Curso completo»), acuerdos con responsable y plazo, «Adjuntar archivo» (va a Drive con `files.upload`; en `evidences` solo queda el id del archivo, con la confidencialidad, el área y los destinatarios del registro), «Marcar para seguimiento» (`flags.requiere_seguimiento`, listado en «Alertas y agenda») y «Registro sensible» (solo mi área, que es donde se elige el área si el perfil tiene varias, o reservado). El protocolo siempre es reservado. Lógica en `lib/libroRegistro.ts`, probada contra la política del simulador |
| Editar, anular y cumplir | ✅ | Editar y anular (con motivo; queda `status: 'anulado'` y se ven con «Ver anulados») solo para el autor o `libro.edit_fichas`, nunca sobre registros reservados. Sin cambios en el backend |
| Cursos y ficha de curso | ✅ | Tarjetas con estudiantes y profesor jefe; tabla con A+ / A− / Atr. / Ina. / Ent., «Pasar inasistencias» y «Registrar atrasos» (solo `libro.attendance_edit`) y «Últimos registros del curso». Pestañas extra para conservar asistencia, paneo, acuerdos y documentos |
| Ficha del estudiante | ✅ | Resumen, Registros, Apoyos, Documentos, Asistencia, Notas, Ficha, Entrevistas, Reuniones y consejo, Resultados y Años anteriores |
| Registro rápido por lista | ✅ | «Registrar → Registro rápido» y «Nuevo registro» para varios estudiantes |
| Asistencia: mensual, rápida, panel, justificada, control | ✅ | `/libro/asistencia`: Panel (porcentaje real y con justificados), Planilla del mes y Justificaciones; «Suspensiones» es un botón que abre su lista. El control (días sin tomar, calendario de clases y cargas desde Excel) es la segunda vista de «Hoy» en gestión (`/control-asistencia`); Convivencia e inspectoría lo abren con el botón «Control» de Asistencia. Los días de clases tienen una sola fuente, ese control |
| Enfermería y seguro escolar | ✅ | Vista de «Retiros, salidas y enfermería», junto a Retiros y Salidas pedagógicas. `/libro/enfermeria`: atenciones, accidentes con declaración completada, en blanco o firmada, y estadísticas |
| Entrevistas | ✅ | `/libro/entrevistas`: agenda, registro, profesores jefes, firmadas, conteo en papel, metas, correos (borrador que envía la persona) y solicitud de acceso a lo reservado |
| Cartas y plantillas | ✅ | Sección «Cartas» de Entrevistas (`/libro/entrevistas/cartas`), con plantillas editables y «Firmada en papel». Sin Word: impresión o PDF. Subir actas firmadas se retiró porque no se requiere (01-01-2027); las ya guardadas siguen a la vista. Los certificados están en Imprimir y reportes (`/libro/informes/certificados`) |
| Acuerdos y alertas | ✅ | Aviso al entrar, marcado rápido e historial |
| Reuniones y consejo de promoción | ✅ | `/libro/reuniones` y `/libro/consejo` (Decreto 67), con PIN, cierre en el servidor y acta. Los repitentes se marcan ahí o se acuerdan en consejo, y «Paso de curso» los propone |
| Planes de Acompañamiento (antes PIE y planes) | ✅ | Monitoreo (`/libro/planes`: por curso y revisión), PIE (`/libro/pie`), Convivencia (`/libro/convivencia`, con los casos) y UTP (`/libro/utp`): PAI, PACI, Decreto 67, apoyo, convivencia y de curso, con aprobación, seguimiento y versiones de documentos |
| Traspaso de curso y cierre de ciclo | ✅ | `/libro/traspaso`: secciones con responsable y plazo, curso nuevo, 4° medio, conclusión con IA opcional |
| Riesgos por curso, resumen y cursos sin reportes | ✅ | `/libro/riesgos` y `/libro/sin-reportes` |
| Resultados: DIA, condiciones, dominio lector y prebásica | ✅ | `/libro/resultados`, con importador de Excel o CSV |
| Reportes, presentaciones y exportaciones | ✅ | `/libro/informes`: 17 informes (PDF y Excel) y 5 presentaciones (pantalla, PDF y PowerPoint) |
| Historial por funcionario y Mis acciones | ✅ | `/libro/informes` y `/libro/mis-acciones` |
| Cargas masivas y SIGE | 🟡 | `/libro/cargas`. Falta confirmar el formato exacto que acepta el SIGE para la exportación |

No se reimplementaron, a propósito: lectura automática de documentos escaneados (OCR), lectura directa de PDF (se pega el texto), edición de Word dentro de la plataforma y lectura de colores o negritas de Excel.

## 3. Gestión (actividades, personal y espacios)

| Función actual | Estado | Nota |
|---|---|---|
| Actividades del día y semana con PDF | ✅ | «Parte diario» (ausencias y coberturas, cursos sin clases, actividades, talleres y cumpleaños; imprimir o copiar texto) y «Hoja semanal» en carta apaisada con el formato del colegio |
| Semana | ✅ | Encabezado de Hoy con la semana junto al título y solo tres acciones: «Actividad», «Orden» y «Generar PDF». Ausencias por día, información y cumpleaños, estudiantes, funcionarios (reuniones fijas agrupadas por tipo) y talleres y reforzamientos (`weekly_matrix` y actividades de la sección Talleres). Arrastrar para mover de día; tocar una tarjeta para editarla (el cumpleaños también, en `core.users`). Cada línea de una reunión fija, taller o reforzamiento abre «Quitar solo esta semana» (`excluded_dates`). Se retiraron a pedido del colegio el modo edición, el «Boletín del viernes» y el botón de cumpleaños |
| Calendario mensual | ✅ | «Calendario» (`/calendario`): hitos del mes (`monthly`), píldoras de meses con su cantidad, filtros por sección, «Ver rutina», etiquetas de semana lectiva arrastrar un evento para cambiarlo de día (`expectedRev`) y «Unir repetidos (N)» junto a los filtros, que aparece solo si hay repetidos: hitos del mensual que también están como actividad de la semana el mismo día; al unirlos queda el hito con la hora y el detalle semanal. Acciones del encabezado: «Evento» e «Imprimir PDF» (el mes en una hoja carta apaisada, con membrete y leyenda) |
| Formulario de actividad | ✅ | El mismo en Hoy, Semana y Calendario: cinco secciones (Información, Estudiantes, Colegio, Externa y Talleres), casillas de dónde aparece (Semana, Mes, Web y TV), ciclo en Estudiantes (se marca solo según el texto y define el color), detalle por líneas y subsecciones, «Horarios de los cursos», «Duplicar +7 días» y el aviso «Cosas por resolver»: lugar ocupado (otra actividad, actividad fija, clase o reserva a la misma hora) y curso con evaluación ese día (calendario de evaluaciones, si el perfil lo ve, o una prueba del calendario) |
| Cursos sin clases | ✅ | Pantalla de gestión con validación en el servidor (`/sin-clases`, fuera del menú como en la publicada; se abre desde Hoy); se muestran en Hoy, Semana, el parte diario y la hoja semanal |
| Ausencias, permisos y reemplazos | ✅ | Formulario «Registrar ausencia» igual al publicado (persona de la nómina o nombre libre en `absences.name`, motivo, tramo día completo/mañana/tarde/por horas, días corridos, observación y aviso de bloques sin docente); conserva `jornada`, `replacement_mode`, `block_coverages` y `course_rules`. Ficha de la ausencia con reemplazo para todo el período (por bloques en Hoy, una persona o sin reemplazo). «Generar 08:00» abre el parte diario en una ventana: copiar la tabla o la imagen, descargarla, WhatsApp o Gmail |
| Permisos administrativos | ✅ | `/permisos-adm` («Ausencias»), con dos botones, «Registrar licencia» y «Registrar perm. administrativo», y filtros a la vista por tipo, ciclo, estamento y más de 4 días administrativos en el año, que valen también para los conteos: calendario lun–vie del mes, solicitudes por resolver (`leave.resolve`), permisos vigentes y próximos y días administrativos del año por funcionario (completos, medios, total, fechas y «Total colegio»), con toda la nómina activa aunque tenga 0 (igual en Licencias, solo si se consultó el libro de ese año; si no existe, dice «No hay datos de…»). El nombre del mes vuelve al mes actual. En el celular el calendario es una agenda vertical. Con el perfil Docente la misma entrada abre la solicitud con material por bloque. `/permisos` queda como alias |
| Licencias médicas | ✅ | `/licencias`: calendario con «Solo licencias médicas / Incluir otras ausencias», licencias del mes con reemplazos y estado, vigentes y próximas («en curso») y días de licencia del año (corridos y hábiles) de toda la nómina activa. Al incluir otras ausencias, también se suman a vigentes y próximas |
| Carta Gantt (PME) | ✅ | Desde API_CORE 0.13.0 queda fuera del menú (`/pme`, por búsqueda), solo para consultar lo anterior: la planeación se lleva en el Plan de trabajo. Áreas PME con color, filtros de año, semestre, área y responsable, «Mostrar tareas hechas», semanas 1–42 con recesos de `school_weeks`, fila «Hitos del calendario» (sección INFO) y modales de proyecto y tarea |
| Plan de trabajo | ✅ | Función nueva (`/plan-utp`), único instrumento de planeación; se llama así porque puede reunir planes de más de un equipo: tablero semanal (tomar, delegar, dormir, revisar, con deshacer y arrastre), Gantt anual por grupo de trabajo o por dimensión del PME con áreas que se contraen, semana (o mes, en la Gantt) y búsqueda en una fila y cuatro filtros a la vista (dimensión PME, grupo de trabajo, responsable y estado), papelera y equipo. «Imprimir PDF» ofrece «Tareas de la semana» (por responsable) y «Estado del tablero», con los filtros aplicados. «Planeación de la semana» de Hoy sale de aquí. Permisos (`core.pme_view` / `core.pme_edit`). «Cargar plan» (desde el `.gs` o la planilla `.xlsx` de la aplicación anterior) y «Descargar Excel» están en Datos y nóminas → Respaldo y conexión |
| Datos y nóminas | ✅ | `/datos` («Configuración»), abre en «Datos y conexión» como la publicada: Vista docente con «Ver como», «Descargar base unificada (.xlsx)» (libro armado en el navegador con `lib/xlsx.ts`: una hoja por tabla de Actividades que el rol puede leer + LEEME), «Agregar desde archivos originales» y «Actualizar / agregar a la base» (llevan a Mantenimiento → Importar planillas, con `core.imports`), Limpieza del calendario con «Revisar y unir repetidos», Conexión (Sincronizar ahora, Estado e historial de guardado, Recargar todo desde la Hoja, Cerrar sesión y borrar datos de este equipo), Roles e Ingresos a la plataforma (último ingreso y cantidad por persona, `admin.accessSummary`, con enlace a la Bitácora, `core.audit`). Pestañas Funcionarios, Cursos, Espacios, Matriz fija y Semanas lectivas con conteos, buscador y columnas ordenables; edición según permisos de cada tabla. Pestaña «Preparar año» (`/preparar-anio`, `core.gestion_edit`): semanas lectivas desde las fechas del colegio, copia de actividades permanentes eligiendo cuáles y tareas PME del año nuevo; con vista previa y repetible sin duplicar. `/personal` queda como alias. Falta la casilla «Abrir la app en la vista docente en este dispositivo»: necesita guardar una preferencia por equipo y la plataforma solo usa `sessionStorage` |
| Revisión de datos | ✅ | `/revision-datos` («Modo secreto»): errores, cosas por revisar y datos por completar calculados en `lib/revisionDatos.ts` (funcionarios activos, horario, cursos, espacios, matriz fija, ausencias, calendario y semanas). «Ignorar» dura la sesión (`sessionStorage`). Las pestañas por tipo de dato muestran siempre el total y la lista combina el indicador elegido con la pestaña; la tarjeta elegida se compacta en una fila y la lista crece de a 60 («Mostrar 60 más (quedan N)») |
| Pie del menú de Actividades | ✅ | «Sincronizado / Sincronizando…» según las solicitudes en curso y, para gestión, «Acciones pendientes» con número (reemplazos sin cubrir de los próximos 10 días hábiles, solicitudes por responder y revisión de datos) |
| Espacios y reservas | ✅ | «Espacios» como en la publicada: edificios con su cantidad, tarjetas con % de ocupación (bloques/sem.), ficha con reservas de la semana y ocupación fija, reservar sin cruces y ordenar (`core.admin`) |
| Actividades permanentes | ✅ | «Actividades permanentes» (`/permanentes`, `weekly_matrix`): pestañas Todas, Reuniones, Talleres, Reforzamiento y Uso gimnasios, con cantidad; formas Lista, Semanal y Tabla; botones «Actividad», «Mostrar» (Solo vigentes) e «Imprimir PDF». Uso gimnasios muestra solo lo que ocurre en ellos, una columna y un color por gimnasio (1 Media, 2 primer ciclo, 3 segundo ciclo), y suma las clases de Ed. Física del horario, en el gimnasio de su ciclo si el bloque no indica otro; «Hasta», «Terminó» y «No se hace»; crear, editar y eliminar (borrado lógico) con `expectedRev` |
| Personal: ficha, cargo, horas de contrato, lectivas y no lectivas, jornada, cumpleaños | ✅ | Datos y nóminas → Funcionarios: directorio, ficha con horario semanal y horas por tipo de bloque; horas de contrato (solo `core.users`) y cumpleaños editables en Usuarios y permisos; cumpleaños en Hoy y Semana |
| Vista docente (portal docente) | ✅ | Con el perfil Docente el menú cambia a Inicio y pendientes, Mi día, Mi semana, Pedir espacio y Permisos administrativos (material por bloque para los reemplazos) y la cabecera del menú dice «Portal docente». UTP puede «Ver como» a un docente. Falta subir archivos al material del permiso: `files.upload` de API_MATERIAL los deja como material `pendiente` del banco, invisible para quien reemplaza; requiere en el servidor una carpeta o tipo propio legible por el reemplazo |

## 4. Planificación y dotación (horarios)

| Función actual | Estado | Nota |
|---|---|---|
| Horarios por curso y docente, jornadas y franjas | ✅ | «Horarios» (`/horarios`): Por curso, Por docente, PIE, Asistentes y Sábana, con bloques sin docente achurados o con su reemplazo y «Sin clases». Las horas seguidas de una misma clase, sin recreo entremedio, van en una sola tarjeta. «Imprimir» saca la vista actual e «Imprimir todos», una hoja carta por curso, persona o día y jornada. Se consulta; con `core.gestion_edit`, «Editar» separa los bloques: se arrastra un bloque a otra celda (se mueve o se intercambia, conservando su duración), se toca un bloque para editarlo o eliminarlo y una celda vacía para crear uno (`schedule_blocks`, `expectedRev`); el resto ve la ficha de solo lectura. En móvil se mueve desde el editor |
| Repartir electivos, asignaturas y sedes | ✅ | «Asignación (SR)»: hoja por ciclo, franjas y electivos (reorganizar 7 + 7 + 7, repartir sin repetir docente, mover entre franjas). «Cursos, sedes y bloques»: cursos (jornada, sala, jefatura, plan, capacidad), sedes, espacios físicos, asignaturas y bloques de horas con recreos deducidos. Requiere API_CORE 0.8.0 |
| Docentes y carga (planilla con SR / SEP / PIE, tabla 65/35, jefatura según Orientación, estados, orden y filtros, ventana de asignaturas, impresión) | ✅ | «Mantenimiento → Docentes y carga» (`/dotacion`, permiso `core.dotacion`). Datos en `staffing_*` de `DB_CORE`, migrados desde `Dotacion_UTP` (`etapa4_dotacion`). Requiere API_CORE 0.7.0. El menú de Mantenimiento sigue el orden de la plataforma anterior (Resumen, Importar planillas, Docentes y carga, Asignación, PIE, Cursos/sedes/bloques, Actividades no lectivas, Parámetros y FET, Horarios por curso, Horario del docente, Ocupación de espacios, Entrega de carga, Año/respaldo; Usuarios y Bitácora en «Plataforma») |
| Horas PIE (decreto 170) y otros cálculos de dotación | ✅ | «PIE (decreto 170)»: horas por curso (NEET/NEEP, JEC, requeridas, docente diferencial, contrato 65/35, otros profesionales, coordinación) y carga de docentes PIE. «Bajar formato» y «Subir formato» (Excel): horas pedagógicas de profesoras y cronológicas de otros profesionales por curso, con la lista de cambios antes de guardar (requiere API_CORE 0.14.0). «Resumen» con pasos sugeridos, diagnóstico y horas por asignatura y ciclo. Requiere API_CORE 0.8.0 |
| Horarios del año planificado, generador y FET | 🟡 | «Parámetros y FET» (reglas generales y por docente, exportar `.fet` e importar su resultado), «Horarios por curso» (ubicar, mover, fijar y quitar bloques con el motivo cuando no caben, bloques sin clases, generación automática, importación CSV/JSON y Excel UTP y oficial) y «Ocupación de espacios» (uso semanal por sala y resumen). «Importar planillas»: DOTACIÓN en JSON/CSV (sin leer colores ni negritas de Excel) y cargas masivas. «Simular y publicar…» en «Horarios por curso» lleva lo planificado al horario del libro del mismo año (nuevos, cambian, se quitan, iguales; avisa docentes sin cuenta, vacantes, choques, horas sin ubicar y cursos sin par; conserva lo creado o cambiado a mano salvo que se pida lo contrario). Antes del cierre solo simula. Requiere API_CORE 0.9.0 |
| Documentos de dotación y respaldo o restauración | ✅ | «Actividades no lectivas», «Horario del docente» (hoja con distribución 65/35, bloques no lectivos, colación, entrada y salida; impresión y Excel), «Entrega de carga» (documento por docente y planilla consolidada; impresión y Excel, con filtro por ciclo, profesores/as PIE o asistentes de la educación, que llevan función y horas por curso) y «Año, respaldo y plataforma» (año de trabajo, copiar año, respaldo y restauración en archivo, empezar de cero, tabla 65/35 y datos del establecimiento). Requiere API_CORE 0.9.0 |

## 5. Banco de Material y Planificación

El sitio anterior (`mch-material`) quedó como archivo el 29-12-2026: sus cambios del 25 al 29 de diciembre se trajeron aquí
(docs/13) y el desarrollo sigue solo en esta plataforma. Siguen en ese repositorio, sin copia aquí, las herramientas de
escritorio que preparan material (`flujo/`, `bloques/`, `app-ordenar-material/`, `evaluaciones/`, `panel-online/`). El
diseño «Cobalto» de ese sitio no se adoptó: se mantiene la apariencia de esta plataforma.

| Función actual | Estado | Nota |
|---|---|---|
| Menú igual al publicado | ✅ | 15 secciones en el mismo orden y con los mismos nombres: Mi planificación, Calendario Evaluaciones, Enviar material a copiar, Todos los ciclos, 1° Ciclo, 2° Ciclo, Enseñanza Media, Profesores, Buscador global, Estándares SIMCE, Trayectorias SIMCE, Resultados DIA y SIMCE, Cobertura OA y privacidad, Revisión docente y Reubicaciones. Conteos por ciclo, por revisar y de Mi planificación en el menú, y «N recursos · 0 PII» al pie. Faltan los accesos externos del pie (carpeta de Drive, planilla y atlas) porque llevan identificadores de Drive |
| Banco por ciclo (curso, asignatura y unidad) | ✅ | «Todos los ciclos» y una entrada por ciclo: selectores de ciclo, curso y asignatura con conteo y % de OA con material, «Selector visual» por pasos, pestañas de unidad con conteo, búsqueda, panel «Filtros» (tipo, origen, año o versiones, agrupar versiones) con chips activos, y panel de OA MINEDUC con vínculo SIMCE, estándares y «Ver recursos». En 1° y 2° Medio, Ciencias Naturales se muestra separada en Biología, Física y Química con Unidad 1 a 4, como antes. Incluye los 5.478 materiales del banco anterior (`etapa3_banco`) |
| Tarjeta de material | ✅ | Tipo de archivo, tipo, origen, año, versiones agrupadas con la más nueva marcada (★), extracto del encabezado, OA y unidad; acciones Vista previa, Drive/Docs/Slides/Sheets, Reubicar (solo `material.relocate`) y Planificar |
| Vista previa del archivo | ✅ | Visor de Drive con la cuenta institucional; en Word, pestañas «Google Docs (todas las páginas)», «Modo editor» y «Visor Drive». Encabezado validado, OA vinculados para copiar, cambiar versión, descargar, solicitar copias y copiar enlace para Classroom |
| Buscador global | ✅ | Orden por fecha o nombre, como el banco. «Buscador Rápido»: tarjetas o tabla paginadas, curso, asignatura y tipo, «Más filtros» (ciclo, unidad, origen, año o versiones, agrupar versiones, solo mis aportes) y «Aportar material» |
| Mi planificación | ✅ | Reemplaza la cesta: cabecera de la clase, OA consolidados, recursos por momento (inicio, desarrollo, cierre) con nota, copiar para Classroom, ficha `.md`, imprimir y «Llevar al Planificador». Se guarda en la pestaña (`sessionStorage`), no en `localStorage` como antes |
| Reubicaciones | ✅ | La reubicación se aplica de inmediato en el servidor (`expectedRev`) y queda en el historial del material (`relocation_log`, últimas 20), con «Reportado por» opcional: pestañas Correcciones (con «Deshacer»), Por revisar (aportes de docentes) y Archivo y cuarentena. Antes era una cola en cada navegador |
| Resultados DIA | ✅ | Comparte la vista de resultados del Libro según los permisos de acceso a las fichas. Hay pruebas de carga, revisión y reemplazo sin duplicar |
| Tablero de planificación (tipo hoja de cálculo, colores SR/SEP/PIE) | ✅ | Es «Docentes y carga» de Mantenimiento: ver §4 |
| Calendario de evaluaciones | ✅ | «Calendario Evaluaciones» igual al publicado: formulario «Agendar» en la página (fecha, curso, asignatura, tipo, título u OA, observaciones y OA del catálogo opcionales), aviso de carga diaria y pestañas Lista y Calendario con filtros por curso y mes. Compartido en el servidor (tabla `evaluations`, API_LIBRO 0.6.0); antes era un historial en cada navegador |
| Catálogo de OA por unidad y ejes (Bases Curriculares, incl. electivos HC) | ✅ | «Currículo y SIMCE» y selección de OA en el Planificador (catálogo 2026.1) |
| Cobertura de OA y preparación | ✅ | «Cobertura Curricular OA y Preparación de Material»: tarjetas por ciclo con avance, filtros por ciclo y curso, «Solo unidades con OA faltantes», «Mayor brecha primero», «Planificar» (abre la unidad con sus OA), OA con y sin material para copiar y «Explorar» en el banco. «Verificador de Privacidad (PII/NEE)» antes de subir a Drive: revisa texto pegado o un archivo `.txt`/`.csv` en el navegador y muestra solo conteos (RUN, correos, teléfonos, diagnósticos NEE y fichas). Falta leer Word o PDF en el verificador |
| Resultados DIA y SIMCE | ✅ | `/resultados-dia` (docs/13): panorama, SIMCE por prueba, DIA por curso, prioridades por OA, mapa por nivel e importación de material. Solo datos agregados, detrás del ingreso (tabla `material_reports`); los resultados por estudiante siguen en el Libro |
| Estándares SIMCE: descriptores y vínculo con los OA | ✅ | «Estándares SIMCE» con pestañas Plan Anual, Por Curso y Unidad y Por Documento: ciclo, curso y asignatura con su vínculo (directo o progresión), estándares por eje con los tres niveles, OA para copiar y recursos del banco, pauta por unidad y estándares de cada documento oficial con sus OA. El Planificador guarda los estándares de los OA elegidos. Faltan los enlaces al PDF oficial y a las planillas porque llevan identificadores de Drive, y los textos de orientación por OA, que no están en el catálogo |
| Trayectorias SIMCE (malla, mapa, escalera, subir de nivel) | ✅ | «Trayectorias SIMCE» con las cuatro pestañas: Malla Interactiva (1° básico a 2° medio por asignatura, iluminar estándar, relaciones de progresión y brechas sin material), Mapa de Trayectorias (diagrama OA → estándar, cobertura completa o tramo inmediato, ruta con material del banco), Escalera 2°B → 2°M con lente por nivel y puntajes de corte, y Subir de Nivel con los tres saltos (los OA clave son los de la cobertura completa del estándar, como antes). Solo con el catálogo. Desde el 29-12-2026 abre en «Camino al estándar» (resultado SIMCE, eje más bajo, OA con y sin material por curso) y descarga «OA por estándar» en Excel. Diferencias: la malla resalta las relaciones en vez de dibujar flechas y las líneas de la escalera salen de las familias de códigos del catálogo, no de una lista curada |
| Revisión de material por docente (auditoría UTP) | ✅ | «Revisión Exhaustiva de Material Docente» (`/revision-material`, tabla `material_reviews`, API_MATERIAL 0.5.0, solo UTP/admin): resumen, ciclos, tarjetas por docente con vista consolidada, patrones por categoría, filtros (severidad, ciclo, año, curso, asignatura), documentos con vista previa de la copia destacada, original, hallazgos y sugerencia, pauta de retroalimentación por docente, CSV y seguimiento. Falta «Abrir carpeta errores» porque lleva un identificador de Drive |
| Impresión y copias | ✅ | «Enviar material a copiar» (`/copias`, tabla `copy_requests`, API_MATERIAL 0.4.0): solicitud desde el banco o un archivo propio (curso, copias, fecha, caras, impresión, terminación), copiar la solicitud y borrador de correo, historial de solicitudes; antes vivía solo en cada navegador. «Cola de impresión» por fecha con estados (tomar, lista, entregada, rechazar con motivo) para `material.copies` e impresión de la cola |
| Reubicación en Drive | ✅ | «No corresponde» archiva y «Privacidad PII» envía a cuarentena (mueve el archivo en Drive) |

## 6. Orden de trabajo

1. **Marca y navegación** (§1). Sin cambios de servidor.
2. ✅ **Catálogos oficiales:** OA por unidad, ejes, electivos y la matriz de estándares SIMCE (datos públicos del MINEDUC), en `apps/web/public/catalogo/oa-catalog.json`. Se generan con `scripts/catalogo/importar-catalogo.ts`. Habilita cobertura, estándares, trayectorias y el tablero de planificación. Falta Educación Parvularia (Pre-Kínder y Kínder): no venía en las planillas de origen.
3. ✅ **Libro de Clases de uso diario:** registro rápido por lista, toma de asistencia, panel de enfermería con seguro escolar, agenda de entrevistas y alertas de acuerdos. Requiere API_LIBRO 0.5.0 (validación de asistencia en el servidor).
4. ✅ **Gestión diaria:** PDF de actividades, cursos sin clases y datos de personal. Requiere API_CORE 0.6.0 (validación de cursos sin clases, cumpleaños y horas).
5. ✅ **Material:**
   - 5a ✅ banco visual, vista previa, cesta, cobertura de OA y «Aportar material» con el catálogo. Requiere API_MATERIAL 0.3.0 (acepta los id largos del catálogo de OA).
   - 5b ✅ tablero de planificación («Docentes y carga», API_CORE 0.7.0) y calendario de evaluaciones (API_LIBRO 0.6.0).
   - 5c ✅ trayectorias SIMCE (sin cambios de servidor), impresión y copias (API_MATERIAL 0.4.0) y revisión de material por docente (API_MATERIAL 0.5.0).
   - 5d ✅ paridad de Clases y Material, primera parte: menú, banco por ciclo, tarjeta, vista previa, Mi planificación, Buscador global, Profesores, Resultados DIA y Reubicaciones (sin cambios de servidor). Segunda parte: Calendario Evaluaciones, Enviar material a copiar, Estándares SIMCE, Trayectorias SIMCE, Cobertura OA y privacidad y Revisión docente.
6. **Cierre de año y reportes:** traspaso, cierre de ciclo, actas y consejo, reportes y presentaciones.
7. **Planificación y dotación:** edición de horarios, electivos, horas PIE y FET.

Cada bloque va en su propia rama con pruebas, y se publica para que el grupo piloto lo valide antes de seguir.

## 7. Pantallas fusionadas (31-12-2026)

Lo que sigue manda sobre las secciones anteriores cuando nombran una pantalla que ya no existe por separado. Las direcciones antiguas abren la vista que las reemplazó (`apps/web/src/lib/atajos.ts`) y las entradas con varias vistas se definen en `GRUPOS` (`apps/web/src/lib/nav.ts`).

| Antes | Ahora |
|---|---|
| Coberturas y Parte diario | «Hoy»: reemplazos en «Por cubrir» y «Generar parte 08:00» |
| Permisos administrativos y Licencias | «Ausencias»: calendario o días por funcionario |
| Permisos del docente | «Mi perfil». «Pedir espacio» sigue como entrada propia |
| Revisión de datos | «Datos y nóminas», vista «Por revisar» |
| PME anterior | Retirado; se usa la Carta Gantt |
| Cursos sin clases | Botón en Mantenimiento → Cursos, sedes y bloques |
| Mis acciones y Panel del Libro | «Seguimiento del Libro»: Por hacer, Lo que registré y Alertas de mis cursos |
| Registro rápido y lista diaria de asistencia | «Nuevo registro» y la planilla mensual, también dentro de la ficha del curso |
| Consejo de promoción (página) | «Resumen de curso», en Reuniones. La reunión conserva su nombre legal |
| Informe de notas en NT1 y NT2 | Informe al hogar |
| Dotación de un solo año a la vista | Selector «Actual» y «Proyección» en Mantenimiento |
| Tabla 65/35 y reglas PIE siempre visibles | Botón «Corregir tabla 65/35 y reglas PIE…», solo administración |

Semana y Calendario siguen separadas a propósito. Los feriados aún se cargan en dos lugares (Control de asistencia y año escolar).
