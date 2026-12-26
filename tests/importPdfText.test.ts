import { describe, expect, it } from 'vitest';
import {
  countMeaningfulChars,
  groupTextItemsIntoLines,
  hasUsableTextLayer,
  rawPdfItemsToTextItems,
} from '../src/lib/import/pdfText';

describe('PDF text-layer helpers', () => {
  it('extracts positioned strings from pdf.js-like items and skips non-text items', () => {
    const items = rawPdfItemsToTextItems([
      { str: '1. 下', transform: [10, 0, 0, 10, 40, 700], width: 30, height: 10 },
      { str: '', transform: [10, 0, 0, 10, 70, 700], width: 10, height: 10 },
      { type: 'beginMarkedContent' },
      { str: '列说法', transform: [10, 0, 0, 10, 72, 700], width: 30 },
      { str: 'bad', transform: [1, 0, 0] },
    ]);
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({ str: '1. 下', x: 40, y: 700, width: 30, height: 10 });
    expect(items[1].x).toBe(72);
  });

  it('groups fragments by visual line and joins CJK pieces without extra spaces', () => {
    const lines = groupTextItemsIntoLines([
      { str: 'A. 极限', x: 40, y: 650, width: 40, height: 10 },
      { str: '列说法正确的是（ ）', x: 70, y: 700, width: 100, height: 10 },
      { str: '1. 下', x: 40, y: 700, width: 30, height: 10 },
      { str: '的', x: 44, y: 650, width: 6, height: 10 },
      { str: '定义', x: 50, y: 650, width: 10, height: 10 },
      { str: 'B. 连续', x: 40, y: 630, width: 45, height: 10 },
    ]);
    expect(lines).toEqual(['1. 下列说法正确的是（ ）', 'A. 极限的定义', 'B. 连续']);
  });

  it('adds a word boundary between distant Latin fragments and ignores near-touching ones', () => {
    const lines = groupTextItemsIntoLines([
      { str: 'Hello', x: 10, y: 100, width: 24, height: 10 },
      { str: 'world', x: 38, y: 100, width: 24, height: 10 },
      { str: 'foo', x: 10, y: 80, width: 15, height: 10 },
      { str: 'bar', x: 25, y: 80, width: 15, height: 10 },
    ]);
    expect(lines).toEqual(['Hello world', 'foobar']);
  });

  it('decides whether a text layer is usable', () => {
    expect(countMeaningfulChars(['一、 选择题', '   '])).toBe(5);
    expect(hasUsableTextLayer(['扫描件第 1 页'])).toBe(false);
    expect(hasUsableTextLayer(['1. 下列说法正确的是（ ）'])).toBe(true);
  });
});
