/** Pure text-layer helpers for PDFs. Kept separate from pdf.js so they are easy to unit test. */

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RawPdfTextLike {
  [key: string]: unknown;
  str?: unknown;
  transform?: unknown;
  width?: unknown;
  height?: unknown;
}

/** Convert pdf.js text-content items into the small shape used for line grouping. */
export function rawPdfItemsToTextItems(items: readonly RawPdfTextLike[]): PdfTextItem[] {
  const result: PdfTextItem[] = [];
  for (const item of items) {
    if (typeof item.str !== 'string' || item.str.length === 0) continue;
    if (!Array.isArray(item.transform) || item.transform.length < 6) continue;
    const transform = item.transform;
    const x = Number(transform[4]);
    const y = Number(transform[5]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const height = Math.abs(Number(transform[3]) || Number(item.height) || 10);
    const width = Number(item.width) || 0;
    result.push({ str: item.str.replace(/\u00a0/g, ' '), x, y, width: width > 0 ? width : 0, height });
  }
  return result;
}

const CJK_CHAR = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;

function needsSpace(leftChar: string, rightChar: string, gap: number, height: number): boolean {
  const safeHeight = height > 0 ? height : 10;
  if (gap <= safeHeight * 0.22) return false;
  if (CJK_CHAR.test(leftChar) || CJK_CHAR.test(rightChar)) return gap > safeHeight * 0.8;
  return gap > safeHeight * 0.18;
}

/**
 * Group PDF text fragments into visual lines (top-to-bottom, then left-to-right).
 * CJK text is joined without artificial spaces unless the visual gap is large.
 */
export function groupTextItemsIntoLines(items: readonly PdfTextItem[]): string[] {
  const sorted = items
    .filter((item) => item.str.trim().length > 0)
    .slice()
    .sort((left, right) => right.y - left.y || left.x - right.x);
  const lines: { y: number; height: number; items: PdfTextItem[] }[] = [];
  for (const item of sorted) {
    const tolerance = Math.max(2, Math.max(item.height, 10) * 0.45);
    const current = lines[lines.length - 1];
    if (current && Math.abs(item.y - current.y) <= tolerance) {
      current.items.push(item);
      current.height = Math.max(current.height, item.height);
    } else {
      lines.push({ y: item.y, height: item.height, items: [item] });
    }
  }
  return lines.map((line) => {
    const parts = line.items.slice().sort((left, right) => left.x - right.x);
    let text = '';
    let rightEdge: number | undefined;
    let lastHeight = 10;
    for (const part of parts) {
      let fragment = part.str.replace(/[\r\n]+/g, ' ').replace(/[ \t]{2,}/g, ' ');
      if (rightEdge !== undefined) {
        const gap = part.x - rightEdge;
        const previousChar = text.slice(-1);
        const nextChar = fragment.trimStart().slice(0, 1);
        if (previousChar && nextChar && needsSpace(previousChar, nextChar, gap, Math.max(lastHeight, part.height))) {
          text = `${text.trimEnd()} `;
        }
      }
      text += fragment;
      rightEdge = part.x + part.width;
      lastHeight = part.height;
    }
    return text.replace(/[ \t]+/g, ' ').trim();
  }).filter(Boolean);
}

export const MIN_TEXT_LAYER_CHARS = 12;

export function countMeaningfulChars(lines: readonly string[]): number {
  return lines.join('').replace(/\s/g, '').length;
}

export function hasUsableTextLayer(lines: readonly string[]): boolean {
  return countMeaningfulChars(lines) >= MIN_TEXT_LAYER_CHARS;
}
