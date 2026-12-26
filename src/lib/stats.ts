import type {
  Attempt,
  AttemptResult,
  Chapter,
  Question,
  ReciteEvent,
  ReciteRating,
  Subject,
} from '../types';

function isLive(question: Question): boolean {
  return question.deletedAt === undefined || question.deletedAt === null;
}

function accuracy(correct: number, total: number): number | null {
  return total > 0 ? correct / total : null;
}

function ratio(part: number, total: number): number | null {
  return total > 0 ? part / total : null;
}

export interface OverviewStats {
  totalQuestions: number;
  reviewedQuestions: number;
  masteredCount: number;
  totalAttempts: number;
  correctAttempts: number;
  partialAttempts: number;
  wrongAttempts: number;
  accuracy: number | null;
  totalWrong: number;
  pendingWrong: number;
  correctedWrong: number;
  progress: number | null;
}

export function computeOverview(
  questions: Question[],
  attempts: Attempt[],
  reciteEvents: ReciteEvent[],
): OverviewStats {
  const live = questions.filter(isLive);
  const attemptedIds = new Set(attempts.map((attempt) => attempt.questionId));
  const recitedIds = new Set(reciteEvents.map((event) => event.questionId));
  const reviewed = live.filter((question) => attemptedIds.has(question.id) || recitedIds.has(question.id));

  const results: Record<AttemptResult, number> = { correct: 0, partial: 0, wrong: 0 };
  for (const attempt of attempts) {
    if (attempt.result in results) results[attempt.result] += 1;
  }
  const totalAttempts = results.correct + results.partial + results.wrong;

  return {
    totalQuestions: live.length,
    reviewedQuestions: reviewed.length,
    masteredCount: live.filter((question) => question.mastered).length,
    totalAttempts,
    correctAttempts: results.correct,
    partialAttempts: results.partial,
    wrongAttempts: results.wrong,
    accuracy: accuracy(results.correct, totalAttempts),
    totalWrong: live.reduce((sum, question) => sum + (question.wrongCount || 0), 0),
    pendingWrong: live.filter((question) => question.wrongStatus === 'pending').length,
    correctedWrong: live.filter((question) => question.wrongStatus === 'corrected').length,
    progress: ratio(reviewed.length, live.length),
  };
}

export interface SubjectStats {
  subject: Subject;
  totalQuestions: number;
  reviewedQuestions: number;
  masteredCount: number;
  attempts: number;
  correctAttempts: number;
  partialAttempts: number;
  wrongAttempts: number;
  accuracy: number | null;
  progress: number | null;
  pendingWrong: number;
  correctedWrong: number;
  totalWrong: number;
}

export function computeSubjectStats(
  subjects: Subject[],
  questions: Question[],
  attempts: Attempt[],
  reciteEvents: ReciteEvent[],
): SubjectStats[] {
  return subjects.map((subject) => {
    const live = questions.filter((question) => isLive(question) && question.subjectId === subject.id);
    const subjectAttempts = attempts.filter((attempt) => attempt.subjectId === subject.id);
    const subjectEvents = reciteEvents.filter((event) => event.subjectId === subject.id);
    const reviewed = live.filter(
      (question) =>
        subjectAttempts.some((attempt) => attempt.questionId === question.id) ||
        subjectEvents.some((event) => event.questionId === question.id),
    );
    const counts = { correct: 0, partial: 0, wrong: 0 };
    for (const attempt of subjectAttempts) {
      if (attempt.result in counts) counts[attempt.result] += 1;
    }
    const total = counts.correct + counts.partial + counts.wrong;
    return {
      subject,
      totalQuestions: live.length,
      reviewedQuestions: reviewed.length,
      masteredCount: live.filter((question) => question.mastered).length,
      attempts: total,
      correctAttempts: counts.correct,
      partialAttempts: counts.partial,
      wrongAttempts: counts.wrong,
      accuracy: accuracy(counts.correct, total),
      progress: ratio(reviewed.length, live.length),
      pendingWrong: live.filter((question) => question.wrongStatus === 'pending').length,
      correctedWrong: live.filter((question) => question.wrongStatus === 'corrected').length,
      totalWrong: live.reduce((sum, question) => sum + (question.wrongCount || 0), 0),
    };
  });
}

export interface ChapterStats {
  chapterId: string | null;
  chapterName: string;
  totalQuestions: number;
  reviewedQuestions: number;
  masteredCount: number;
  attempts: number;
  correctAttempts: number;
  partialAttempts: number;
  wrongAttempts: number;
  accuracy: number | null;
  progress: number | null;
  pendingWrong: number;
  correctedWrong: number;
  totalWrong: number;
}

