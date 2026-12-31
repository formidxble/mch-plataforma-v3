import { describe, expect, it } from 'vitest';
import { revisarArchivo, textoDeXml } from '../../apps/web/src/lib/revisarArchivo';
import { buildXlsx } from '../../apps/web/src/lib/xlsx';

describe('revisión de privacidad al subir', () => {
  it('lee el texto de un Excel y encuentra lo que no dice el nombre', async () => {
    const bytes = buildXlsx([{ name: 'Hoja', rows: [['Contacto', 'familia.inventada@example.cl']] }] as unknown as Parameters<typeof buildXlsx>[0]);
    const r = await revisarArchivo(new File([bytes as BlobPart], 'Guia_U2.xlsx'));
    expect(r.alcance).toBe('el nombre y el texto');
    expect(r.hallazgos.map((h) => h.kind)).toContain('correo');
  });

  it('de un PDF solo revisa el nombre, y lo dice', async () => {
    const r = await revisarArchivo(new File(['%PDF'], 'Informe PIE anamnesis.pdf'));
    expect(r.alcance).toContain('solo el nombre');
    expect(r.hallazgos.map((h) => h.kind)).toContain('nee');
    expect((await revisarArchivo(new File(['x'], 'roto.docx'))).alcance).toContain('solo el nombre');
  });

  it('separa párrafos de Word y resuelve entidades', () => {
    expect(textoDeXml('<w:p><w:t>Uno &amp; dos</w:t></w:p><w:p><w:t>Tres</w:t></w:p>')).toBe('Uno & dos\nTres\n');
  });
});
