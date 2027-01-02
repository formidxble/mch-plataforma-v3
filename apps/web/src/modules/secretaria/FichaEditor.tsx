/** Ficha completa de matrícula (C3): estudiante, familia, emergencias, retiro, datos de matrícula y compromisos. */
import { useId, type ReactNode } from 'react';
import type { Enrollment } from '../../../../../backends/shared/enrollment';
import { navFor } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { Card, Check } from '../../ui/kit';
import { compromisos, DOCUMENTOS_REQUERIDOS } from './impresos';
import { avisoTitular, cursosDeNivel, NIVELES, PERSONAS, personaVacia, texto, TITULO_PERSONA, vacantesCurso, type Autorizado, type ContactoBreve, type Errores, type FichaForm, type PersonaFicha, type QuienFicha } from './matricula';

export function Campo({ label, value, onChange, error, type = 'text', hint, disabled, autoComplete = 'off' }: { label: string; value: string; onChange: (v: string) => void; error?: string | undefined; type?: string; hint?: ReactNode; disabled?: boolean; autoComplete?: string }) {
  const id = useId();
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type={type} value={value} disabled={disabled} autoComplete={autoComplete} aria-invalid={error ? true : undefined} onChange={(e) => onChange(e.target.value)} />
      {hint ? <small className="muted">{hint}</small> : null}
      {error ? <small className="error-text">{error}</small> : null}
    </div>
  );
}

function Lista({ label, value, onChange, children, error, disabled }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode; error?: string | undefined; disabled?: boolean }) {
  const id = useId();
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} disabled={disabled} aria-invalid={error ? true : undefined} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      {error ? <small className="error-text">{error}</small> : null}
    </div>
  );
}

export function etiquetaCurso(curso: Rec, enrollments: Enrollment[], anio: number): string {
  const v = vacantesCurso(curso, enrollments, anio);
  const cupo = !v ? '' : v.libres > 0 ? ` · ${v.libres} vacantes` : v.libres === 0 ? ' · sin vacantes' : ` · excede en ${-v.libres}`;
  return `${texto(curso.name) || curso.id}${cupo}`;
}

interface Props {
  ficha: FichaForm;
  base: FichaForm;
  onChange: (f: FichaForm) => void;
  errores: Errores;
  anio: number;
  cursos: Rec[];
  enrollments: Enrollment[];
  matricula?: Enrollment | undefined;
  /** Alta de un estudiante que no existe: el RUN se escribe aquí. */
  nuevo: boolean;
  bloqueada: boolean;
}

