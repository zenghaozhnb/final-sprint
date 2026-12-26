import type { AttemptResult, AttemptRollback, Question, ReciteRating } from '../types';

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
 * Apply a recitation self-rating. Ratings affect progress via ReciteEvent, never
 * accuracy. "不会" adds a wrong event but keeps a corrected question corrected.
 */
export function applyReciteRating(question: Question, rating: ReciteRating, now: number): Question {
  if (rating === 'know') return { ...question, updatedAt: now };

  if (rating === 'mastered') {
    return { ...question, mastered: true, updatedAt: now };
  }

  return {
    ...question,
    wrongCount: question.wrongCount + 1,
    wrongStatus: question.wrongStatus === 'none' ? 'pending' : question.wrongStatus,
    mastered: false,
    firstWrongAt: question.firstWrongAt ?? now,
    lastWrongAt: now,
    lastWrongAnswer: '背题自评：不会',
    updatedAt: now,
  };
}
