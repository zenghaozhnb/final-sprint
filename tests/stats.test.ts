import { describe, expect, it } from 'vitest';
import {
  buildHistory,
  computeChapterStats,
  computeDailyActivity,
  computeOverview,
  computeSubjectStats,
} from '../src/lib/stats';
import { makeAttempt, makeChapter, makeQuestion, makeReciteEvent, makeSubject } from './helpers';

const day = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();

describe('computeOverview', () => {
  const questions = [
    makeQuestion({ id: 'q1', mastered: true, wrongCount: 2, wrongStatus: 'corrected' }),
    makeQuestion({ id: 'q2', wrongCount: 1, wrongStatus: 'pending' }),
    makeQuestion({ id: 'q3' }),
    makeQuestion({ id: 'q4' }),
    makeQuestion({ id: 'qDeleted', deletedAt: 1, wrongCount: 5, wrongStatus: 'pending' }),
  ];
  const attempts = [
    makeAttempt({ questionId: 'q1', result: 'wrong', response: ['B'] }),
    makeAttempt({ questionId: 'q1', result: 'correct' }),
    makeAttempt({ questionId: 'q2', result: 'partial' }),
    makeAttempt({ questionId: 'q3', result: 'correct', overridden: true, autoResult: 'wrong' }),
    makeAttempt({ questionId: 'qDeleted', result: 'correct' }),
  ];
  const reciteEvents = [makeReciteEvent({ questionId: 'q4', rating: 'mastered' })];

  it('正确率按累计全部有效作答：全对 / 总次数，重做与改判正确计入', () => {
    const s = computeOverview(questions, attempts, reciteEvents);
    expect(s.totalAttempts).toBe(5);
    expect(s.correctAttempts).toBe(3);
    expect(s.partialAttempts).toBe(1);
    expect(s.wrongAttempts).toBe(1);
    expect(s.accuracy).toBeCloseTo(3 / 5);
  });

  it('进度：至少有作答或背题自评的不重复活跃题；删除题目不进入分母与分子', () => {
    const s = computeOverview(questions, attempts, reciteEvents);
    expect(s.totalQuestions).toBe(4);
    expect(s.reviewedQuestions).toBe(4);
    expect(s.progress).toBe(1);
    expect(s.masteredCount).toBe(1);
    expect(s.totalWrong).toBe(3);
    expect(s.pendingWrong).toBe(1);
    expect(s.correctedWrong).toBe(1);
  });

  it('无数据时正确率与进度为 null', () => {
    const s = computeOverview([], [], []);
    expect(s.accuracy).toBeNull();
    expect(s.progress).toBeNull();
    expect(s.totalQuestions).toBe(0);
  });
});

describe('分科与章节统计', () => {
  const subjects = [makeSubject(), makeSubject({ id: 's2', name: '另一科', order: 1 })];
  const chapters = [makeChapter(), makeChapter({ id: 'c2', name: '第二章', order: 1 })];
  const questions = [
    makeQuestion({ id: 'q1', chapterId: 'c1', mastered: true, wrongCount: 1, wrongStatus: 'pending' }),
    makeQuestion({ id: 'q2', chapterId: 'c2' }),
    makeQuestion({ id: 'q3', chapterId: null }),
    makeQuestion({ id: 'q4', subjectId: 's2', chapterId: null }),
  ];
  const attempts = [
    makeAttempt({ questionId: 'q1', subjectId: 's1', chapterId: 'c1', result: 'correct' }),
    makeAttempt({ questionId: 'q1', subjectId: 's1', chapterId: 'c1', result: 'wrong' }),
    makeAttempt({ questionId: 'q2', subjectId: 's1', chapterId: 'c2', result: 'correct' }),
    makeAttempt({ questionId: 'q4', subjectId: 's2', chapterId: null, result: 'correct' }),
  ];
  const reciteEvents = [makeReciteEvent({ questionId: 'q3', subjectId: 's1', chapterId: null, rating: 'know' })];

  it('按科目计算进度、正确率、错题与掌握', () => {
    const [s1, s2] = computeSubjectStats(subjects, questions, attempts, reciteEvents);
    expect(s1.totalQuestions).toBe(3);
    expect(s1.reviewedQuestions).toBe(3);
    expect(s1.masteredCount).toBe(1);
    expect(s1.attempts).toBe(3);
    expect(s1.correctAttempts).toBe(2);
    expect(s1.accuracy).toBeCloseTo(2 / 3);
    expect(s1.pendingWrong).toBe(1);
    expect(s2.accuracy).toBe(1);
    expect(s2.reviewedQuestions).toBe(1);
  });

  it('按章节计算，并包含未分章的题', () => {
    const stats = computeChapterStats('s1', chapters, questions, attempts, reciteEvents);
    expect(stats.map((st) => [st.chapterId, st.totalQuestions, st.reviewedQuestions])).toEqual([
      ['c1', 1, 1],
      ['c2', 1, 1],
      [null, 1, 1],
    ]);
    expect(stats[0].accuracy).toBe(0.5);
    expect(stats[2].accuracy).toBeNull();
  });
});

describe('computeDailyActivity', () => {
  it('返回含今天在内最近 N 天的作答与背题数量，升序', () => {
    const now = day(2026, 12, 27);
    const attempts = [
      makeAttempt({ createdAt: day(2026, 12, 27, 9) }),
      makeAttempt({ createdAt: day(2026, 12, 27, 10) }),
      makeAttempt({ createdAt: day(2026, 12, 25, 10) }),
      makeAttempt({ createdAt: day(2026, 12, 10, 10) }),
    ];
    const recite = [makeReciteEvent({ createdAt: day(2026, 12, 26) })];
    const activity = computeDailyActivity(attempts, recite, now, 7);
    expect(activity).toHaveLength(7);
    expect(activity[0].date).toBe('2026-12-21');
    expect(activity[6].date).toBe('2026-12-27');
    expect(activity[6]).toMatchObject({ attempts: 2, reviews: 0, total: 2 });
    expect(activity[5]).toMatchObject({ attempts: 0, reviews: 1, total: 1 });
    expect(activity[4]).toMatchObject({ attempts: 1, reviews: 0, total: 1 });
    expect(activity.reduce((n, a) => n + a.total, 0)).toBe(4);
  });
});

describe('buildHistory', () => {
  it('合并真实作答与背题记录，按时间倒序并带上题目快照信息', () => {
    const questions = [makeQuestion({ id: 'q1', stem: '当前题干' })];
    const attempts = [
      makeAttempt({ id: 'a1', questionId: 'q1', createdAt: 1000, questionStem: '作答时的题干', result: 'wrong' }),
      makeAttempt({ id: 'a2', questionId: 'missing', createdAt: 3000, questionStem: '已删除的题' }),
    ];
    const recite = [makeReciteEvent({ id: 'r1', questionId: 'q1', createdAt: 2000, rating: 'mastered' })];
    const history = buildHistory(attempts, recite, questions);
    expect(history.map((h) => h.id)).toEqual(['a2', 'r1', 'a1']);
    expect(history[0].questionStem).toBe('已删除的题');
    expect(history[1]).toMatchObject({ kind: 'recite', rating: 'mastered', questionStem: '当前题干' });
    expect(history[2]).toMatchObject({ kind: 'attempt', result: 'wrong' });
  });
});
