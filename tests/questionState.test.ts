import { describe, expect, it } from 'vitest';
import { applyAttemptOutcome, applyReciteMastery, applyReciteOutcome, revertAttemptOutcome } from '../src/lib/questionState';
import { makeQuestion } from './helpers';

describe('applyAttemptOutcome', () => {
  it('首次答错：进入待订正、次数 +1、取消已掌握并记录最后错误答案', () => {
    const q = makeQuestion({ mastered: true });
    const { question, rollback } = applyAttemptOutcome(q, 'wrong', { now: 2000, responseText: 'B' });
    expect(question.wrongCount).toBe(1);
    expect(question.wrongStatus).toBe('pending');
    expect(question.mastered).toBe(false);
    expect(question.firstWrongAt).toBe(2000);
    expect(question.lastWrongAt).toBe(2000);
    expect(question.lastWrongAnswer).toBe('B');
    expect(question.updatedAt).toBe(2000);
    expect(rollback).toMatchObject({ wrongCount: 0, wrongStatus: 'none', mastered: true });
    expect(q.wrongCount).toBe(0);
  });

  it('部分正确按一次错误事件处理', () => {
    const q = makeQuestion({ type: 'multiple', answer: ['A', 'C'] });
    const { question } = applyAttemptOutcome(q, 'partial', { now: 2000, responseText: 'A' });
    expect(question.wrongCount).toBe(1);
    expect(question.wrongStatus).toBe('pending');
    expect(question.lastWrongAnswer).toBe('A');
  });

  it('真正作答全对把待订正改为已订正，错误次数与历史保留', () => {
    const q = makeQuestion({
      wrongCount: 2,
      wrongStatus: 'pending',
      firstWrongAt: 500,
      lastWrongAt: 1500,
      lastWrongAnswer: 'B',
    });
    const { question, rollback } = applyAttemptOutcome(q, 'correct', { now: 3000, responseText: 'A' });
    expect(question.wrongStatus).toBe('corrected');
    expect(question.wrongCount).toBe(2);
    expect(question.firstWrongAt).toBe(500);
    expect(question.lastWrongAt).toBe(1500);
    expect(question.lastWrongAnswer).toBe('B');
    expect(rollback).toBeUndefined();
  });

  it('答对从未错过的题不会把状态变成已订正', () => {
    const q = makeQuestion();
    const { question } = applyAttemptOutcome(q, 'correct', { now: 3000, responseText: 'A' });
    expect(question.wrongStatus).toBe('none');
    expect(question.wrongCount).toBe(0);
  });

  it('已订正后再答错回到待订正，次数累加、首次错误时间不变', () => {
    const q = makeQuestion({
      wrongCount: 2,
      wrongStatus: 'corrected',
      firstWrongAt: 500,
      lastWrongAt: 1500,
      lastWrongAnswer: 'B',
    });
    const { question } = applyAttemptOutcome(q, 'wrong', { now: 4000, responseText: 'A' });
    expect(question.wrongStatus).toBe('pending');
    expect(question.wrongCount).toBe(3);
    expect(question.firstWrongAt).toBe(500);
    expect(question.lastWrongAt).toBe(4000);
    expect(question.lastWrongAnswer).toBe('A');
  });
});

describe('revertAttemptOutcome', () => {
  it('把一次误判的作答副作用完整回滚，便于“我答对了”', () => {
    const before = makeQuestion({
      mastered: true,
      wrongCount: 1,
      wrongStatus: 'corrected',
      firstWrongAt: 500,
      lastWrongAt: 1500,
      lastWrongAnswer: 'B',
    });
    const { question, rollback } = applyAttemptOutcome(before, 'wrong', { now: 2000, responseText: '错答' });
    expect(rollback).toBeDefined();
    const restored = revertAttemptOutcome(question, rollback!, 3000);
    expect(restored).toMatchObject({
      wrongCount: 1,
      wrongStatus: 'corrected',
      mastered: true,
      firstWrongAt: 500,
      lastWrongAt: 1500,
      lastWrongAnswer: 'B',
      updatedAt: 3000,
    });
  });
});

describe('applyReciteOutcome / applyReciteMastery', () => {
  it('答对（会）：只算复习过，不改变错题、订正与掌握状态', () => {
    const q = makeQuestion({ wrongCount: 1, wrongStatus: 'pending', mastered: true });
    const { question: next, rollback } = applyReciteOutcome(q, 'correct', { now: 5000, responseText: 'A' });
    expect(next.wrongCount).toBe(1);
    expect(next.wrongStatus).toBe('pending');
    expect(next.mastered).toBe(true);
    expect(next).not.toBe(q);
    expect(rollback).toBeUndefined();
    expect(q.updatedAt).toBe(100);
  });

  it('答错（不会）：新错题进入待订正并计一次错，记录实际错误答案', () => {
    const q = makeQuestion();
    const { question: next, rollback } = applyReciteOutcome(q, 'wrong', { now: 5000, responseText: 'B' });
    expect(next.wrongCount).toBe(1);
    expect(next.wrongStatus).toBe('pending');
    expect(next.firstWrongAt).toBe(5000);
    expect(next.lastWrongAt).toBe(5000);
    expect(next.lastWrongAnswer).toBe('B');
    expect(rollback).toMatchObject({ wrongCount: 0, wrongStatus: 'none', mastered: false });
  });

  it('部分正确也按不会处理；待订正保持待订正，已订正也保持已订正（背题不改变订正状态）', () => {
    const pending = makeQuestion({ wrongCount: 1, wrongStatus: 'pending', firstWrongAt: 10, lastWrongAt: 20 });
    const p2 = applyReciteOutcome(pending, 'partial', { now: 5000, responseText: 'A' }).question;
    expect(p2.wrongStatus).toBe('pending');
    expect(p2.wrongCount).toBe(2);
    expect(p2.firstWrongAt).toBe(10);
    expect(p2.lastWrongAnswer).toBe('A');

    const corrected = makeQuestion({ wrongCount: 1, wrongStatus: 'corrected', firstWrongAt: 10, lastWrongAt: 20 });
    const c2 = applyReciteOutcome(corrected, 'wrong', { now: 5000, responseText: 'B' }).question;
    expect(c2.wrongStatus).toBe('corrected');
    expect(c2.wrongCount).toBe(2);
    expect(c2.firstWrongAt).toBe(10);
    expect(c2.lastWrongAt).toBe(5000);
  });

  it('答错（不会）：取消原本的百分百会（掌握）标记，并保留可回退快照', () => {
    const q = makeQuestion({ mastered: true });
    const { question, rollback } = applyReciteOutcome(q, 'wrong', { now: 5000, responseText: 'B' });
    expect(question.mastered).toBe(false);
    expect(rollback?.mastered).toBe(true);
  });

  it('百分百会：设置掌握标记，不参与正确率也不改变订正状态', () => {
    const q = makeQuestion({ wrongCount: 1, wrongStatus: 'pending' });
    const next = applyReciteMastery(q, 5000);
    expect(next.mastered).toBe(true);
    expect(next.wrongCount).toBe(1);
    expect(next.wrongStatus).toBe('pending');
    expect(next.updatedAt).toBe(5000);
    expect(next).not.toBe(q);
  });
});
