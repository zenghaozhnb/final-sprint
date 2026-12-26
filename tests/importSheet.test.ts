import { describe, expect, it } from 'vitest';
import { buildImportTemplate, parseSpreadsheet } from '../src/lib/import/sheet';

describe('spreadsheet import / template', () => {
  it('round-trips the built-in template with all four supported question types', () => {
    const template = buildImportTemplate();
    const buffer = template.buffer.slice(template.byteOffset, template.byteOffset + template.byteLength) as ArrayBuffer;
    const rows = parseSpreadsheet(buffer, 'template.xlsx');
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.type)).toEqual(['single', 'multiple', 'judge', 'blank']);
    expect(rows[0]).toMatchObject({ answer: ['B'], chapterName: '第一章', typeWasGuessed: false });
    expect(rows[0].options.map((option) => option.text)).toEqual(['4', '7', '9', '10']);
    expect(rows[1].answer).toEqual(['A', 'C']);
    expect(rows[2]).toMatchObject({
      answer: ['A'],
      options: [
        { id: 'A', text: '正确' },
        { id: 'B', text: '错误' },
      ],
    });
    expect(rows[3]).toMatchObject({ answer: ['五四运动', '五四'], options: [] });
  });

  it('accepts a UTF-8 CSV, aliases for headers, and a fallback chapter', () => {
    const csv = [
      '\ufeff类型,题目,选项A,选项B,选项C,选项D,参考答案,解析',
      '单选题,2 + 2 = ?,3,4,5,6,B,基础算术',
      '多选题,以下哪些是偶数？,2,3,4,5,AC,',
      ',地球是圆的吗？,,,,,对,',
      '填空题,水的化学式是?,,,,,H2O,',
    ].join('\r\n');
    const buffer = new TextEncoder().encode(csv).buffer as ArrayBuffer;
    const rows = parseSpreadsheet(buffer, 'students.csv', { chapterName: '默认章节' });
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ type: 'single', answer: ['B'], chapterName: '默认章节', analysis: '基础算术' });
    expect(rows[1]).toMatchObject({ type: 'multiple', answer: ['A', 'C'] });
    expect(rows[2]).toMatchObject({ type: 'judge', answer: ['A'], typeWasGuessed: true });
    expect(rows[3]).toMatchObject({ type: 'blank', answer: ['H2O'] });
  });

  it('chooses sensible types when the type cell is blank', () => {
    const csv = [
      '题型,题干,选项A,选项B,选项C,选项D,答案,章节',
      ',以下哪些是质数？,2,3,4,5,AB,数论',
      ',判断：1 是质数。,,,,,×,数论',
      ',填空：最小的质数是。,,,,,2,数论',
    ].join('\n');
    const buffer = new TextEncoder().encode(csv).buffer as ArrayBuffer;
    const rows = parseSpreadsheet(buffer, 'guess.csv');
    expect(rows[0]).toMatchObject({ type: 'multiple', typeWasGuessed: true, answer: ['A', 'B'] });
    expect(rows[1]).toMatchObject({ type: 'judge', typeWasGuessed: true, answer: ['B'] });
    expect(rows[2]).toMatchObject({ type: 'blank', typeWasGuessed: true, answer: ['2'] });
  });
});