export function FichaEditor({ ficha, base, onChange, errores, anio, cursos, enrollments, matricula, nuevo, bloqueada }: Props) {
  const { user } = useApp();
  const set = (patch: Partial<FichaForm>) => onChange({ ...ficha, ...patch });
  const campo = (k: keyof FichaForm & string, label: string, type?: string) => <Campo label={label} value={ficha[k] as string} onChange={(v) => set({ [k]: v })} error={errores[k]} {...(type ? { type } : {})} />;
  const persona = (q: QuienFicha, k: keyof PersonaFicha, label: string, type?: string) => (
    <Campo label={label} value={ficha[q][k]} onChange={(v) => set({ [q]: { ...ficha[q], [k]: v } })} error={errores[`${q}.${k}`]} {...(type ? { type } : {})} />
  );
  const marcar = (lista: 'aceptaciones' | 'recibidos', codigo: string, v: boolean) => set({ [lista]: v ? [...ficha[lista], codigo] : ficha[lista].filter((x) => x !== codigo) });
  const fija = matricula?.status === 'matriculada' || matricula?.status === 'retirada';
  const opciones = cursosDeNivel(cursos, ficha.nivel);
  const actual = cursos.find((c) => c.id === ficha.course_id);
  const aviso = avisoTitular(base, ficha);
  const veEnfermeria = navFor(user).some((i) => i.path === '/libro/enfermeria');

  return (
    <fieldset className="sec-ficha" disabled={bloqueada}>
      <legend className="sr-only">Ficha de matrícula</legend>

      <Card title="Estudiante">
        <div className="sec-campos">
          <Campo label="RUN o identificador provisorio" value={ficha.rut} onChange={(v) => set({ rut: v })} error={errores.rut} disabled={!nuevo} hint={nuevo ? 'RUN, IPE o pasaporte.' : 'Se cambia con «Corregir RUN», en Movimientos.'} />
          {campo('nombres', 'Nombres')}
          {campo('apellido_paterno', 'Apellido paterno')}
          {campo('apellido_materno', 'Apellido materno')}
          {campo('fecha_nacimiento', 'Fecha de nacimiento', 'date')}
          {campo('sexo', 'Sexo')}
        </div>
      </Card>

      <Card title="Domicilio y contacto">
        <div className="sec-campos">
          {campo('direccion', 'Dirección')}
          {campo('comuna', 'Comuna')}
          {campo('telefono', 'Teléfono del estudiante', 'tel')}
          {campo('correo', 'Correo del estudiante', 'email')}
          {campo('vive_con', 'Vive con')}
        </div>
      </Card>

      {PERSONAS.map((q) => (
        <Card
          key={q}
          title={TITULO_PERSONA[q]}
          actions={
            q === 'titular' ? (
              <span className="row wrap">
                {(['madre', 'padre'] as const).map((es) => (
                  <button key={es} type="button" className="ghost small" disabled={!ficha[es].nombre} onClick={() => set({ titular: { ...ficha[es], parentesco: TITULO_PERSONA[es] } })}>
                    Es {es === 'madre' ? 'la madre' : 'el padre'}
                  </button>
                ))}
                <button type="button" className="ghost small" onClick={() => set({ titular: personaVacia() })}>
                  Es un tercero (limpiar)
                </button>
              </span>
            ) : null
          }
        >
          {q === 'titular' && aviso ? (
            <div className="alert warn" role="alert">
              {aviso}
            </div>
          ) : null}
          <div className="sec-campos">
            {persona(q, 'nombre', 'Nombre completo')}
            {persona(q, 'run', 'RUN o identificador')}
            {persona(q, 'parentesco', 'Parentesco')}
            {persona(q, 'telefono', 'Teléfono', 'tel')}
            {persona(q, 'telefono2', 'Segundo teléfono', 'tel')}
            {persona(q, 'correo', 'Correo', 'email')}
            {persona(q, 'direccion', 'Dirección')}
            {persona(q, 'comuna', 'Comuna')}
          </div>
        </Card>
      ))}

      <Filas<ContactoBreve> titulo="Contactos de emergencia" singular="contacto" filas={ficha.emergencias} vacia={{ nombre: '', parentesco: '', telefono: '' }} columnas={[['nombre', 'Nombre'], ['parentesco', 'Parentesco'], ['telefono', 'Teléfono']]} onChange={(emergencias) => set({ emergencias })} />
      <Filas<Autorizado> titulo="Autorizados para retirar" singular="persona autorizada" filas={ficha.autorizados} vacia={{ nombre: '', parentesco: '', run: '', telefono: '' }} columnas={[['nombre', 'Nombre'], ['parentesco', 'Relación'], ['run', 'RUN o identificador'], ['telefono', 'Teléfono']]} onChange={(autorizados) => set({ autorizados })} />
      <p className="muted small">Los autorizados aquí quedan en la declaración de matrícula; los permisos de retiro en portería se gestionan en el Libro de Clases.</p>

      <div className="alert info">
        Salud, alergias, medicamentos y diagnósticos no se anotan en la matrícula: se gestionan en Enfermería. {veEnfermeria ? <a href="#/libro/enfermeria">Ir a Enfermería</a> : null}
      </div>

      <Card title={`Matrícula ${anio}`}>
        <div className="sec-campos">
          <Lista label="Nivel" value={ficha.nivel} onChange={(v) => set({ nivel: v, course_id: '' })} error={errores.nivel} disabled={fija}>
            <option value="">Sin elegir</option>
            {[...new Set([...NIVELES, ficha.nivel].filter(Boolean))].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Lista>
          <Lista label="Curso (letra)" value={ficha.course_id} onChange={(v) => set({ course_id: v })} disabled={fija}>
            <option value="">Sin letra (por distribuir)</option>
            {[...opciones, ...(actual && !opciones.some((c) => c.id === actual.id) ? [actual] : [])].map((c) => (
              <option key={c.id} value={c.id}>
                {etiquetaCurso(c, enrollments, anio)}
              </option>
            ))}
          </Lista>
          <Campo label="Fecha de matrícula" type="date" value={ficha.fecha_matricula} onChange={(v) => set({ fecha_matricula: v })} error={errores.fecha_matricula} hint={fija ? undefined : 'Se guarda al formalizar la matrícula.'} />
          {campo('fecha_ingreso', 'Fecha de ingreso al colegio', 'date')}
          {campo('procedencia', 'Procedencia')}
          <Campo label="N° de matrícula" value={ficha.numero} onChange={(v) => set({ numero: v })} disabled={!!matricula?.numero} hint={matricula?.numero ? undefined : 'Opcional (solo al formalizar): si queda vacío, se asigna automáticamente.'} />
        </div>
        {fija ? <p className="muted small">El nivel y el curso de una matrícula formalizada se cambian en Movimientos.</p> : null}
      </Card>

      <Card title="Compromisos y documentos">
        <div className="sec-checks">
          {compromisos(anio).map((c) => (
            <Check key={c.codigo} label={`${c.label}${c.obligatorio ? '' : ' (opcional)'}`} checked={ficha.aceptaciones.includes(c.codigo)} onChange={(v) => marcar('aceptaciones', c.codigo, v)} />
          ))}
        </div>
        <h3>Documentos entregados</h3>
        <div className="sec-checks">
          {DOCUMENTOS_REQUERIDOS.map((d) => (
            <Check key={d.codigo} label={d.label} checked={ficha.recibidos.includes(d.codigo)} onChange={(v) => marcar('recibidos', d.codigo, v)} />
          ))}
        </div>
      </Card>
    </fieldset>
  );
}

function Filas<T extends object>({ titulo, singular, filas, vacia, columnas, onChange }: { titulo: string; singular: string; filas: T[]; vacia: T; columnas: [keyof T & string, string][]; onChange: (f: T[]) => void }) {
  return (
    <Card title={titulo}>
      {filas.length === 0 ? <p className="muted">Sin registros.</p> : null}
      {filas.map((fila, i) => (
        <div key={i} className="sec-fila" role="group" aria-label={`${titulo} ${i + 1}`}>
          {columnas.map(([k, label]) => (
            <Campo key={k} label={label} value={texto(fila[k])} onChange={(v) => onChange(filas.map((x, j) => (j === i ? { ...x, [k]: v } : x)))} />
          ))}
          <button type="button" className="ghost small" onClick={() => onChange(filas.filter((_, j) => j !== i))}>
            Quitar
          </button>
        </div>
      ))}
      <button type="button" className="ghost small" onClick={() => onChange([...filas, { ...vacia }])}>
        Agregar {singular}
      </button>
    </Card>
  );
}
