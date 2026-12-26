import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type {
  AppSetting,
  Attempt,
  Chapter,
  Paper,
  Question,
  ReciteEvent,
  StudySession,
  Subject,
} from '../types';

export interface BankData {
  subjects: Subject[];
  chapters: Chapter[];
  questions: Question[];
  attempts: Attempt[];
  reciteEvents: ReciteEvent[];
  papers: Paper[];
  sessions: StudySession[];
  settings: AppSetting[];
}

/** One reactive snapshot of the local-first database, shared by every page. */
export function useBankData(): BankData | undefined {
  return useLiveQuery(async () => {
    const [subjects, chapters, questions, attempts, reciteEvents, papers, sessions, settings] = await Promise.all([
      db.subjects.toArray(),
      db.chapters.toArray(),
      db.questions.toArray(),
      db.attempts.toArray(),
      db.reciteEvents.toArray(),
      db.papers.toArray(),
      db.sessions.toArray(),
      db.settings.toArray(),
    ]);
    subjects.sort((left, right) => left.order - right.order || left.createdAt - right.createdAt);
    chapters.sort((left, right) => left.order - right.order || left.createdAt - right.createdAt);
    papers.sort((left, right) => right.updatedAt - left.updatedAt);
    sessions.sort((left, right) => right.updatedAt - left.updatedAt);
    return { subjects, chapters, questions, attempts, reciteEvents, papers, sessions, settings };
  }, []);
}

export function liveQuestions(questions: Question[]): Question[] {
  return questions.filter((question) => question.deletedAt === undefined || question.deletedAt === null);
}

export function chapterMapOf(chapters: Chapter[]): Map<string, Chapter> {
  return new Map(chapters.map((chapter) => [chapter.id, chapter]));
}

export function subjectMapOf(subjects: Subject[]): Map<string, Subject> {
  return new Map(subjects.map((subject) => [subject.id, subject]));
}

export function settingValue<T>(settings: AppSetting[] | undefined, key: string, fallback: T): T {
  const row = settings?.find((item) => item.key === key);
  return row ? (row.value as T) : fallback;
}
