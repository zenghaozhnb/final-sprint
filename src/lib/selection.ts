import type { Question, WrongStatus } from '../types';
import { isQuestionGradable } from './grading';

export interface PracticeFilterOptions {
  subjectId?: string | null;
  chapterIds?: string[];
  includeMastered?: boolean;
}

export interface WrongFilterOptions {
  scope: 'wrong' | 'wrongUncertain';
  status: 'all' | 'pending' | 'corrected';
  subjectId?: string | null;
  chapterIds?: string[];
}

function isLive(question: Question): boolean {
  return question.deletedAt === undefined || question.deletedAt === null;
}

function matchesScope(question: Question, options: { subjectId?: string | null; chapterIds?: string[] }): boolean {
  if (options.subjectId && question.subjectId !== options.subjectId) return false;
  if (options.chapterIds && options.chapterIds.length > 0) {
    if (!question.chapterId || !options.chapterIds.includes(question.chapterId)) return false;
  }
  return true;
}

/** New practice sessions: live, gradable, ordered, optionally including mastered. */
export function selectPracticeQuestions(questions: Question[], options: PracticeFilterOptions = {}): Question[] {
  return questions.filter((question) => {
    if (!isLive(question)) return false;
    if (!isQuestionGradable(question)) return false;
    if (!options.includeMastered && question.mastered) return false;
    return matchesScope(question, options);
  });
}

function matchesStatus(question: Question, status: WrongFilterOptions['status']): boolean {
  if (status === 'all') return true;
  const wanted: WrongStatus = status === 'pending' ? 'pending' : 'corrected';
  return question.wrongCount > 0 && question.wrongStatus === wanted;
}

/**
 * Wrong book / recomposed-paper pool. Mastered questions are deliberately
 * never excluded here: mastery only affects new practice and recitation.
 */
export function selectWrongQuestions(questions: Question[], options: WrongFilterOptions): Question[] {
  return questions
    .filter((question) => {
      if (!isLive(question)) return false;
      const inScope =
        options.scope === 'wrong'
          ? question.wrongCount > 0
          : question.wrongCount > 0 || question.uncertain;
      if (!inScope) return false;
      if (!matchesStatus(question, options.status)) return false;
      return matchesScope(question, options);
    })
    .sort((a, b) => {
      if (b.wrongCount !== a.wrongCount) return b.wrongCount - a.wrongCount;
      if ((b.lastWrongAt ?? 0) !== (a.lastWrongAt ?? 0)) return (b.lastWrongAt ?? 0) - (a.lastWrongAt ?? 0);
      if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
      return a.id.localeCompare(b.id);
    });
}

/** Highest-frequency active wrong questions first. */
export function rankWrongQuestions(questions: Question[], limit?: number): Question[] {
  const ranked = selectWrongQuestions(questions, { scope: 'wrong', status: 'all' });
  return limit === undefined ? ranked : ranked.slice(0, Math.max(0, limit));
}
