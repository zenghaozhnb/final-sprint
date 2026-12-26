import { describe, expect, it } from 'vitest';
import { parseTextQuestions } from '../src/lib/import/textParser';

describe('parseTextQuestions', () => {
  it('parses numbered questions grouped under type headings', () => {
    const rows = parseTextQuestions(
      [
        '一、单选题（每题 2 分）',
        '1. 下列哪个是数据结构？',
        'A. 数组',
        'B. 内存',
        'C. 屏幕',
        'D. 键盘',
        '【答案】A',
        '解析：数组是最基本的数据结构。',
        '',
        '二、多选题',
        '2、以下属于操作系统的有（多选）',
        'A、Windows',
        'B、Linux',
        'C．macOS',
        'D）BIOS',
        '答案：A、B、C',
        '',
        '三、判断题',
        '3. TCP 是面向连接的协议。',
        '答案：√',
        '',
        '四、填空题',
        '4. 1919 年爆发了 ______ 运动。',
        '答案：五四运动|五四',
      ].join('\n'),
      'test.docx',
    );

    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      type: 'single',
      stem: '下列哪个是数据结构？',
      answer: ['A'],
      analysis: '数组是最基本的数据结构。',
      sourceFile: 'test.docx',
    });
    expect(rows[0].options).toEqual([
      { id: 'A', text: '数组' },
      { id: 'B', text: '内存' },
      { id: 'C', text: '屏幕' },
      { id: 'D', text: '键盘' },
    ]);
    expect(rows[1]).toMatchObject({ type: 'multiple', answer: ['A', 'B', 'C'] });
    expect(rows[1].stem).toBe('以下属于操作系统的有');
    expect(rows[2].type).toBe('judge');
    expect(rows[2].options).toEqual([
      { id: 'A', text: '正确' },
      { id: 'B', text: '错误' },
    ]);
    expect(rows[2].answer).toEqual(['A']);
    expect(rows[3]).toMatchObject({ type: 'blank', answer: ['五四运动', '五四'] });
  });

  it('guesses types when no type heading exists', () => {
    const rows = parseTextQuestions(
      [
        '1.（多选）以下哪些是编程语言？',
        'A. TypeScript',
        'B. HTML',
        'C. Python',
        'D. CSS',
        '答案：AC',
        '2. 地球是太阳系的行星。',
        '答案：对',
        '3. 水的化学式是 ____。',
        '答案：H2O',
      ].join('\n'),
    );
    expect(rows.map((row) => row.type)).toEqual(['multiple', 'judge', 'blank']);
    expect(rows[0].answer).toEqual(['A', 'C']);
    expect(rows[0].stem).toBe('以下哪些是编程语言？');
    expect(rows[1]).toMatchObject({ typeWasGuessed: true, answer: ['A'] });
    expect(rows[2]).toMatchObject({ typeWasGuessed: true, answer: ['H2O'] });
  });

  it('extracts options and answers placed on the stem line', () => {
    const rows = parseTextQuestions(
      '1. 下列哪个是质数？ A. 4 B. 7 C. 9 D. 10 答案：B\n2. 2 的平方是（ ）\nA. 2\nB. 4\n答案：B',
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].stem).toBe('下列哪个是质数？');
    expect(rows[0].options.map((option) => option.text)).toEqual(['4', '7', '9', '10']);
    expect(rows[0].answer).toEqual(['B']);
    expect(rows[1].stem).toBe('2 的平方是（ ）');
    expect(rows[1].answer).toEqual(['B']);
  });

  it('keeps wrapped option / analysis text and ignores text after the answer', () => {
    const rows = parseTextQuestions(
      [
        '1. 关于 HTTP 的说法，正确的是',
        'A. HTTP 是无状态协议',
        '并且默认端口是 80',
        'B. HTTP 只能传输文本',
        '答案：A',
        '来源：课堂笔记',
        '解析：HTTP 本身不保存状态。',
        '它使用 TCP 80 端口。',
      ].join('\n'),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].options[0].text).toBe('HTTP 是无状态协议\n并且默认端口是 80');
    expect(rows[0].analysis).toBe('HTTP 本身不保存状态。\n它使用 TCP 80 端口。');
    expect(rows[0].stem).not.toContain('来源');
  });

  it('supports blank-line separated unnumbered questions and preserves image markers', () => {
    const rows = parseTextQuestions(
      '下面哪个是偶数？\nA. 3\nB. 4\n答案：B\n\n下列哪个是奇数？\nA. 2\nB. 5\n答案：B',
      '粘贴文本',
      { markerImages: ['data:image/png;base64,AAA', 'data:image/png;base64,BBB'] },
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].answer).toEqual(['B']);
    expect(rows[1].stem).toBe('下列哪个是奇数？');

    const imageRows = parseTextQuestions(
      '1. 如图所示\n[[FSIMAGE:0]]\nA. 1\nB. 2\n答案：A',
      '图片',
      { markerImages: ['data:image/png;base64,AAA'] },
    );
    expect(imageRows[0].images).toEqual(['data:image/png;base64,AAA']);
  });

  it('keeps an unparseable passage as an incomplete row instead of losing it', () => {
    const rows = parseTextQuestions('这是一段没有选项和答案的原始材料。', 'ocr-image');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'blank', answer: [], stem: '这是一段没有选项和答案的原始材料。' });
  });
});
