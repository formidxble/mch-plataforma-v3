/**
 * Navegación por rol (solo presentación: el servidor vuelve a verificar cada permiso).
 * `admin` tiene todos los permisos salvo `libro.protocolos`, igual que `hasPerm` en el servidor.
 */
import type { SessionUser } from './session';

export function can(u: Pick<SessionUser, 'role' | 'perms'>, perm: string): boolean {
  return u.role === 'admin' || u.perms.includes(perm);
}

export function canAny(u: Pick<SessionUser, 'role' | 'perms'>, perms: string[]): boolean {
  return perms.some((p) => can(u, p));
}

/** Aplicaciones de la plataforma (cada una con su menú lateral), en el orden del selector. */
export type AppId = 'actividades' | 'libro' | 'material' | 'admin';

export interface AppDef {
  id: AppId;
  label: string;
  /** Nombre breve para el selector del menú lateral. */
  corto?: string;
  subtitle: string;
}

export const APPS: AppDef[] = [
  { id: 'actividades', label: 'Actividades', subtitle: 'Operación diaria' },
  { id: 'libro', label: 'Libro de Clases', corto: 'Libro', subtitle: 'Cursos · Estudiantes' },
  { id: 'material', label: 'Clases y Material', corto: 'Material', subtitle: 'Planificación · Banco' },
  { id: 'admin', label: 'Mantenimiento', subtitle: 'Dotación · sedes · horarios' },
];

export interface NavItem {
  path: string;
  label: string;
  app: AppId;
  /** Título de sección dentro del menú lateral de la aplicación (vacío: sin título, como en Mantenimiento). */
  section: string;
  /** Nombre del ícono (ver `ui/icons.tsx`). */
  icon: string;
  /** Palabras extra para la búsqueda rápida (Ctrl+K). */
  keywords?: string;
  /** Ruta accesible (búsqueda y enlaces) pero fuera del menú lateral, como en la plataforma publicada. */
  hidden?: boolean;
  /** Perfil de vista de Actividades en que aparece en el menú (sin valor: en ambos). Ver `effectiveProfile`. */
  profile?: 'utp' | 'docente';
  /** Conteo o aviso junto al ítem del menú (lo calcula la aplicación; ver `modules/material/navBadges.ts`). */
  badge?: string;
  /** Año activo desde el que existe para los docentes. UTP y administración la ven antes, para probarla. */
  desde?: number;
  visible: (u: SessionUser) => boolean;
}

const all = () => true;
/** Convivencia y PIE consultan el calendario y los horarios del colegio (docs/05); no los editan. */
const veColegio = (u: Pick<SessionUser, 'role'>) => u.role === 'convivencia' || u.role === 'pie';

const veGestionConvivencia = (u: Pick<SessionUser, 'role' | 'perms'>) => u.role === 'convivencia' || canAny(u, ['core.pme_view', 'core.pme_edit']);

/** Notas de apoyo y leccionario parten con el libro de 2027: antes, lo de marzo quedaría en el libro 2026. */
export const APUNTES_DESDE = 2027;
export const veApuntes = (u: Pick<SessionUser, 'role' | 'perms'>, year: number) => can(u, 'libro.course_events') && (year >= APUNTES_DESDE || can(u, 'libro.edit_fichas'));