export function computeChapterStats(
  subjectId: string,
  chapters: Chapter[],
  questions: Question[],
  attempts: Attempt[],
  reciteEvents: ReciteEvent[],
): ChapterStats[] {
  const chapterList = chapters
    .filter((chapter) => chapter.subjectId === subjectId)
    .sort((a, b) => a.order - b.order);
  const buckets: { chapterId: string | null; chapterName: string }[] = chapterList.map((chapter) => ({
    chapterId: chapter.id,
    chapterName: chapter.name,
  }));
  const subjectQuestions = questions.filter((question) => isLive(question) && question.subjectId === subjectId);
  if (subjectQuestions.some((question) => !question.chapterId)) {
    buckets.push({ chapterId: null, chapterName: '未分章' });
  }

  return buckets.map((bucket) => {
    const live = subjectQuestions.filter((question) => (question.chapterId ?? null) === bucket.chapterId);
    const ids = new Set(live.map((question) => question.id));
    const bucketAttempts = attempts.filter((attempt) => ids.has(attempt.questionId));
    const bucketEvents = reciteEvents.filter((event) => ids.has(event.questionId));
    const reviewed = live.filter(
      (question) =>
        bucketAttempts.some((attempt) => attempt.questionId === question.id) ||
        bucketEvents.some((event) => event.questionId === question.id),
    );
    const counts = { correct: 0, partial: 0, wrong: 0 };
    for (const attempt of bucketAttempts) {
      if (attempt.result in counts) counts[attempt.result] += 1;
    }
    const total = counts.correct + counts.partial + counts.wrong;
    return {
      ...bucket,
      totalQuestions: live.length,
      reviewedQuestions: reviewed.length,
      masteredCount: live.filter((question) => question.mastered).length,
      attempts: total,
      correctAttempts: counts.correct,
      partialAttempts: counts.partial,
      wrongAttempts: counts.wrong,
      accuracy: accuracy(counts.correct, total),
      progress: ratio(reviewed.length, live.length),
      pendingWrong: live.filter((question) => question.wrongStatus === 'pending').length,
      correctedWrong: live.filter((question) => question.wrongStatus === 'corrected').length,
      totalWrong: live.reduce((sum, question) => sum + (question.wrongCount || 0), 0),
    };
  });
}

export interface DailyActivity {
  date: string;
  attempts: number;
  reviews: number;
  total: number;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function localDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function computeDailyActivity(
  attempts: Attempt[],
  reciteEvents: ReciteEvent[],
  now: number,
  days = 7,
): DailyActivity[] {
  if (days <= 0) return [];
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));

  const attemptCounts = new Map<string, number>();
  for (const attempt of attempts) {
    const key = localDateKey(attempt.createdAt);
    attemptCounts.set(key, (attemptCounts.get(key) ?? 0) + 1);
  }
  const reviewCounts = new Map<string, number>();
  for (const event of reciteEvents) {
    const key = localDateKey(event.createdAt);
    reviewCounts.set(key, (reviewCounts.get(key) ?? 0) + 1);
  }

  const result: DailyActivity[] = [];
  for (let index = 0; index < days; index += 1) {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    const key = localDateKey(day.getTime());
    const attemptCount = attemptCounts.get(key) ?? 0;
    const reviewCount = reviewCounts.get(key) ?? 0;
    result.push({ date: key, attempts: attemptCount, reviews: reviewCount, total: attemptCount + reviewCount });
  }
  return result;
}

export interface HistoryEntry {
  id: string;
  kind: 'attempt' | 'recite';
  timestamp: number;
  questionId: string;
  questionStem: string;
  subjectId: string;
  chapterId: string | null;
  result?: AttemptResult;
  rating?: ReciteRating;
  response?: string[];
  context?: string;
  overridden?: boolean;
}

export function buildHistory(
  attempts: Attempt[],
  reciteEvents: ReciteEvent[],
  questions: Question[],
): HistoryEntry[] {
  const questionMap = new Map(questions.map((question) => [question.id, question]));
  const entries: HistoryEntry[] = [];

  for (const attempt of attempts) {
    entries.push({
      id: attempt.id,
      kind: 'attempt',
      timestamp: attempt.createdAt,
      questionId: attempt.questionId,
      questionStem: attempt.questionStem || questionMap.get(attempt.questionId)?.stem || '（题目已删除）',
      subjectId: attempt.subjectId,
      chapterId: attempt.chapterId ?? null,
      result: attempt.result,
      response: attempt.response,
      context: attempt.context,
      overridden: attempt.overridden,
    });
  }
  for (const event of reciteEvents) {
    entries.push({
      id: event.id,
      kind: 'recite',
      timestamp: event.createdAt,
      questionId: event.questionId,
      questionStem: questionMap.get(event.questionId)?.stem || '（题目已删除）',
      subjectId: event.subjectId,
      chapterId: event.chapterId ?? null,
      rating: event.rating,
    });
  }
  entries.sort((a, b) => b.timestamp - a.timestamp || a.id.localeCompare(b.id));
  return entries;
}
