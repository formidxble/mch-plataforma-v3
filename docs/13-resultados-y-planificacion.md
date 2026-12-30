# Resultados que orientan la planificación

Desde el 29-12-2026 el banco de material se desarrolla solo en esta plataforma. El sitio anterior (`mch-material`) queda
como archivo: lo que tenía de nuevo se trajo aquí y no recibe más funciones.

## 1. Tabla `material_reports` (API_MATERIAL 0.7.0, requiere `bootstrap`)

Un registro por resultado agregado. **Nunca lleva estudiantes, nombres, claves de preguntas ni enlaces.** Lo lee quien
tiene `material.view`. Solo entra por importación (`admin.importBatch`, administración o UTP): `mutate` la rechaza.

| `kind` | Clave | Contenido |
| --- | --- | --- |
| `simce` | año, curso evaluado y asignatura (nombre de `estandares_simce`: «Lectura», «Matemática»…) | `puntaje`, `nacional`, `gse`, `dependencia`, `niveles`, `historia[]`, `ejes[]` (0 a 10), `vs_nacional`, `vs_gse`, `vs_anterior`, `nota`, `fuente` |
| `dia` | año, `periodo`, curso, `letra` y asignatura (id del catálogo) | `estudiantes` (cantidad), `niveles` (`I`, `II`, `III`), `avanza`, `logro_promedio`, `ejes[]`, `oas[]` (`oa`, `codigo`, `eje`, `logro`, `preguntas`), `preguntas[]` |
| `importacion` | único | `generado`, `pasos[]`, `detenidos[]`, `por_aprobar`, `grupos[]` |

Los resultados DIA **por estudiante** siguen en el Libro (`results`, docs/09), con su propio permiso. Las dos fuentes no
se mezclan.

La lectura está en `apps/web/src/lib/informesMaterial.ts`.

## 2. Reglas

- El DIA es formativo: los cursos se ordenan por nivel, letra y asignatura; no hay ranking ni se comparan secciones
  paralelas entre sí.
- **Logro de un OA:** su medición más reciente, promediando las secciones según su cantidad de estudiantes. Una medición
  antigua no se mezcla con otra nueva.
- Un OA es **crítico** bajo 50 % de logro. Con 1 o 2 preguntas la señal es débil y se dice.
- «Con material» son los recursos publicados del banco que llevan ese OA.

## 3. Dónde se usan

- **Resultados DIA y SIMCE** (`/resultados-dia`): panorama, SIMCE, DIA por curso, prioridades por OA, mapa por nivel e
  importación de material.
- **Trayectorias SIMCE → Camino al estándar:** resultado, eje más bajo, habilidades y OA con y sin material.
- **Planificador:** cada OA muestra su logro DIA, el material disponible, sus estándares y en qué unidad se planificó
  antes. Los OA de una unidad se pueden tomar del programa o del historial, y un OA puede ser el objetivo de una clase.
- **Planificador, estándares SIMCE:** los OA se pueden buscar por estándar; la unidad muestra a qué estándares tributa,
  el tipo de vínculo, la habilidad, desde qué nivel se exige y qué pide cada nivel. En cada clase se puede tomar la
  evaluación de un estándar y la sugerencia para guías de un OA. Lógica en `apps/web/src/lib/estandaresPlan.ts`.
- **Cronograma anual:** los meses y clases previstas se pueden traer del año anterior.

## 4. Traer los datos

```bash
node scripts/material/traer-banco-anterior.ts --origen <carpeta public/data del sitio anterior>
node scripts/migracion/importar.ts --tabla materials --archivo datos/convertido/etapa8/materials.json
node scripts/migracion/importar.ts --tabla material_reports --archivo datos/convertido/etapa8/material_reports.json
```

El primer comando solo agrega materiales que no estaban en `datos/convertido/materials.json`: no toca los que ya se
cargaron ni las reubicaciones hechas en la plataforma. Los identificadores son estables, así que repetir no duplica.

## 5. OA por estándar

Los 871 vínculos OA–estándar (421 OA, 155 estándares) están en `oa-catalog.json` y coinciden uno a uno, con su tipo de
vínculo, con el Excel «OA por estándar» del sitio anterior. Las 421 sugerencias para guías de ese Excel están en
`apps/web/public/catalogo/oa-sugerencias.json` (identificador del OA → texto).

**Validación pendiente:** los vínculos vienen de la aplicación anterior y no se han cotejado con los PDF oficiales de los
Estándares de Aprendizaje.
