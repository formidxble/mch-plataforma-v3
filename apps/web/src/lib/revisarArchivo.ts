/**
 * Revisión de privacidad al subir: lee en el navegador el nombre y, en Word, Excel, PowerPoint y texto, también el
 * contenido. Nada se envía. De PDF e imágenes solo se puede revisar el nombre, y así se informa.
 */
import { privacyCheck, type PrivacyFinding } from './coberturaOa';
import { leerZip } from './xlsxLeer';

export interface RevisionArchivo {
  hallazgos: PrivacyFinding[];
  /** Qué se alcanzó a revisar, para decirlo tal cual. */
  alcance: string;
}

const PARTES = /^(word\/(document|header\d*|footer\d*|footnotes|comments)\.xml|xl\/sharedStrings\.xml|xl\/worksheets\/[^/]+\.xml|ppt\/(slides|notesSlides)\/[^/]+\.xml)$/;
const MAX_TEXTO = 2_000_000;

/** Texto de un XML de Office: un párrafo, celda o diapositiva por línea. */
export function textoDeXml(xml: string): string {
  return xml
    .replace(/<\/(w:p|a:p|si|c|row)>|<(w:br|w:tab|a:br)\b[^>]*\/>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/\n{2,}/g, '\n');
}

export async function textoDeArchivo(file: File): Promise<string | null> {
  if (/\.(txt|csv|md)$/i.test(file.name) || file.type.startsWith('text/')) return (await file.text()).slice(0, MAX_TEXTO);
  if (!/\.(docx|xlsx|pptx)$/i.test(file.name)) return null;
  try {
    const partes = await leerZip(new Uint8Array(await file.arrayBuffer()), (n) => PARTES.test(n));
    if (!partes.size) return null;
    const dec = new TextDecoder();
    return [...partes.values()].map((b) => textoDeXml(dec.decode(b))).join('\n').slice(0, MAX_TEXTO);
  } catch {
    return null;
  }
}

export async function revisarArchivo(file: File): Promise<RevisionArchivo> {
  const texto = await textoDeArchivo(file);
  return { hallazgos: privacyCheck(texto ?? '', file.name), alcance: texto === null ? 'solo el nombre (el contenido debe mirarlo usted)' : 'el nombre y el texto' };
}
