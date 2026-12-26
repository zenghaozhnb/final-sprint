import JSZip from 'jszip';
import { parseTextQuestions, type ImportRow, type ParseTextOptions } from './textParser';

const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  emf: 'image/x-emf',
  wmf: 'image/x-wmf',
};

function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function resolveZipPath(baseDir: string, target: string): string {
  const parts = target.startsWith('/') ? [] : baseDir.split('/');
  for (const part of target.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function paragraphText(paragraph: Element): string {
  let text = '';
  const nodes = paragraph.getElementsByTagNameNS(A_NS, '*');
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node.localName === 't') text += node.textContent ?? '';
    else if (node.localName === 'br') text += '\n';
  }
  return text.replace(/\u00a0/g, ' ').trim();
}

/**
 * A slide is usually one question. Turn DrawingML paragraphs into text lines
 * and replace each embedded picture with a marker + data URL, so the shared
 * text parser can decide whether the picture is part of a stem or an option.
 */
export function slideXmlToMarkedLines(
  slideXml: string,
  relationships: Map<string, string>,
): { lines: string[]; images: string[] } {
  const doc = new DOMParser().parseFromString(slideXml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('无法解析该幻灯片的 XML');
  }
  const lines: string[] = [];
  const images: string[] = [];
  const elements = doc.getElementsByTagName('*');
  for (let index = 0; index < elements.length; index += 1) {
    const element = elements[index];
    const isParagraph = element.localName === 'p' && element.namespaceURI === A_NS;
    const isPicture = element.localName === 'pic';
    if (!isParagraph && !isPicture) continue;
    if (isParagraph) {
      const text = paragraphText(element);
      if (text) lines.push(...text.split('\n'));
    }
    // Pictures are normally siblings of text paragraphs inside p:spTree, not
    // children of a:p; visit both kinds of node in document order.
    const blips = element.getElementsByTagNameNS(A_NS, 'blip');
    for (let blipIndex = 0; blipIndex < blips.length; blipIndex += 1) {
      const rid = blips[blipIndex].getAttributeNS(R_NS, 'embed') ?? blips[blipIndex].getAttribute('r:embed');
      if (!rid) continue;
      const dataUrl = relationships.get(rid);
      if (!dataUrl) continue;
      lines.push(`[[FSIMAGE:${images.length}]]`);
      images.push(dataUrl);
    }
  }
  return { lines, images };
}

async function readRelationships(zip: JSZip, relsPath: string, baseDir: string): Promise<Map<string, string>> {
  const relationships = new Map<string, string>();
  const file = zip.file(relsPath);
  if (!file) return relationships;
  const xml = await file.async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const entries = doc.getElementsByTagName('Relationship');
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const id = entry.getAttribute('Id');
    const target = entry.getAttribute('Target');
    const type = entry.getAttribute('Type') ?? '';
    if (!id || !target || entry.getAttribute('TargetMode') === 'External') continue;
    if (!type.endsWith('/image') && !IMAGE_MIME[extensionOf(target)]) continue;
    const partPath = resolveZipPath(baseDir, target);
    const media = zip.file(partPath);
    if (!media) continue;
    const mime = IMAGE_MIME[extensionOf(partPath)] ?? 'application/octet-stream';
    const base64 = await media.async('base64');
    relationships.set(id, `data:${mime};base64,${base64}`);
  }
  return relationships;
}

export type ParsePptxOptions = Pick<ParseTextOptions, 'chapterName'>;

/** Extract questions from .pptx slides, in numeric slide order. */
export async function parsePptx(
  buffer: ArrayBuffer,
  sourceFile = '课件.pptx',
  options: ParsePptxOptions = {},
): Promise<ImportRow[]> {
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((left, right) => {
      const a = Number(/(\d+)\.xml$/.exec(left)?.[1] ?? 0);
      const b = Number(/(\d+)\.xml$/.exec(right)?.[1] ?? 0);
      return a - b;
    });
  const rows: ImportRow[] = [];
  for (const slideName of slideNames) {
    const slideFile = zip.file(slideName);
    if (!slideFile) continue;
    const slideBase = slideName.split('/').pop() ?? slideName;
    const relationships = await readRelationships(zip, `ppt/slides/_rels/${slideBase}.rels`, 'ppt/slides');
    let marked: { lines: string[]; images: string[] };
    try {
      marked = slideXmlToMarkedLines(await slideFile.async('string'), relationships);
    } catch {
      // A damaged slide should not make the whole import fail. A later pass
      // could render it with PDF/OCR fallback; for now simply skip it.
      continue;
    }
    if (!marked.lines.some((line) => line.trim())) continue;
    const slideRows = parseTextQuestions(marked.lines.join('\n'), sourceFile, {
      chapterName: options.chapterName,
      markerImages: marked.images,
    });
    rows.push(...slideRows);
  }
  return rows;
}
