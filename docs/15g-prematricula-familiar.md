# 15g · Prematrícula familiar y proceso del año siguiente (V3.2)

Base técnica lista y **apagada**. No se debe encender hasta que se defina cómo se acredita el apoderado (D-06, sección 5).

## 1. Qué hace

**Inspectoría prepara 2028 con 2027 activo.** En `Matrícula`, el año siguiente tiene su propio panel:

- «Por continuar en 2028» reúne a quienes están activos y todavía no tienen matrícula 2028. No cuenta a 4° Medio.
- La ficha muestra el curso 2027 y sugiere el nivel que sigue. Es una ayuda para escribir; la promoción se decide aparte.
- Formalizar o asignar curso en 2028 no cambia la nómina, el curso ni el estado de 2027. Editar nombre, domicilio o contactos **sí** rige de inmediato, y la ficha lo avisa. Si cambia el apoderado titular o suplente, pide confirmar: también cambia quién puede retirar al estudiante desde ese día.
- Quien se retiró en 2027 y conserva matrícula 2028 queda señalado: si no continúa, hay que retirarla o anularla.
- Con 2028 ya activo, Administración usa «Revisar nómina 2028»: simula el traspaso (`enrollment.activateYear`), muestra los totales y pide confirmar. Repetirlo no duplica.

**La familia declara sus datos**, solo si está habilitado:

1. Inspectoría crea una invitación desde la ficha del estudiante. El código se muestra una sola vez y se entrega por el medio que Dirección autorice.
2. La familia abre `#/prematricula`, escribe el código y completa el formulario. Puede guardar y seguir después.
3. Al enviar, deja de poder editar. Inspectoría compara lo declarado con lo vigente y lo acepta o lo devuelve con un mensaje. Una devuelta se corrige en una versión nueva.
4. Aceptar crea o actualiza la matrícula del año en estado `enviada`, con una versión nueva de la declaración. **No formaliza, no asigna número ni curso y no modifica la ficha del estudiante.** Mientras no se formalice, se puede reabrir.
5. Inspectoría formaliza como siempre.

## 2. Operaciones de `API_CORE`

Todas responden `FORBIDDEN`, antes de leer planillas, si la función está apagada.

| Operación | Quién | Entrada | Salida |
|---|---|---|---|
| `family.status` | Público | `{}` | `{ anio }` |
| `family.open` | Código | `{ codigo }` | `VistaFamilia` |
| `family.save`, `family.submit` | Código | `EnvioFamilia` | `{ rev, estado }` |
| `enrollment.inviteList` | `core.enrollment_read` | `{ anio }` | Estado por estudiante, sin códigos ni contenido |
| `enrollment.inviteCreate` | `core.enrollment_edit` | `{ student_id, anio, anterior, continuar?, dias? }` | `{ id, codigo, vence }` |
| `enrollment.inviteRevoke` | `core.enrollment_edit` | `{ id, expectedRev }` | `{ id, rev, estado }` |
| `enrollment.declarationGet` | `core.enrollment_read` | `{ id }` | Versiones enviadas (nunca un borrador) |
| `enrollment.declarationReview` | `core.enrollment_edit` | `{ id, requestId, expectedRev, decision, mensaje?, expectedEnrollmentRev, expectedStudentRev }` | `{ id, rev, estado }` |

Los tipos están en `backends/shared/prematricula.ts`. `expectedRev` desactualizado responde `CONFLICT` (409). Repetir un `requestId` con el mismo contenido devuelve el mismo resultado; con otro contenido se rechaza.

Tablas de `DB_CORE`: `enrollment_invites` y `enrollment_declarations`. No salen por `sync` para nadie, ni administradores, y no admiten `mutate`.

## 3. Modelo de amenaza

| Riesgo | Control |
|---|---|
| Adivinar un código | 100 bits aleatorios. Diez errores sobre una invitación la bloquean. Hay un tope general de errores cada 10 minutos |
| Leer el código en la planilla o la bitácora | Solo se guarda su HMAC con `JWT_SECRET`. La bitácora anota la invitación, no el código ni los datos declarados |
| Código en historial, `Referer` o registros | Se escribe en un campo y viaja en el cuerpo del `POST`. Nunca va en la dirección ni en el almacenamiento del navegador |
| Usar el código como sesión, o al revés | No es un JWT, y ninguna otra operación lo acepta. Una sesión del personal no abre el formulario |
| Una familia ve datos de otra | El servidor obtiene el estudiante desde la invitación. La familia no envía identificadores |
| Averiguar si un RUN o estudiante existe | No se pregunta RUN. Código desconocido, vencido, revocado o bloqueado dan el mismo mensaje |
| El formulario revela datos del colegio | Muestra solo los nombres y la inicial del apellido. No precarga contactos ni muestra RUN, curso, salud, notas internas o nombre social |
| Cambio de apoderado | Un código nuevo parte de un formulario vacío, salvo que Inspectoría indique que es la misma persona |
| Declarar campos indebidos | Lista cerrada de campos y largos. Salud, curso o número se rechazan |

**Riesgos que quedan:**

- Quien tenga el código puede ver y editar lo declarado: por sí solo no acredita identidad. Es el centro de D-06.
- Alguien que conozca los 5 primeros caracteres de un código puede bloquear esa invitación. No obtiene datos, e Inspectoría crea otra.
- Apps Script no entrega la dirección IP, así que los límites son por código y por colegio, no por equipo. El contador usa caché y es aproximado.
- Un aluvión de errores activa el tope general; los códigos correctos siguen funcionando.
- En un computador compartido hay que presionar «Salir» o cerrar la página.

