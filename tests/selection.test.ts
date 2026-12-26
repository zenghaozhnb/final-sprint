import { describe, expect, it } from 'vitest';
import { rankWrongQuestions, selectPracticeQuestions, selectWrongQuestions } from '../src/lib/selection';
import { makeQuestion } from './helpers';

describe('selectPracticeQuestions', () => {
  it('按科目、章节筛选，排除删除、不可判分与已掌握（默认）', () => {
    const questions = [
      makeQuestion({ id: 'ok1', chapterId: 'c1' }),
      makeQuestion({ id: 'ok2', chapterId: 'c2', subjectId: 's2' }),
      makeQuestion({ id: 'mastered', mastered: true }),
      makeQuestion({ id: 'deleted', deletedAt: 999 }),
      makeQuestion({ id: 'incomplete', answer: [] }),
      makeQuestion({ id: 'wrongButOk', wrongCount: 3, wrongStatus: 'pending' }),
    ];
    expect(selectPracticeQuestions(questions).map((q) => q.id)).toEqual(['ok1', 'ok2', 'wrongButOk']);
    expect(selectPracticeQuestions(questions, { subjectId: 's1' }).map((q) => q.id)).toEqual(['ok1', 'wrongButOk']);
    expect(selectPracticeQuestions(questions, { chapterIds: ['c2'] }).map((q) => q.id)).toEqual(['ok2']);
    expect(selectPracticeQuestions(questions, { includeMastered: true }).map((q) => q.id)).toContain('mastered');
  });

  it('保持原题库顺序', () => {
    const questions = ['q3', 'q1', 'q2'].map((id) => makeQuestion({ id }));
    expect(selectPracticeQuestions(questions).map((q) => q.id)).toEqual(['q3', 'q1', 'q2']);
  });
});

describe('selectWrongQuestions', () => {
  const questions = [
    makeQuestion({ id: 'w1', wrongCount: 1, wrongStatus: 'pending', lastWrongAt: 100 }),
    makeQuestion({ id: 'w2', wrongCount: 3, wrongStatus: 'pending', lastWrongAt: 200 }),
    makeQuestion({ id: 'w3', wrongCount: 1, wrongStatus: 'corrected', lastWrongAt: 300 }),
    makeQuestion({ id: 'm1', uncertain: true }),
    makeQuestion({ id: 'none', lastWrongAt: 999 }),
    makeQuestion({ id: 'gone', wrongCount: 9, wrongStatus: 'pending', deletedAt: 1 }),
  ];

  it('只看错题：按错误次数降序，同次数按最近错误时间降序', () => {
    expect(selectWrongQuestions(questions, { scope: 'wrong', status: 'all' }).map((q) => q.id)).toEqual([
      'w2',
      'w3',
      'w1',
    ]);
  });

  it('错题 + 不确定题包含只标了 M 的题；已掌握不影响错题范围', () => {
    const mastered = makeQuestion({ id: 'wMastered', wrongCount: 2, wrongStatus: 'pending', mastered: true });
    const list = selectWrongQuestions([...questions, mastered], { scope: 'wrongUncertain', status: 'all' });
    expect(list.map((q) => q.id)).toEqual(['w2', 'wMastered', 'w3', 'w1', 'm1']);
  });

  it('支持仅待订正 / 已订正、科目与章节筛选', () => {
    expect(selectWrongQuestions(questions, { scope: 'wrong', status: 'pending' }).map((q) => q.id)).toEqual([
      'w2',
      'w1',
    ]);
    expect(selectWrongQuestions(questions, { scope: 'wrongUncertain', status: 'pending' }).map((q) => q.id)).toEqual([
      'w2',
      'w1',
    ]);
    expect(selectWrongQuestions(questions, { scope: 'wrong', status: 'corrected' }).map((q) => q.id)).toEqual(['w3']);
    const otherSubject = makeQuestion({ id: 's2wrong', subjectId: 's2', wrongCount: 1, wrongStatus: 'pending' });
    expect(selectWrongQuestions([...questions, otherSubject], { scope: 'wrong', status: 'all', subjectId: 's2' }).map((q) => q.id)).toEqual(['s2wrong']);
    expect(selectWrongQuestions(questions, { scope: 'wrongUncertain', status: 'all', chapterIds: ['cX'] })).toEqual([]);
  });

  it('rankWrongQuestions 按频次取前 N 个活跃错题', () => {
    expect(rankWrongQuestions(questions, 2).map((q) => q.id)).toEqual(['w2', 'w3']);
  });
});
