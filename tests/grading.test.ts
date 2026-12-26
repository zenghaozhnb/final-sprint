import { describe, expect, it } from 'vitest';
import { formatAnswer, gradeAnswer, isQuestionGradable, normalizeText } from '../src/lib/grading';
import { makeQuestion } from './helpers';

describe('normalizeText', () => {
  it('去除首尾空格、统一全半角与大小写并压缩空白', () => {
    expect(normalizeText('  ＨｅＬＬｏ   World  ')).toBe('hello world');
    expect(normalizeText('五四运动')).toBe('五四运动');
  });
});

describe('gradeAnswer', () => {
  it('单选题全对才算对', () => {
    const q = makeQuestion({ type: 'single', answer: ['B'] });
    expect(gradeAnswer(q, ['B'])).toBe('correct');
    expect(gradeAnswer(q, ['A'])).toBe('wrong');
    expect(gradeAnswer(q, [])).toBe('wrong');
  });

  it('判断题按选项完全一致判分', () => {
    const q = makeQuestion({
      type: 'judge',
      options: [
        { id: 'A', text: '正确' },
        { id: 'B', text: '错误' },
      ],
      answer: ['A'],
    });
    expect(gradeAnswer(q, ['A'])).toBe('correct');
    expect(gradeAnswer(q, ['B'])).toBe('wrong');
  });

  it('多选题：完全一致才全对，真子集部分正确，有错选则错误', () => {
    const q = makeQuestion({
      type: 'multiple',
      options: ['A', 'B', 'C', 'D'].map((id) => ({ id, text: `选项${id}` })),
      answer: ['A', 'C', 'D'],
    });
    expect(gradeAnswer(q, ['A', 'C', 'D'])).toBe('correct');
    expect(gradeAnswer(q, ['D', 'A', 'C'])).toBe('correct');
    expect(gradeAnswer(q, ['A', 'C'])).toBe('partial');
    expect(gradeAnswer(q, ['A'])).toBe('partial');
    expect(gradeAnswer(q, ['A', 'B'])).toBe('wrong');
    expect(gradeAnswer(q, ['A', 'B', 'C', 'D'])).toBe('wrong');
    expect(gradeAnswer(q, [])).toBe('wrong');
  });

  it('只有多选会出现部分正确', () => {
    const single = makeQuestion({ type: 'single', answer: ['A', 'B'] });
    expect(gradeAnswer(single, ['A'])).toBe('wrong');
  });

  it('填空题接受任一答案并忽略大小写、首尾空格和全半角差异', () => {
    const q = makeQuestion({
      type: 'blank',
      options: [],
      answer: ['1919', '五四运动', 'May Fourth'],
    });
    expect(gradeAnswer(q, ['１９１９'])).toBe('correct');
    expect(gradeAnswer(q, ['  五四运动 '])).toBe('correct');
    expect(gradeAnswer(q, ['may   fourth'])).toBe('correct');
    expect(gradeAnswer(q, ['1918'])).toBe('wrong');
    expect(gradeAnswer(q, ['   '])).toBe('wrong');
  });
});

describe('formatAnswer', () => {
  const multi = makeQuestion({
    type: 'multiple',
    options: ['A', 'B', 'C', 'D'].map((id) => ({ id, text: `选项${id}` })),
    answer: ['A', 'C'],
  });
  it('多选用顿号连接选项字母', () => {
    expect(formatAnswer(multi, ['A', 'C'])).toBe('A、C');
  });
  it('判断题显示为“正确/错误”', () => {
    const judge = makeQuestion({
      type: 'judge',
      options: [
        { id: 'A', text: '正确' },
        { id: 'B', text: '错误' },
      ],
      answer: ['A'],
    });
    expect(formatAnswer(judge, judge.answer)).toBe('正确');
    expect(formatAnswer(judge, ['B'])).toBe('错误');
  });
  it('填空题显示原始答案，多个可接受答案用斜杠分隔；空作答显示为空字符串', () => {
    const blank = makeQuestion({ type: 'blank', options: [], answer: ['1919', '五四运动'] });
    expect(formatAnswer(blank, blank.answer)).toBe('1919 / 五四运动');
    expect(formatAnswer(blank, ['1919'])).toBe('1919');
    expect(formatAnswer(blank, [''])).toBe('');
    expect(formatAnswer(multi, [])).toBe('');
  });
});

describe('isQuestionGradable', () => {
  it('完整题目可判分', () => {
    expect(isQuestionGradable(makeQuestion())).toBe(true);
    expect(isQuestionGradable(makeQuestion({ type: 'blank', options: [], answer: ['五四运动'] }))).toBe(true);
  });
  it('缺答案、答案不在选项里或选项不足不可判分', () => {
    expect(isQuestionGradable(makeQuestion({ answer: [] }))).toBe(false);
    expect(isQuestionGradable(makeQuestion({ answer: ['Z'] }))).toBe(false);
    expect(isQuestionGradable(makeQuestion({ options: [{ id: 'A', text: '唯一' }], answer: ['A'] }))).toBe(false);
    expect(isQuestionGradable(makeQuestion({ type: 'blank', options: [], answer: ['  '] }))).toBe(false);
    expect(isQuestionGradable(makeQuestion({ type: 'single', answer: ['A', 'B'] }))).toBe(false);
  });
  it('图片题即使题干为空，有图片也能人工识别并判分', () => {
    const q = makeQuestion({ stem: '', images: ['data:image/png;base64,AAA'] });
    expect(isQuestionGradable(q)).toBe(true);
    expect(isQuestionGradable(makeQuestion({ stem: '', images: [] }))).toBe(false);
  });
});
