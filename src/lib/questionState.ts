import type { AttemptResult, AttemptRollback, Question } from '../types';

export interface AttemptOutcome {
  question: Question;
  rollback?: AttemptRollback;
}

function snapshot(question: Question): AttemptRollback {
  return {
    wrongCount: question.wrongCount,
    wrongStatus: question.wrongStatus,
    mastered: question.mastered,
    firstWrongAt: question.firstWrongAt,
    lastWrongAt: question.lastWrongAt,
    lastWrongAnswer: question.lastWrongAnswer,
  };
}

/**
 * Apply the side effects of a *real* submitted answer (not a recite rating).
 * A wrong or partial answer always counts as one wrong event and clears mastery.
 * A fully correct answer only moves pending → corrected; history is preserved.
 */
export function applyAttemptOutcome(
  question: Question,
  result: AttemptResult,
  { now, responseText }: { now: number; responseText: string },
): AttemptOutcome {
  if (result === 'correct') {
    const corrected = question.wrongCount > 0 && question.wrongStatus === 'pending';
    return {
      question: {
        ...question,
        wrongStatus: corrected ? 'corrected' : question.wrongStatus,
        updatedAt: now,
      },
    };
  }

  const rollback = snapshot(question);
  return {
    rollback,
    question: {
      ...question,
      wrongCount: question.wrongCount + 1,
      wrongStatus: 'pending',
      mastered: false,
      firstWrongAt: question.firstWrongAt ?? now,
      lastWrongAt: now,
      lastWrongAnswer: responseText,
      updatedAt: now,
    },
  };
}

/** Undo the side effects of one mistaken grade, e.g. after “我答对了”. */
export function revertAttemptOutcome(question: Question, rollback: AttemptRollback, now: number): Question {
  return { ...question, ...rollback, updatedAt: now };
}

/**
 * Apply a graded recite answer. A correct answer is just "会" and leaves every
 * question state untouched. A wrong or partial answer is "不会": it records a
 * wrong event and clears mastery, but never switches a corrected question back
 * to pending. The rollback snapshot lets a fill-in-the-blank answer be fixed by
 * “我答对了”, just like a real practice attempt.
 */
export function applyReciteOutcome(
  question: Question,
  result: AttemptResult,
  { now, responseText }: { now: number; responseText: string },
): AttemptOutcome {
  if (result === 'correct') return { question: { ...question, updatedAt: now } };

  const rollback = snapshot(question);
  return {
    rollback,
    question: {
      ...question,
      wrongCount: question.wrongCount + 1,
      wrongStatus: question.wrongStatus === 'none' ? 'pending' : question.wrongStatus,
      mastered: false,
      firstWrongAt: question.firstWrongAt ?? now,
      lastWrongAt: now,
      lastWrongAnswer: responseText,
      updatedAt: now,
    },
  };
}

/** “百分百会” is a long-term mastery mark; it never changes correction status. */
export function applyReciteMastery(question: Question, now: number): Question {
  return { ...question, mastered: true, updatedAt: now };
}
