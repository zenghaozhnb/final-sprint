import mammoth from 'mammoth';
import { parseTextQuestions, type ImportRow, type ParseTextOptions } from './textParser';

/**
 * Convert mammoth's HTML to plain text while turning every embedded image into
 * a [[FSIMAGE:n]] marker. Markers let the shared question parser attach a
 * picture to the question it belongs to, in document order.
 */
export function htmlToMarkedText(html: string): { text: string; images: string[] } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style').forEach((node) => node.remove());
  const images: string[] = [];
  doc.querySelectorAll('img').forEach((image) => {
    const src = image.getAttribute('src')?.trim() ?? '';
    if (!src) {
      image.remove();
      return;
    }
    const index = images.length;
    images.push(src);
    image.replaceWith(doc.createTextNode(`\n[[FSIMAGE:${index}]]\n`));
  });
  // Keep table cells from running into each other (useful when a teacher's
  // document uses a simple two-column "题 / 答" table rather than numbering).
  doc.querySelectorAll('td,th').forEach((cell) => cell.appendChild(doc.createTextNode('\t')));
  doc.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,tr,div').forEach((element) => {
    element.appendChild(doc.createTextNode('\n'));
  });
  let text = doc.body.textContent ?? '';
  text = text.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return { text: text.trim(), images };
}

export type ParseDocxOptions = Pick<ParseTextOptions, 'chapterName'>;

/** Extract text, tables, options, answers and inline images from a .docx. */
export async function parseDocx(
  buffer: ArrayBuffer,
  sourceFile = '题库.docx',
  options: ParseDocxOptions = {},
): Promise<ImportRow[]> {
  const result = await mammoth.convertToHtml(
    { arrayBuffer: buffer },
    { convertImage: mammoth.images.dataUri },
  );
  const { text, images } = htmlToMarkedText(result.value);
  if (!text && images.length === 0) return [];
  return parseTextQuestions(text, sourceFile, {
    chapterName: options.chapterName,
    markerImages: images,
  });
}
