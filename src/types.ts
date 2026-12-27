export type QuestionType = 'single' | 'multiple' | 'judge' | 'blank';
export type AttemptResult = 'correct' | 'partial' | 'wrong';
export type WrongStatus = 'none' | 'pending' | 'corrected';
export type ReciteRating = 'know' | 'notKnow' | 'mastered';
export type AttemptMode = 'practice' | 'paper';
export type FeedbackMode = 'immediate' | 'deferred';
export type SessionKind = 'practice' | 'recite' | 'paper';
export type SessionStatus = 'active' | 'completed';
export type PaperSource = 'wrong' | 'uncertain' | 'mixed';

export interface Option {
  id: string;
  text: string;
}

export interface Question {
  id: string;
  subjectId: string;
  chapterId: string | null;
  type: QuestionType;
  stem: string;
  options: Option[];
  answer: string[];
  analysis?: string;
  /** Data URLs (or other local URLs) attached to a question. */
  images?: string[];
  uncertain: boolean;
  mastered: boolean;
  wrongCount: number;
  wrongStatus: WrongStatus;
  firstWrongAt?: number;
  lastWrongAt?: number;
  lastWrongAnswer?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface AttemptRollback {
  wrongCount: number;
  wrongStatus: WrongStatus;
  mastered: boolean;
  firstWrongAt?: number;
  lastWrongAt?: number;
  lastWrongAnswer?: string;
}

export interface Attempt {
  id: string;
  questionId: string;
  subjectId: string;
  chapterId: string | null;
  mode: AttemptMode;
  context: string;
  questionStem: string;
  response: string[];
  result: AttemptResult;
  autoResult?: AttemptResult;
  overridden?: boolean;
  rollback?: AttemptRollback;
  createdAt: number;
  overriddenAt?: number;
  sessionId?: string;
  paperId?: string;
}

export interface ReciteEvent {
  id: string;
  questionId: string;
  subjectId: string;
  chapterId?: string | null;
  sessionId?: string;
  rating: ReciteRating;
  /** The actual response for answer-based recite events. Legacy self-ratings omit it. */
  response?: string[];
  result?: AttemptResult;
  autoResult?: AttemptResult;
  overridden?: boolean;
  rollback?: AttemptRollback;
  createdAt: number;
}

export interface Subject {
  id: string;
  name: string;
  color: string;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface Chapter {
  id: string;
  subjectId: string;
  name: string;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface QuestionSnapshot {
  questionId: string;
  subjectId: string;
  chapterId: string | null;
  subjectName: string;
  chapterName: string | null;
  type: QuestionType;
  stem: string;
  options: Option[];
  answer: string[];
  analysis?: string;
  images?: string[];
}

export interface PaperItem {
  id: string;
  snapshot: QuestionSnapshot;
}

export interface Paper {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  items: PaperItem[];
  source: PaperSource;
  subjectNames?: string[];
}

export interface SessionAnswer {
  response?: string[];
  submitted?: boolean;
  skipped?: boolean;
  result?: AttemptResult;
  autoResult?: AttemptResult;
  attemptId?: string;
  overridden?: boolean;
  rating?: ReciteRating;
  /** Exact recount event produced by answer-based recite (kept for “我答对了”). */
  reciteEventId?: string;
  /** Only present on old self-rated recite sessions. */
  revealed?: boolean;
}

export interface StudySession {
  id: string;
  kind: SessionKind;
  title: string;
  subjectName?: string;
  feedback: FeedbackMode;
  items: PaperItem[];
  answers: Record<string, SessionAnswer>;
  currentIndex: number;
  status: SessionStatus;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  sourcePaperId?: string;
}

export interface AppSetting<T = unknown> {
  key: string;
  value: T;
}

export interface BackupPayload {
  app: 'final-sprint';
  schemaVersion: number;
  exportedAt: number;
  data: {
    subjects: Subject[];
    chapters: Chapter[];
    questions: Question[];
    attempts: Attempt[];
    reciteEvents: ReciteEvent[];
    papers: Paper[];
    sessions: StudySession[];
    settings: AppSetting[];
  };
}

export const QUESTION_TYPES: QuestionType[] = ['single', 'multiple', 'judge', 'blank'];
export const APP_NAME = '大学生期末刷刷计划';
export const BACKUP_SCHEMA_VERSION = 1;