## 4. Encender, apagar y revocar

**Encender** (solo con D-06 resuelta):

1. Desplegar `api-core` y la web de esta versión.
2. Ejecutar `bootstrapSpreadsheets()` en `api-core`: agrega las dos pestañas.
3. Comprobar que `JWT_SECRET` tenga al menos 32 caracteres.
4. Crear en `api-core` la propiedad `PREMATRICULA_FAMILIAR_ANIO` con el año exacto, por ejemplo `2028`. Solo vale el año activo o el siguiente; cualquier otro valor la deja apagada.
5. Probar con un estudiante ficticio en un ambiente de prueba antes de invitar a una familia.

**Apagar todo:** borrar `PREMATRICULA_FAMILIAR_ANIO`. Rige en la siguiente solicitud y conserva lo declarado. También cierra la revisión en Inspectoría: para terminar de revisar sin nuevas declaraciones, revocar los códigos y apagar al final.

**Cerrar un acceso:** «Revocar código» en la ficha, o «Reemplazar código» para entregar otro. Duran 14 días por defecto y 45 como máximo.

**Invalidar todos los códigos ante una filtración:** apagar primero. Rotar `JWT_SECRET` en los tres servicios los invalida definitivamente, y también cierra las sesiones de todo el personal.

## 5. D-06: decisiones pendientes

**Decidido (02-01-2027):** Inspectoría es la responsable de la prematrícula: invita, entrega los códigos y revisa lo declarado. **Falta definir** cómo acredita la identidad del apoderado; hasta entonces, el acceso familiar sigue apagado.

Lo demás de esta sección no está aprobado. Las opciones no están ordenadas por preferencia. La última columna describe lo que hoy hace el código, no una decisión.

| Tema | Opciones | Hoy |
|---|---|---|
| **Quién puede recibir el código** | a) Solo el apoderado titular registrado · b) También el suplente · c) Madre o padre, aunque no sean apoderados · d) Caso a caso | Sin regla: decide quien crea la invitación |
| **Cómo se acredita** | a) Presencial con documento · b) Llamada a un teléfono ya registrado · c) Correo ya registrado · d) ClaveÚnica u otro servicio, que requiere convenio y desarrollo | Sin comprobación en el sistema |
| **Cómo se entrega** | a) En mano o impreso · b) Correo registrado · c) Mensajería, con el riesgo de reenvío | Inspectoría copia las instrucciones; el sistema no envía nada |
| **Código o enlace** | a) Código escrito a mano · b) Enlace con el código: más cómodo, pero queda en historial y mensajes | Código |
| **Segundo factor** | a) Ninguno · b) Un dato que la familia conozca · c) Código de un uso al correo registrado | Ninguno |
| **Recuperación** | a) Repetir la acreditación inicial · b) Reenviar al mismo medio · c) Solo presencial | Inspectoría reemplaza el código |
| **Vigencia** | a) Días fijos · b) Hasta el cierre del proceso | 14 días, máximo 45 |
| **Conflictos familiares o medidas judiciales** | a) Un solo declarante · b) Revisión de Dirección antes de invitar · c) Proceso solo presencial | Una invitación vigente por estudiante; sin aviso automático |
| **Cuándo rigen los contactos declarados** | a) Al aceptar · b) Al formalizar · c) Al iniciar el año · d) Campo por campo, a criterio de Inspectoría | Quedan en la matrícula y no reemplazan los vigentes (ver sección 6) |
| **Autorizados de retiro** | a) Solo informativos · b) Rigen con firma presencial | Solo informativos: portería usa el Libro de Clases |
| **Valor de los compromisos** | a) Basta la casilla · b) Exigen firma al formalizar | Casilla; la firma se puede pedir en el documento impreso |
| **Conservación** | Plazo para borrar invitaciones y declaraciones no aceptadas | Se conservan |

Registro de la decisión: fecha, responsables, opción por tema y textos de consentimiento aprobados.

## 6. Límites conocidos

- Tras aceptar, la pestaña «Prematrícula» sigue mostrando lo que difiere de la ficha vigente. Falta la acción que lo aplique, a la espera de D-06.
- Si un contacto vigente está **vacío**, guardar o formalizar después la ficha lo completa con lo declarado. Nunca mezcla datos de dos personas.
- No se adjuntan documentos ni se envían correos.
- Un estudiante sin ficha no puede ser invitado: Inspectoría lo ingresa primero.
- «Por continuar» y el nivel sugerido dependen del nombre del curso (`1° Básico A`).
- «Por continuar» no se combina con el filtro de nivel: esos estudiantes todavía no tienen nivel del año siguiente.
- Aceptar reemplaza, en la declaración anual, los contactos que la familia dejó en blanco. La comparación se hace con la ficha vigente, así que no muestra un contacto que estuviera solo en el formulario anterior; esa versión se conserva en «Documentos».
- Formalizar desde Libro → Cargas no avisa si la familia envió una declaración sin revisar. Queda como «Formalizada sin revisar lo declarado» y conserva su contenido, pero ya no se puede aceptar ni devolver.
- «Revisar nómina» puede nombrar entre quienes vuelven a un retirado cuya matrícula es de un curso inactivo. El servidor lo omite: no cambia ningún dato.
