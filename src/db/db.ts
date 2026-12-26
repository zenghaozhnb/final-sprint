import Dexie, { type Table } from 'dexie';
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

export class FinalSprintDB extends Dexie {
  subjects!: Table<Subject, string>;
  chapters!: Table<Chapter, string>;
  questions!: Table<Question, string>;
  attempts!: Table<Attempt, string>;
  reciteEvents!: Table<ReciteEvent, string>;
  papers!: Table<Paper, string>;
  sessions!: Table<StudySession, string>;
  settings!: Table<AppSetting, string>;

  constructor() {
    super('final-sprint');
    this.version(1).stores({
      subjects: 'id, order, name',
      chapters: 'id, subjectId, order',
      questions: 'id, subjectId, chapterId, type, wrongStatus, wrongCount, updatedAt, deletedAt',
      attempts: 'id, questionId, subjectId, chapterId, createdAt, sessionId, paperId',
      reciteEvents: 'id, questionId, subjectId, sessionId, createdAt',
      papers: 'id, updatedAt, createdAt',
      sessions: 'id, status, updatedAt, kind',
      settings: 'key',
    });
  }
}

export const db = new FinalSprintDB();
