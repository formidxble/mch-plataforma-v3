import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Catalog } from '../../apps/web/src/lib/catalog';
import { cicloSummary, coverageRows, privacyCheck } from '../../apps/web/src/lib/coberturaOa';

const cat = JSON.parse(readFileSync(new URL('../../apps/web/public/catalogo/oa-catalog.json', import.meta.url), 'utf8')) as Catalog;

describe('cobertura OA y verificador ampliado de privacidad', () => {
  it('resume cobertura por unidad y por ciclo considerando solo material activo', () => {
    const materials = [
      { id: 'mat_1', rev: 1, status: 'activo', curso: '4b', asignatura: 'matematica', unidad: '1', ciclo: '1° Ciclo', oas: ['oa_4b_matematica_1'] },
      { id: 'mat_2', rev: 1, status: 'cuarentena', curso: '4b', asignatura: 'matematica', unidad: '1', ciclo: '1° Ciclo', oas: ['oa_4b_matematica_2'] },
    ];
    const rows = coverageRows(cat, materials);
    const u1 = rows.find((r) => r.key === '4b|matematica|1')!;
    expect(u1.covered).toBe(1);
    expect(u1.archivos).toBe(1);
    const [ciclo1] = cicloSummary(cat, materials, ['1° Ciclo']);
    expect(ciclo1).toMatchObject({ ciclo: '1° Ciclo', covered: 1, recursos: 1 });
  });

  it('detecta PACI, PAI y PAEC tanto en el texto como en el nombre del archivo', () => {
    expect(privacyCheck('Documento PACI para adecuación de matemática').map((f) => f.kind)).toContain('plan_nee');
    expect(privacyCheck('', 'PAI_Estudiante_4B.docx').map((f) => f.kind)).toContain('plan_nee');
    expect(privacyCheck('', 'PAEC-2026-copia.pdf').map((f) => f.kind)).toContain('plan_nee');
  });

  it('detecta fichas de observación y retroalimentación de aula en texto y nombre', () => {
    expect(privacyCheck('Ficha de observación de aula primer semestre').map((f) => f.kind)).toContain('observacion_aula');
    expect(privacyCheck('', 'ficha_retroalimentacion_docente.docx').map((f) => f.kind)).toContain('observacion_aula');
    expect(privacyCheck('', 'acompanamiento-al-aula-matematica.pdf').map((f) => f.kind)).toContain('observacion_aula');
  });

  it('detecta términos clínicos ampliados (Conners, anamnesis, psicopedagógica, WISC, fonoaudióloga)', () => {
    expect(privacyCheck('Resultado escala Conners y anamnesis inicial').map((f) => f.kind)).toContain('nee');
    expect(privacyCheck('Evaluación psicopedagógica complementaria').map((f) => f.kind)).toContain('nee');
    expect(privacyCheck('', 'Informe_WISC_IV_Anual.pdf').map((f) => f.kind)).toContain('nee');
    expect(privacyCheck('Derivación a fonoaudióloga escolar').map((f) => f.kind)).toContain('nee');
  });

  it('mantiene detección de RUN, correo, teléfono y ficha sin exponer los datos', () => {
    // El RUN de prueba se arma por partes para respetar la prueba de higiene del repositorio.
    const run = `${['12', '345', '678'].join('.')}-5`;
    const phone = ['+56', '9', '1234', '5678'].join(' ');
    const found = privacyCheck(`Nombre del estudiante: Demo. RUN ${run}, teléfono ${phone}, correo demo@example.cl.`);
    expect(found.map((f) => f.kind).sort()).toEqual(['correo', 'ficha', 'rut', 'telefono']);
    expect(JSON.stringify(found)).not.toContain(run);
    expect(JSON.stringify(found)).not.toContain('demo@example.cl');
  });

  it('no confunde términos comunes ni fechas con datos personales', () => {
    expect(privacyCheck('Nota al pie de página. Prueba de diagnóstico de Lenguaje. Tel. de la biblioteca. Vocabulario: tea, coffee.', 'Guia_20270315.pdf')).toEqual([]);
    expect(privacyCheck('Los estudiantes de pie leen en voz alta.')).toEqual([]);
  });

  it('detecta informes PIE, diagnósticos clínicos, nóminas, certificados y RUN sin puntos', () => {
    const kinds = (t: string, n = '') => privacyCheck(t, n).map((f) => f.kind);
    expect(kinds('Informe PIE del primer semestre')).toEqual(['nee']);
    expect(kinds('', 'informe_pie_4B.docx')).toEqual(['nee']);
    expect(kinds('Diagnóstico de TEA y TEL mixto')).toEqual(['nee']);
    expect(kinds('Nómina de estudiantes 4° básico')).toEqual(['nomina']);
    expect(kinds('', 'Lista_de_curso_2027.xlsx')).toEqual(['nomina']);
    expect(kinds('Certificado anual de estudios')).toEqual(['certificado']);
    expect(kinds(['12345678', '5'].join('-'))).toEqual(['rut']);
    expect(kinds(['12345678', '4'].join('-'))).toEqual([]);
    expect(kinds(`RUT: ${'1234' + '5678'}`)).toEqual(['rut']);
  });

  it('no marca falsos positivos en guías pedagógicas limpias', () => {
    expect(privacyCheck('Guía de fracciones equivalentes para 4° Básico.', 'Guia_U2_Fracciones_4B.docx')).toEqual([]);
    expect(privacyCheck('Retroalimentación grupal de cierre en pizarra.', 'Clase_04_Ecuaciones.pptx')).toEqual([]);
    expect(privacyCheck('Problema de matemática sobre el precio de un teléfono.')).toEqual([]);
  });
});