export const NAV: NavItem[] = [
  { path: '/hoy', label: 'Hoy', app: 'actividades', section: 'Operación diaria', icon: 'hoy', keywords: 'inicio mi día horario bloques', profile: 'utp', visible: all },
  { path: '/control-asistencia', label: 'Control de asistencia', app: 'actividades', section: 'Operación diaria', icon: 'asistencia', keywords: 'días sin tomar asistencia suspensiones calendario de clases feriados cargar inasistencias justificados', profile: 'utp', visible: (u) => can(u, 'libro.attendance_edit') || (can(u, 'core.gestion_edit') && can(u, 'libro.view_fichas')) },
  { path: '/semana', label: 'Semana', app: 'actividades', section: 'Operación diaria', icon: 'semana', keywords: 'calendario semanal agenda', profile: 'utp', visible: all },
  { path: '/calendario', label: 'Calendario', app: 'actividades', section: 'Operación diaria', icon: 'calendario', keywords: 'mensual mes hitos eventos fechas', profile: 'utp', visible: all },
  { path: '/panel-directivo', label: 'Panel directivo', app: 'actividades', section: 'Operación diaria', icon: 'panel', keywords: 'indicadores resumen dirección cifras rendimiento convivencia alertas', profile: 'utp', visible: (u) => can(u, 'core.gestion_edit') },
  { path: '/noticias', hidden: true, label: 'Noticias', app: 'actividades', section: 'Operación diaria', icon: 'noticias', keywords: 'muro avisos internos comunicados personal', profile: 'utp', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events', 'libro.create_events', 'libro.attendance_edit']) },
  { path: '/horarios', label: 'Horarios', app: 'actividades', section: 'Organización académica', icon: 'horarios', keywords: 'horario bloques curso docente pie sábana grilla', profile: 'utp', visible: all },
  { path: '/permanentes', label: 'Actividades permanentes', app: 'actividades', section: 'Organización académica', icon: 'permanentes', keywords: 'matriz semanal talleres acle reforzamientos reuniones fijas', profile: 'utp', visible: all },
  { path: '/plan-utp', label: 'Plan de trabajo', app: 'actividades', section: 'Organización académica', icon: 'plan-utp', keywords: 'plan de trabajo carta gantt kanban tablero semana tareas delegar equipo utp pme dimensión proyectos planeación', profile: 'utp', visible: (u) => canAny(u, ['core.pme_view', 'core.pme_edit']) },
  { path: '/plan-gestion', label: 'Plan de Gestión de Convivencia', app: 'actividades', section: 'Organización académica', icon: 'plan-gestion', keywords: 'plan de gestión convivencia consejo escolar acciones evidencias', profile: 'utp', visible: veGestionConvivencia },
  { path: '/permisos-adm', label: 'Ausencias', app: 'actividades', section: 'Ausencias y espacios', icon: 'permisos', keywords: 'permisos administrativos licencias médicas licencia ausencia solicitud días administrativos reemplazo contratado días corridos', profile: 'utp', visible: (u) => can(u, 'core.gestion_edit') },
  { path: '/matricula', label: 'Matrícula', app: 'actividades', section: 'Inspectoría', icon: 'estudiantes', keywords: 'secretaría inspectoría ingreso ficha formalizar retiro traslado apoderado vacantes comprobante', visible: (u) => can(u, 'core.enrollment_read') },
  { path: '/espacios', label: 'Espacios', app: 'actividades', section: 'Ausencias y espacios', icon: 'espacios', keywords: 'salas reservas laboratorio', profile: 'utp', visible: all },
  { path: '/datos', label: 'Datos y nóminas', app: 'actividades', section: 'Administración', icon: 'datos', keywords: 'personal funcionarios cursos espacios semanas lectivas año escolar configuración conexión cumpleaños horario errores por revisar revisión de datos calidad', profile: 'utp', visible: (u) => canAny(u, ['core.gestion_edit', 'core.users']) },
  // Perfil docente (portal docente de la plataforma publicada).
  { path: '/hoy', label: 'Mi día', app: 'actividades', section: 'Mi trabajo', icon: 'hoy', keywords: 'mi horario hoy', profile: 'docente', visible: all },
  { path: '/mi-semana', label: 'Mi semana', app: 'actividades', section: 'Mi trabajo', icon: 'semana', keywords: 'mi horario semanal actividades', profile: 'docente', visible: all },
  { path: '/noticias', hidden: true, label: 'Noticias', app: 'actividades', section: 'Mi trabajo', icon: 'noticias', keywords: 'muro avisos internos comunicados personal', profile: 'docente', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events', 'libro.create_events', 'libro.attendance_edit']) },
  { path: '/calendario', label: 'Calendario del colegio', app: 'actividades', section: 'Colegio', icon: 'calendario', keywords: 'mensual mes hitos eventos fechas', profile: 'docente', visible: veColegio },
  { path: '/horarios', label: 'Horarios del colegio', app: 'actividades', section: 'Colegio', icon: 'horarios', keywords: 'horario curso docente pie sábana', profile: 'docente', visible: veColegio },
  { path: '/plan-gestion', label: 'Plan de Gestión de Convivencia', app: 'actividades', section: 'Colegio', icon: 'plan-gestion', keywords: 'plan de gestión convivencia consejo escolar acciones evidencias', profile: 'docente', visible: veGestionConvivencia },
  { path: '/mi-perfil', label: 'Mi perfil', app: 'actividades', section: 'Mi trabajo', icon: 'permisos-docente', hidden: true, keywords: 'mis permisos administrativos día administrativo solicitar permiso reemplazo cuenta', visible: all },
  { path: '/pedir-espacio', label: 'Pedir espacio', app: 'actividades', section: 'Mi trabajo', icon: 'pedir', keywords: 'reservar sala laboratorio gimnasio biblioteca', profile: 'docente', visible: all },
  { path: '/libro', label: 'Seguimiento del Libro', app: 'libro', section: 'Principal', icon: 'inicio', keywords: 'inicio pendientes por hacer a mi cargo acuerdos últimos registros', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/cursos', label: 'Cursos', app: 'libro', section: 'Principal', icon: 'cursos', keywords: 'curso ficha estudiantes inasistencias atrasos paneo reuniones', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events', 'libro.quick_only']) },
  { path: '/estudiantes', label: 'Estudiantes', app: 'libro', section: 'Principal', icon: 'estudiantes', keywords: 'estudiante ficha buscar run matrícula apoderado', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.quick_only']) },
  { path: '/libro/panel', label: 'Alertas de mis cursos', app: 'libro', section: 'Seguimiento', icon: 'alertas', keywords: 'panel alertas indicadores agenda entrevistas acuerdos vencidos inasistencias reiteradas', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/acuerdos', label: 'Acuerdos', app: 'libro', section: 'Seguimiento', icon: 'acuerdos', keywords: 'compromisos seguimiento fechas', visible: (u) => can(u, 'libro.view_fichas') },
  // Apuntes opcionales del docente; el documento oficial es el libro de papel.
  { path: '/libro/notas', label: 'Mis notas', app: 'libro', section: 'Mis apuntes', icon: 'notas', keywords: 'notas calificaciones planilla promedio apoyo', desde: APUNTES_DESDE, visible: (u) => can(u, 'libro.course_events') },
  { path: '/libro/leccionario', label: 'Leccionario', app: 'libro', section: 'Mis apuntes', icon: 'leccionario', keywords: 'leccionario clases objetivo contenido qué se hizo', desde: APUNTES_DESDE, visible: (u) => can(u, 'libro.course_events') },
  // Funciones de la Trayectoria anterior (v1): cada área vive en `modules/libro/areas/<area>`.
  { path: '/libro/entrevistas', label: 'Entrevistas', app: 'libro', section: 'Seguimiento', icon: 'entrevistas', keywords: 'entrevistas agenda calendario apoderado citación firmadas profesores jefes metas informe cartas compromiso citación plantillas', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/asistencia', label: 'Asistencia', app: 'libro', section: 'Seguimiento', icon: 'asistencia', keywords: 'asistencia mensual planilla justificada certificado médico control inasistencias atrasos', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.attendance_edit']) },
  { path: '/libro/retiros', label: 'Retiros', app: 'libro', section: 'Seguimiento', icon: 'retiros', keywords: 'retiro salida del colegio autorizados quién retira regreso inspectoría portería', visible: (u) => canAny(u, ['libro.attendance_edit', 'libro.edit_fichas']) },
  { path: '/libro/salidas', label: 'Salidas pedagógicas', app: 'libro', section: 'Seguimiento', icon: 'salidas', keywords: 'salida pedagógica terreno visita autorización nómina transporte', visible: (u) => canAny(u, ['libro.course_events', 'libro.view_fichas']) },
  { path: '/libro/enfermeria', label: 'Enfermería', app: 'libro', section: 'Seguimiento', icon: 'enfermeria', keywords: 'enfermería atenciones accidente escolar seguro isl estadísticas declaración', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.quick_only']) },
  { path: '/libro/avisos', label: 'Avisos a familias', app: 'libro', section: 'Seguimiento', icon: 'avisos', keywords: 'avisar familias apoderados mensaje correo whatsapp comunicación', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/planes', label: 'Monitoreo', app: 'libro', section: 'Planes de Acompañamiento', icon: 'monitoreo', keywords: 'planes por curso revisión de planes aprobar pendientes vencimientos todos los planes', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/pie', label: 'PIE', app: 'libro', section: 'Planes de Acompañamiento', icon: 'pie', keywords: 'pie y planes paci pai plan individual apoyo registro pie integración', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/convivencia', label: 'Convivencia', app: 'libro', section: 'Planes de Acompañamiento', icon: 'convivencia', keywords: 'planes de acompañamiento de convivencia orientación', visible: (u) => can(u, 'libro.view_fichas') },
  // Un caso compartido se abre desde el inicio del Libro: aquí solo lo ve quien los gestiona (ser administrador no basta).
  { path: '/libro/casos', label: 'Casos de convivencia', app: 'libro', section: 'Planes de Acompañamiento', icon: 'casos', keywords: 'caso denuncia investigación expediente plazos medidas resguardo', visible: (u) => u.perms.includes('libro.protocolos') },
  { path: '/libro/utp', label: 'UTP', app: 'libro', section: 'Planes de Acompañamiento', icon: 'utp', keywords: 'planes de utp decreto 67 repitencia apoyo académico plan de curso', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/resultados', label: 'Resultados', app: 'libro', section: 'Cursos', icon: 'resultados', keywords: 'resultados de mis cursos dia diagnóstico integral condiciones dominio lector prebásica niveles de logro simce', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/reuniones', label: 'Reuniones lineales', app: 'libro', section: 'Cursos', icon: 'reuniones', keywords: 'reunión lineal de nivel pin asistencia acta casos derivaciones', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events']) },
  { path: '/libro/reuniones/apoderados', label: 'Reuniones de apoderados', app: 'libro', section: 'Cursos', icon: 'reuniones', keywords: 'reunión de apoderados familias acta temas', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events']) },
  { path: '/libro/reuniones/especiales', label: 'Reuniones especiales', app: 'libro', section: 'Cursos', icon: 'reuniones', keywords: 'reunión especial extraordinaria acta acuerdos', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events']) },
  { path: '/libro/consejo', label: 'Resumen de curso', app: 'libro', section: 'Cursos', icon: 'consejo', keywords: 'resumen de curso promedio asistencia consejo de promoción repitencia decreto 67 acta riesgo de repetir', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/talleres', label: 'Talleres', app: 'libro', section: 'Cursos', icon: 'talleres', keywords: 'talleres acle extraescolar inscripción lista de espera reglas', visible: (u) => canAny(u, ['libro.course_events', 'libro.edit_fichas']) },
  { path: '/libro/riesgos', label: 'Riesgos del curso', app: 'libro', section: 'Cursos', icon: 'riesgos', keywords: 'riesgos prevención académicos convivencia curso', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/sin-reportes', label: 'Registros por curso', app: 'libro', section: 'Cursos', icon: 'sinreportes', keywords: 'cursos sin reportes estudiantes sin registros entrevistas reportes resumen de curso', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/informes', label: 'Informes', app: 'libro', section: 'Informes', icon: 'informes', keywords: 'informes reportes imprimir pdf excel estadísticas', visible: (u) => can(u, 'libro.reports') },
  { path: '/libro/informes/presentaciones', label: 'Presentaciones', app: 'libro', section: 'Informes', icon: 'informes', keywords: 'presentación powerpoint láminas reunión imprimir reportes', visible: (u) => can(u, 'libro.reports') },
  { path: '/libro/informes/certificados', label: 'Certificados', app: 'libro', section: 'Informes', icon: 'informes', keywords: 'certificados alumno regular folio imprimir', visible: (u) => can(u, 'libro.edit_fichas') },
  { path: '/libro/traspaso', label: 'Ficha de traspaso', app: 'libro', section: 'Informes', icon: 'traspaso', keywords: 'ficha traspaso curso nuevo cierre de ciclo cuarto medio observaciones secciones', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events']) },
  { path: '/libro/informe-hogar', label: 'Informe al hogar', app: 'libro', section: 'Informes', icon: 'informehogar', keywords: 'informe personalidad desarrollo hogar semestre observaciones apoderado', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/mis-acciones', label: 'Lo que registré', app: 'libro', section: 'Informes', icon: 'misacciones', keywords: 'mis acciones mis registros historial funcionario lo que he realizado', visible: (u) => canAny(u, ['libro.create_events', 'libro.course_events']) },
  // Clases y Material: mismas secciones, orden y nombres que la plataforma publicada.
  { path: '/mi-planificacion', label: 'Mi planificación', app: 'material', section: 'Planificación de clases', icon: 'miplan', badge: 'plan', keywords: 'clase secuencia momentos inicio desarrollo cierre classroom imprimir cesta', visible: (u) => canAny(u, ['material.view', 'material.plan_edit']) },
  { path: '/cronograma', label: 'Cronograma anual', app: 'material', section: 'Planificación de clases', icon: 'cronograma', keywords: 'plan anual unidades por mes sesiones clases previstas carta gantt docente', visible: (u) => canAny(u, ['material.plan_edit', 'material.relocate']) },
  { path: '/historial-planificacion', label: 'Historial de planificaciones', app: 'material', section: 'Planificación de clases', icon: 'historialplan', keywords: 'historial planificaciones 2025 2026 cronograma anual qué faltó brechas unidades drive plataforma', visible: (u) => can(u, 'material.view') },
  { path: '/evaluaciones', label: 'Calendario Evaluaciones', app: 'material', section: 'Planificación de clases', icon: 'mevaluaciones', keywords: 'pruebas evaluaciones calendario fechas controles trabajos', visible: (u) => canAny(u, ['libro.course_events', 'libro.view_fichas']) },
  { path: '/copias', label: 'Enviar material a copiar', app: 'material', section: 'Planificación de clases', icon: 'copias', keywords: 'fotocopias copias imprimir impresión multicopiado solicitud', visible: (u) => canAny(u, ['material.plan_edit', 'material.copies']) },
  { path: '/banco', label: 'Banco docente', app: 'material', section: 'Banco docente', icon: 'ciclos', badge: 'ciclo:', keywords: 'revisar un archivo privacidad pii verificador todos los ciclos banco material guías recursos drive archivos buscar', visible: (u) => can(u, 'material.view') },
  { path: '/banco-1-ciclo', hidden: true, label: '1° Ciclo', app: 'material', section: 'Banco docente', icon: 'ciclo', badge: 'ciclo:1° Ciclo', keywords: 'banco kínder primero segundo tercero cuarto básico', visible: (u) => can(u, 'material.view') },
  { path: '/banco-2-ciclo', hidden: true, label: '2° Ciclo', app: 'material', section: 'Banco docente', icon: 'ciclo', badge: 'ciclo:2° Ciclo', keywords: 'banco quinto sexto séptimo octavo básico', visible: (u) => can(u, 'material.view') },
  { path: '/banco-media', hidden: true, label: 'Enseñanza Media', app: 'material', section: 'Banco docente', icon: 'media', badge: 'ciclo:Enseñanza Media', keywords: 'banco medio electivos', visible: (u) => can(u, 'material.view') },
  { path: '/banco-profesores', hidden: true, label: 'Profesores', app: 'material', section: 'Banco docente', icon: 'profesores', badge: 'ciclo:Profesores', keywords: 'banco evaluación docente portafolio formación', visible: (u) => can(u, 'material.view') },
  { path: '/buscador', hidden: true, label: 'Buscador global', app: 'material', section: 'Banco docente', icon: 'buscador', badge: 'ciclo:', keywords: 'buscar material oa rúbrica guía prueba aportar', visible: (u) => can(u, 'material.view') },
  { path: '/curriculo', label: 'Estándares SIMCE', app: 'material', section: 'Currículo y SIMCE', icon: 'estandares', keywords: 'oa objetivos aprendizaje bases curriculares estándares simce unidades ejes currículo', visible: (u) => can(u, 'material.view') },
  { path: '/trayectorias', label: 'Trayectorias SIMCE', app: 'material', section: 'Currículo y SIMCE', icon: 'mtrayectorias', keywords: 'simce estándares trayectoria ruta escalera niveles subir de nivel progresión oa', visible: (u) => can(u, 'material.view') },
  { path: '/resultados-dia', label: 'Resultados del colegio', app: 'material', section: 'Currículo y SIMCE', icon: 'dia', keywords: 'dia diagnóstico integral aprendizajes resultados agencia objetivos', visible: (u) => can(u, 'material.view') },
  { path: '/cobertura', label: 'Cobertura OA', app: 'material', section: 'Currículo y SIMCE', icon: 'cobertura', keywords: 'cobertura oa objetivos material unidades preparación lo enseñado', visible: (u) => can(u, 'material.view') },
  { path: '/revision-material', label: 'Revisión docente', app: 'material', section: 'Gestión UTP', icon: 'privacidad', badge: 'revision', keywords: 'auditoría revisión calidad material docentes errores hallazgos retroalimentación', visible: (u) => can(u, 'material.relocate') },
  { path: '/reubicaciones', label: 'Aportes y reubicaciones', app: 'material', section: 'Gestión UTP', icon: 'reubicar', badge: 'reubicaciones', keywords: 'reubicar mover corregir curso asignatura unidad no corresponde cuarentena archivo por revisar aportes importación', visible: (u) => can(u, 'material.relocate') },
  { path: '/planificador', label: 'Planificador de unidades', app: 'material', section: 'Planificación de clases', icon: 'planificador', keywords: 'unidades clases oa planificación', visible: (u) => canAny(u, ['material.plan_edit', 'material.relocate']) },
  // Mantenimiento: mismo orden y nombres que la plataforma anterior (menú sin títulos de sección); al final, «Plataforma».
  { path: '/mantenimiento/resumen', label: 'Resumen', app: 'admin', section: '', icon: 'resumen', keywords: 'mantenimiento planificación año siguiente pasos revisar horas asignatura ciclo', visible: (u) => can(u, 'core.dotacion') },
  { path: '/admin/importar', label: 'Importar planillas', app: 'admin', section: '', icon: 'importar', keywords: 'dotación horarios cargas masivas sige importar csv notas horarios dotación', visible: (u) => can(u, 'core.imports') },
  { path: '/dotacion', label: 'Docentes y carga', app: 'admin', section: '', icon: 'dotacion', keywords: 'dotación carga horaria contrato sr sep pie 65/35 jefaturas planificación', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/asignacion', label: 'Asignación (SR)', app: 'admin', section: '', icon: 'asignacion', keywords: 'asignación profesores hoja sr ciclo franjas electivos', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/pie', label: 'PIE (decreto 170)', app: 'admin', section: '', icon: 'pie', keywords: 'pie decreto 170 neet neep docente diferencial apoyo coordinación', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/cursos', label: 'Cursos, sedes y bloques', app: 'admin', section: '', icon: 'cursossedes', keywords: 'cursos jornada sala jefatura sedes espacios físicos asignaturas bloques horas recreo cursos sin clases suspensión tabla 65/35 cálculos', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/no-lectivas', label: 'Actividades no lectivas', app: 'admin', section: '', icon: 'nolectivas', keywords: 'consejo de profesores reuniones departamento ciclo colaborativo pie apoderados no lectivas', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/fet', label: 'Parámetros y FET', app: 'admin', section: '', icon: 'fet', keywords: 'fet reglas ventanas bloques por día no disponible exportar importar generador horario', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/fet-archivo', label: 'Intercambio con FET', app: 'admin', section: '', icon: 'fet', keywords: 'fet exportar importar archivo generador', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/horarios', label: 'Horarios por curso', app: 'admin', section: '', icon: 'horarioscurso', keywords: 'horarios por curso grilla generar automáticamente ubicar bloques sin clases excel', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/horario-docente', label: 'Horario del docente', app: 'admin', section: '', icon: 'horariodocente', keywords: 'horario docente 65/35 no lectivas colación entrada salida horas trabajadas imprimir excel', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/ocupacion', label: 'Ocupación de espacios', app: 'admin', section: '', icon: 'ocupacion', keywords: 'ocupación espacios salas gimnasio laboratorio uso capacidad', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/entrega', label: 'Entrega de carga', app: 'admin', section: '', icon: 'entrega', keywords: 'entrega carga horaria propuesta documento por docente planilla consolidada firma excel', visible: (u) => can(u, 'core.dotacion') },
  { path: '/admin/sistema', label: 'Año, respaldo y plataforma', app: 'admin', section: '', icon: 'sistema', keywords: 'sistema respaldos cuota drive diagnóstico cierre año tabla 65/35', visible: (u) => u.role === 'admin' },
  { path: '/admin/cierre', label: 'Cierre y paso de curso', app: 'admin', section: '', icon: 'sistema', keywords: 'cierre de año escolar paso de curso traspaso', visible: (u) => u.role === 'admin' },
  { path: '/admin/estado', label: 'Estado de la plataforma', app: 'admin', section: '', icon: 'sistema', keywords: 'servicios cuota drive diagnóstico', visible: (u) => u.role === 'admin' },
  { path: '/libro/cargas', label: 'Cargas masivas', app: 'admin', section: 'Libro de Clases', icon: 'importar', keywords: 'sige nómina notas inasistencias excel csv importar carga masiva', visible: (u) => canAny(u, ['core.imports', 'libro.edit_fichas']) },
  { path: '/libro/configuracion', label: 'Plantillas y configuración', app: 'admin', section: 'Libro de Clases', icon: 'sistema', keywords: 'plantillas correos firmantes metas normativas configuración libro', visible: (u) => can(u, 'libro.edit_fichas') },
  { path: '/admin/usuarios', label: 'Usuarios y permisos', app: 'admin', section: 'Plataforma', icon: 'usuarios', keywords: 'rbac roles reemplazos', visible: (u) => can(u, 'core.users') },
  { path: '/admin/ingresos', label: 'Ingresos', app: 'admin', section: 'Plataforma', icon: 'bitacora', keywords: 'accesos último ingreso rechazados', visible: (u) => can(u, 'core.audit') },
  { path: '/admin/bitacora', label: 'Bitácora', app: 'admin', section: 'Plataforma', icon: 'bitacora', keywords: 'auditoría accesos', visible: (u) => can(u, 'core.audit') },
];

export function navFor(u: SessionUser, year = Infinity): NavItem[] {
  return NAV.filter((i) => i.visible(u) && (!i.desde || year >= i.desde || can(u, 'libro.edit_fichas')));
}

/** Páginas que comparten una sola entrada del menú. Cada vista conserva su dirección y su permiso. */
export interface Grupo {
  titulo: string;
  vistas: { path: string; label: string }[];
  /** La página conserva su propio título (cambia con la fecha). */
  tituloPropio?: boolean;
  /** Solo en este perfil de vista. */
  profile?: 'utp' | 'docente';
}

export const GRUPOS: Grupo[] = [
  { titulo: 'Hoy', tituloPropio: true, profile: 'utp', vistas: [{ path: '/hoy', label: 'Día' }, { path: '/control-asistencia', label: 'Control de asistencia' }] },
  { titulo: 'Mi día', tituloPropio: true, profile: 'docente', vistas: [{ path: '/hoy', label: 'Día' }, { path: '/mi-semana', label: 'Semana' }] },
  { titulo: 'Seguimiento del Libro', vistas: [{ path: '/libro', label: 'Por hacer' }, { path: '/acuerdos', label: 'Acuerdos' }, { path: '/libro/mis-acciones', label: 'Lo que registré' }, { path: '/libro/panel', label: 'Alertas de mis cursos' }] },
  { titulo: 'Cursos', vistas: [{ path: '/cursos', label: 'Lista' }, { path: '/libro/riesgos', label: 'Riesgos' }, { path: '/libro/sin-reportes', label: 'Registros' }] },
  { titulo: 'Retiros, salidas y enfermería', vistas: [{ path: '/libro/retiros', label: 'Retiros' }, { path: '/libro/salidas', label: 'Salidas pedagógicas' }, { path: '/libro/enfermeria', label: 'Enfermería' }] },
  { titulo: 'Convivencia', vistas: [{ path: '/libro/convivencia', label: 'Planes' }, { path: '/libro/casos', label: 'Casos' }] },
  { titulo: 'Mis apuntes', vistas: [{ path: '/libro/notas', label: 'Notas' }, { path: '/libro/leccionario', label: 'Leccionario' }] },
  { titulo: 'Reuniones', vistas: [{ path: '/libro/reuniones', label: 'Lineales' }, { path: '/libro/reuniones/apoderados', label: 'Apoderados' }, { path: '/libro/reuniones/especiales', label: 'Especiales' }, { path: '/libro/consejo', label: 'Resumen de curso' }] },
  { titulo: 'Informes y certificados', vistas: [{ path: '/libro/informes', label: 'Informes' }, { path: '/libro/informes/presentaciones', label: 'Presentaciones' }, { path: '/libro/informes/certificados', label: 'Certificados' }] },
  { titulo: 'Planificación', vistas: [{ path: '/cronograma', label: 'Año' }, { path: '/planificador', label: 'Unidades' }, { path: '/mi-planificacion', label: 'Clase' }, { path: '/historial-planificacion', label: 'Años anteriores' }] },
  { titulo: 'Reglas del horario', vistas: [{ path: '/mantenimiento/no-lectivas', label: 'Actividades no lectivas' }, { path: '/mantenimiento/fet', label: 'Reglas y excepciones' }, { path: '/mantenimiento/fet-archivo', label: 'Intercambio con FET' }] },
  { titulo: 'Horarios', vistas: [{ path: '/mantenimiento/horarios', label: 'Por curso' }, { path: '/mantenimiento/horario-docente', label: 'Por docente' }, { path: '/mantenimiento/ocupacion', label: 'Por sala' }] },
  { titulo: 'Año, respaldo y plataforma', vistas: [{ path: '/admin/sistema', label: 'Año y respaldo' }, { path: '/admin/cierre', label: 'Cierre y paso de curso' }, { path: '/admin/estado', label: 'Estado de la plataforma' }] },
  { titulo: 'Usuarios y accesos', vistas: [{ path: '/admin/usuarios', label: 'Personas y permisos' }, { path: '/admin/ingresos', label: 'Ingresos' }, { path: '/admin/bitacora', label: 'Bitácora' }] },
];

/**
 * Las secciones de Enfermería y cada informe tienen dirección propia, pero siguen siendo la misma vista; la declaración
 * del seguro es una hoja aparte.
 */
export const vistaDe = (path: string) =>
  path
    .replace(/^(\/libro\/enfermeria)\/(?:atenciones|accidentes|estadisticas|salud)$/, '$1')
    .replace(/^(\/libro\/informes)\/(?!presentaciones$|certificados$).+$/, '$1');

/** Vistas que la persona puede abrir del grupo al que pertenece `path`; nada si es una sola. */
export function grupoDe(path: string, items: NavItem[], profile: 'utp' | 'docente'): Grupo | null {
  const g = GRUPOS.find((x) => (!x.profile || x.profile === profile) && x.vistas.some((v) => v.path === path));
  if (!g) return null;
  const vistas = g.vistas.filter((v) => items.some((i) => i.path === v.path));
  return vistas.length > 1 && vistas.some((v) => v.path === path) ? { ...g, vistas } : null;
}

/** Entradas del menú: sin las ocultas y con una sola por grupo. Una vista suelta conserva su nombre. */
export function entradasDe(items: NavItem[], profile: 'utp' | 'docente'): NavItem[] {
  const hechos = new Set<Grupo>();
  return items.flatMap((i) => {
    if (i.hidden) return [];
    const g = GRUPOS.find((x) => (!x.profile || x.profile === profile) && x.vistas.some((v) => v.path === i.path));
    if (!g) return [i];
    if (hechos.has(g)) return [];
    hechos.add(g);
    const visibles = g.vistas.flatMap((v) => items.find((x) => x.path === v.path) ?? []);
    const primera = visibles[0]!;
    const badge = visibles.find((v) => v.badge)?.badge;
    return [visibles.length > 1 ? { ...primera, label: g.titulo, ...(badge ? { badge } : {}) } : primera];
  });
}

/** Nombre con que se ve una pantalla: «Grupo: vista» si comparte entrada del menú. */
export function nombreDe(item: NavItem, items: NavItem[], profile: 'utp' | 'docente'): string {
  const g = grupoDe(item.path, items, profile);
  return g && !g.tituloPropio ? `${g.titulo}: ${g.vistas.find((v) => v.path === item.path)!.label}` : item.label;
}

/** Entrada del menú que representa a `path` (la primera vista visible de su grupo). */
export function entradaDe(path: string, items: NavItem[], profile: 'utp' | 'docente'): string {
  return grupoDe(path, items, profile)?.vistas[0]!.path ?? path;
}

/** Menú corto: lo de todos los días, igual en las tres aplicaciones. Lo demás queda en «Más». */
const MI_DIA = { path: '/hoy', label: 'Mi día', icon: 'hoy' };
const PLANIFICACION = { path: '/cronograma', label: 'Planificación', icon: 'miplan' };
const ESPACIO = { path: '/pedir-espacio', label: 'Pedir espacio', icon: 'pedir' };
const CORTO: Partial<Record<string, { path: string; label: string; icon: string }[]>> = {
  docente: [MI_DIA, { path: '/cursos', label: 'Mis cursos', icon: 'cursos' }, PLANIFICACION, { path: '/banco', label: 'Material', icon: 'ciclos' }, ESPACIO],
  pie: [MI_DIA, { path: '/cursos', label: 'Mis cursos', icon: 'cursos' }, { path: '/libro/pie', label: 'PIE', icon: 'pie' }, { path: '/libro/entrevistas', label: 'Entrevistas', icon: 'entrevistas' }, PLANIFICACION, ESPACIO],
  convivencia: [MI_DIA, { path: '/libro/convivencia', label: 'Convivencia', icon: 'convivencia' }, { path: '/libro/entrevistas', label: 'Entrevistas', icon: 'entrevistas' }, { path: '/estudiantes', label: 'Estudiantes', icon: 'estudiantes' }, { path: '/libro/asistencia', label: 'Asistencia', icon: 'asistencia' }, { path: '/plan-gestion', label: 'Plan de Gestión de Convivencia', icon: 'plan-gestion' }, ESPACIO],
};

export interface MenuCorto {
  principal: { path: string; label: string; icon: string }[];
  mas: [string, NavItem[]][];
}

/** Docentes, PIE y Convivencia. Quien además gestiona el día (permiso agregado) usa el menú completo. */
export function menuCorto(u: Pick<SessionUser, 'role' | 'perms'>, items: NavItem[]): MenuCorto | null {
  const base = CORTO[u.role];
  if (!base || can(u, 'core.gestion_edit')) return null;
  const visibles = entradasDe(items, 'docente').filter((i) => i.app !== 'admin');
  const principal = base.filter((c) => visibles.some((i) => i.path === c.path));
  const resto = visibles.filter((i) => !principal.some((c) => c.path === i.path));
  return { principal, mas: APPS.map((a): [string, NavItem[]] => [a.label, resto.filter((i) => i.app === a.id)]).filter(([, l]) => l.length > 0) };
}

/** Perfil de vista con que se arma el menú de Actividades: quien no gestiona el día siempre ve el perfil docente. */
export function effectiveProfile(u: Pick<SessionUser, 'role' | 'perms'>, chosen: 'utp' | 'docente'): 'utp' | 'docente' {
  return can(u, 'core.gestion_edit') ? chosen : 'docente';
}

/** Entradas del menú para el perfil de vista (las rutas siguen accesibles por enlace). */
export function forProfile(items: NavItem[], profile: 'utp' | 'docente'): NavItem[] {
  return items.filter((i) => !i.profile || i.profile === profile);
}

/**
 * Aplicaciones del selector con al menos una sección visible para el usuario. Mantenimiento no va ahí:
 * se abre desde el pie del menú lateral de Actividades.
 */
export function appsFor(items: NavItem[]): AppDef[] {
  return APPS.filter((a) => a.id !== 'admin' && items.some((i) => i.app === a.id));
}

/** Aplicación a la que pertenece una ruta (por la sección del menú más larga que la contiene). */
export function appOf(path: string): AppId {
  let best: NavItem | undefined;
  for (const i of NAV) {
    if ((path === i.path || path.startsWith(`${i.path}/`)) && (!best || i.path.length > best.path.length)) best = i;
  }
  return best?.app ?? 'actividades';
}

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Búsqueda rápida: todas las palabras deben aparecer (sin tildes ni mayúsculas). */
export function searchNav(items: NavItem[], query: string): NavItem[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  const enNombre = (i: NavItem) => words.every((w) => norm(i.label).includes(w));
  const hallados = items.filter((i) => {
    const app = APPS.find((a) => a.id === i.app)?.label ?? '';
    const hay = norm(`${i.label} ${app} ${i.section} ${i.keywords ?? ''}`);
    return words.every((w) => hay.includes(w));
  });
  // Primero las secciones que se llaman así; después las que solo lo mencionan.
  return [...hallados.filter(enNombre), ...hallados.filter((i) => !enNombre(i))];
}
