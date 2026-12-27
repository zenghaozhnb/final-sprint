import { BACKUP_SCHEMA_VERSION } from '../types';
import type {
  AppSetting,
  Attempt,
  AttemptResult,
  BackupPayload,
  Chapter,
  FeedbackMode,
  Paper,
  PaperItem,
  PaperSource,
  Question,
  QuestionSnapshot,
  QuestionType,
  ReciteEvent,
  StudySession,
  Subject,
  SessionAnswer,
} from '../types';
import { db } from './db';
import { validateBackupPayload } from '../lib/backup';
import { formatAnswer, gradeAnswer, isQuestionGradable } from '../lib/grading';
import { applyAttemptOutcome, applyReciteMastery, applyReciteOutcome, revertAttemptOutcome } from '../lib/questionState';
import { selectPracticeQuestions, selectWrongQuestions } from '../lib/selection';
import { localDateKey } from '../lib/stats';
import { SAMPLE_BANK, SAMPLE_SUBJECT_NAME } from '../data/sample';

export function uid(prefix = 'id'): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${random}`;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

function meaningfulResponse(snapshot: Pick<Question, 'type'>, response: string[]): boolean {
  if (snapshot.type === 'blank') return Boolean((response[0] ?? '').trim());
  return response.some((value) => value.trim() !== '');
}

function makeSnapshot(question: Question, subjectName: string, chapterName: string | null): QuestionSnapshot {
  return {
    questionId: question.id,
    subjectId: question.subjectId,
    chapterId: question.chapterId,
    subjectName,
    chapterName,
    type: question.type,
    stem: question.stem,
    options: question.options.map((option) => ({ ...option })),
    answer: [...question.answer],
    analysis: question.analysis,
    images: question.images ? [...question.images] : undefined,
  };
}

function sessionFromItems(
  kind: StudySession['kind'],
  title: string,
  subjectName: string,
  feedback: FeedbackMode,
  items: PaperItem[],
  extra: Partial<StudySession> = {},
): StudySession {
  const now = Date.now();
  return {
    id: uid('session'),
    kind,
    title,
    subjectName,
    feedback,
    items,
    answers: {},
    currentIndex: 0,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
}

function itemsFromQuestions(
  questions: Question[],
  subjectName: string,
  chapterNames: Map<string, string>,
): PaperItem[] {
  return questions.map((question) => ({
    id: uid('item'),
    snapshot: makeSnapshot(question, subjectName, question.chapterId ? (chapterNames.get(question.chapterId) ?? '未分章') : null),
  }));
}

/** Reading order for sequential practice: chapter order, then import order. */
export function orderQuestionsForStudy(questions: Question[], chapters: Chapter[]): Question[] {
  const chapterOrder = new Map(chapters.map((chapter) => [chapter.id, chapter.order]));
  return [...questions].sort((left, right) => {
    const leftOrder = left.chapterId ? (chapterOrder.get(left.chapterId) ?? 9998) : 9999;
    const rightOrder = right.chapterId ? (chapterOrder.get(right.chapterId) ?? 9998) : 9999;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    if (left.createdAt !== right.createdAt) return left.createdAt - right.createdAt;
    return left.id.localeCompare(right.id);
  });
}

// ---------------------------------------------------------------------------
// Subjects & chapters
// ---------------------------------------------------------------------------

export async function createSubject(name: string, color = '#147d67'): Promise<Subject> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('科目名称不能为空。');
  const existing = await db.subjects.toArray();
  if (existing.some((subject) => subject.name === trimmed)) throw new Error('已经有同名科目了。');
  const now = Date.now();
  const subject: Subject = {
    id: uid('subject'),
    name: trimmed,
    color,
    order: existing.reduce((max, item) => Math.max(max, item.order), -1) + 1,
    createdAt: now,
    updatedAt: now,
  };
  await db.subjects.add(subject);
  return subject;
}

export async function updateSubject(id: string, patch: { name?: string; color?: string }): Promise<void> {
  const subject = await db.subjects.get(id);
  if (!subject) throw new Error('科目不存在。');
  const name = patch.name === undefined ? subject.name : patch.name.trim();
  if (!name) throw new Error('科目名称不能为空。');
  if (patch.name !== undefined && name !== subject.name) {
    const duplicate = (await db.subjects.toArray()).some((item) => item.id !== id && item.name === name);
    if (duplicate) throw new Error('已经有同名科目了。');
  }
  await db.subjects.put({
    ...subject,
    name,
    color: patch.color ?? subject.color,
    updatedAt: Date.now(),
  });
}

export async function deleteSubject(id: string): Promise<void> {
  const questions = await db.questions.where('subjectId').equals(id).count();
  if (questions > 0) throw new Error('该科目下还有题目（含已删除的题目），不能直接删除。');
  await db.transaction('rw', db.subjects, db.chapters, async () => {
    await db.chapters.where('subjectId').equals(id).delete();
    await db.subjects.delete(id);
  });
}

export async function createChapter(subjectId: string, name: string): Promise<Chapter> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('章节名称不能为空。');
  const subject = await db.subjects.get(subjectId);
  if (!subject) throw new Error('科目不存在。');
  const siblings = await db.chapters.where('subjectId').equals(subjectId).toArray();
  if (siblings.some((chapter) => chapter.name === trimmed)) throw new Error('该科目下已有同名章节。');
  const now = Date.now();
  const chapter: Chapter = {
    id: uid('chapter'),
    subjectId,
    name: trimmed,
    order: siblings.reduce((max, item) => Math.max(max, item.order), -1) + 1,
    createdAt: now,
    updatedAt: now,
  };
  await db.chapters.add(chapter);
  return chapter;
}

export async function updateChapter(id: string, name: string): Promise<void> {
  const chapter = await db.chapters.get(id);
  if (!chapter) throw new Error('章节不存在。');
  const trimmed = name.trim();
  if (!trimmed) throw new Error('章节名称不能为空。');
  const siblings = await db.chapters.where('subjectId').equals(chapter.subjectId).toArray();
  if (siblings.some((item) => item.id !== id && item.name === trimmed)) throw new Error('该科目下已有同名章节。');
  await db.chapters.put({ ...chapter, name: trimmed, updatedAt: Date.now() });
}

export async function deleteChapter(id: string): Promise<void> {
  const chapter = await db.chapters.get(id);
  if (!chapter) return;
  const questions = await db.questions.where('chapterId').equals(id).count();
  if (questions > 0) throw new Error('该章节下还有题目（含已删除的题目），不能直接删除。');
  await db.chapters.delete(id);
}

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

export interface QuestionDraft {
  subjectId: string;
  chapterId: string | null;
  type: QuestionType;
  stem: string;
  options: Question['options'];
  answer: string[];
  analysis?: string;
  images?: string[];
}

function cleanDraft(draft: QuestionDraft): Omit<Question, 'id' | 'uncertain' | 'mastered' | 'wrongCount' | 'wrongStatus' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'firstWrongAt' | 'lastWrongAt' | 'lastWrongAnswer'> {
  const analysis = draft.analysis?.trim();
  return {
    subjectId: draft.subjectId,
    chapterId: draft.chapterId ?? null,
    type: draft.type,
    stem: draft.stem.trim(),
    options: draft.options.map((option) => ({ id: option.id.trim().toUpperCase(), text: option.text.trim() })),
    answer: draft.answer.map((value) => value.trim()),
    analysis: analysis || undefined,
    images: draft.images?.length ? [...draft.images] : undefined,
  };
}

async function validateQuestionPlacement(subjectId: string, chapterId: string | null): Promise<void> {
  const subject = await db.subjects.get(subjectId);
  if (!subject) throw new Error('所选科目不存在。');
  if (chapterId) {
    const chapter = await db.chapters.get(chapterId);
    if (!chapter || chapter.subjectId !== subjectId) throw new Error('所选章节不属于该科目。');
  }
}

export async function createQuestion(draft: QuestionDraft): Promise<Question> {
  await validateQuestionPlacement(draft.subjectId, draft.chapterId ?? null);
  const now = Date.now();
  const question: Question = {
    id: uid('question'),
    ...cleanDraft(draft),
    uncertain: false,
    mastered: false,
    wrongCount: 0,
    wrongStatus: 'none',
    createdAt: now,
    updatedAt: now,
  };
  if (!isQuestionGradable(question)) throw new Error('题目信息还不完整，请检查题干、选项和答案。');
  await db.questions.add(question);
  return question;
}

export type QuestionContentPatch = Partial<
  Pick<Question, 'chapterId' | 'type' | 'stem' | 'options' | 'answer' | 'analysis' | 'images'>
>;

export async function updateQuestion(id: string, patch: QuestionContentPatch): Promise<Question> {
  const existing = await db.questions.get(id);
  if (!existing) throw new Error('题目不存在。');
  const nextInput: QuestionDraft = {
    subjectId: existing.subjectId,
    chapterId: patch.chapterId !== undefined ? patch.chapterId : existing.chapterId,
    type: patch.type ?? existing.type,
    stem: patch.stem ?? existing.stem,
    options: patch.options ?? existing.options,
    answer: patch.answer ?? existing.answer,
    analysis: patch.analysis !== undefined ? patch.analysis : existing.analysis,
    images: patch.images !== undefined ? patch.images : existing.images,
  };
  await validateQuestionPlacement(nextInput.subjectId, nextInput.chapterId);
  const cleaned = cleanDraft(nextInput);
  const next: Question = { ...existing, ...cleaned, updatedAt: Date.now() };
  await db.questions.put(next);
  return next;
}

export async function softDeleteQuestion(id: string, now = Date.now()): Promise<void> {
  const question = await db.questions.get(id);
  if (!question) return;
  await db.questions.put({ ...question, deletedAt: now, updatedAt: now });
}

export async function setQuestionMastered(id: string, mastered: boolean, now = Date.now()): Promise<void> {
  const question = await db.questions.get(id);
  if (!question) throw new Error('题目不存在。');
  await db.questions.put({ ...question, mastered, updatedAt: now });
}

export async function setQuestionUncertain(id: string, uncertain: boolean, now = Date.now()): Promise<void> {
  const question = await db.questions.get(id);
  if (!question) throw new Error('题目不存在。');
  await db.questions.put({ ...question, uncertain, updatedAt: now });
}

export async function loadSampleBank(): Promise<string> {
  const existing = (await db.subjects.toArray()).find((subject) => subject.name === SAMPLE_SUBJECT_NAME);
  if (existing) return existing.id;
  const now = Date.now();
  const subject: Subject = {
    id: uid('subject'),
    name: SAMPLE_BANK.subject.name,
    color: SAMPLE_BANK.subject.color,
    order: (await db.subjects.count()) + 1,
    createdAt: now,
    updatedAt: now,
  };
  const chapters: Chapter[] = SAMPLE_BANK.chapters.map((chapter, index) => ({
    id: uid('chapter'),
    subjectId: subject.id,
    name: chapter.name,
    order: index,
    createdAt: now,
    updatedAt: now,
  }));
  const chapterIds = new Map(SAMPLE_BANK.chapters.map((chapter, index) => [chapter.key, chapters[index].id]));
  const questions: Question[] = SAMPLE_BANK.questions.map((item, index) => ({
    id: uid('question'),
    subjectId: subject.id,
    chapterId: chapterIds.get(item.chapter) ?? null,
    type: item.type,
    stem: item.stem,
    options: item.options.map((option) => ({ ...option })),
    answer: [...item.answer],
    analysis: item.analysis,
    uncertain: false,
    mastered: false,
    wrongCount: 0,
    wrongStatus: 'none',
    createdAt: now + index,
    updatedAt: now + index,
  }));
  await db.transaction('rw', db.subjects, db.chapters, db.questions, async () => {
    await db.subjects.add(subject);
    await db.chapters.bulkAdd(chapters);
    await db.questions.bulkAdd(questions);
  });
  return subject.id;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  await db.settings.put({ key, value });
}

// ---------------------------------------------------------------------------
// Sessions: starting
// ---------------------------------------------------------------------------

export interface StartPracticeOptions {
  subjectId: string;
  chapterIds?: string[];
  includeMastered?: boolean;
  feedback: FeedbackMode;
  shuffle?: boolean;
}

async function loadSubjectAndChapters(subjectId: string): Promise<{ subject: Subject; chapters: Chapter[] }> {
  const subject = await db.subjects.get(subjectId);
  if (!subject) throw new Error('所选科目不存在。');
  const chapters = await db.chapters.where('subjectId').equals(subjectId).toArray();
  return { subject, chapters };
}

export async function startPracticeSession(options: StartPracticeOptions): Promise<StudySession> {
  const { subject, chapters } = await loadSubjectAndChapters(options.subjectId);
  const subjectQuestions = await db.questions.where('subjectId').equals(options.subjectId).toArray();
  const selected = selectPracticeQuestions(subjectQuestions, options);
  if (selected.length === 0) throw new Error('这个范围内暂时没有可练习的题目。试试更换章节，或打开“包含已完全掌握”。');
  const ordered = options.shuffle ? shuffled(selected) : orderQuestionsForStudy(selected, chapters);
  const chapterNames = new Map(chapters.map((chapter) => [chapter.id, chapter.name]));
  const names = (options.chapterIds ?? [])
    .map((id) => chapterNames.get(id))
    .filter((name): name is string => Boolean(name));
  const title = `顺序练习 · ${subject.name}${
    names.length === 1 && !subject.name.includes(names[0]) ? ` · ${names[0]}` : ''
  }`;
  const session = sessionFromItems(
    'practice',
    title,
    subject.name,
    options.feedback,
    itemsFromQuestions(ordered, subject.name, chapterNames),
  );
  await db.sessions.add(session);
  return session;
}

export interface StartReciteOptions {
  subjectId: string;
  chapterIds?: string[];
  includeMastered?: boolean;
  shuffle?: boolean;
}

export async function startReciteSession(options: StartReciteOptions): Promise<StudySession> {
  const { subject, chapters } = await loadSubjectAndChapters(options.subjectId);
  const subjectQuestions = await db.questions.where('subjectId').equals(options.subjectId).toArray();
  const selected = selectPracticeQuestions(subjectQuestions, options);
  if (selected.length === 0) throw new Error('这个范围内暂时没有可背的题目。试试更换章节，或打开“包含已完全掌握”。');
  const ordered = options.shuffle ? shuffled(selected) : orderQuestionsForStudy(selected, chapters);
  const chapterNames = new Map(chapters.map((chapter) => [chapter.id, chapter.name]));
  const session = sessionFromItems(
    'recite',
    `背题模式 · ${subject.name}`,
    subject.name,
    'immediate',
    itemsFromQuestions(ordered, subject.name, chapterNames),
  );
  await db.sessions.add(session);
  return session;
}

export interface CreatePaperOptions {
  scope: 'wrong' | 'wrongUncertain';
  status: 'all' | 'pending' | 'corrected';
  subjectId?: string | null;
  chapterIds?: string[];
  /** If provided, only these currently-eligible wrong questions are used. */
  questionIds?: string[];
  shuffle?: boolean;
  title?: string;
}

export async function createPaperFromWrong(options: CreatePaperOptions): Promise<Paper> {
  const allQuestions = await db.questions.toArray();
  let pool = selectWrongQuestions(allQuestions, options).filter(isQuestionGradable);
  if (options.questionIds) {
    const wanted = new Set(options.questionIds);
    pool = pool.filter((question) => wanted.has(question.id));
  }
  if (pool.length === 0) throw new Error('当前筛选条件下没有可以组成试卷的题目。');
  const ordered = options.shuffle === false ? pool : shuffled(pool);
  const subjects = await db.subjects.toArray();
  const chapters = await db.chapters.toArray();
  const subjectMap = new Map(subjects.map((subject) => [subject.id, subject.name]));
  const chapterMap = new Map(chapters.map((chapter) => [chapter.id, chapter.name]));
  const now = Date.now();
  const items: PaperItem[] = ordered.map((question) => ({
    id: uid('paper-item'),
    snapshot: makeSnapshot(
      question,
      subjectMap.get(question.subjectId) ?? '未命名科目',
      question.chapterId ? (chapterMap.get(question.chapterId) ?? null) : null,
    ),
  }));
  const source: PaperSource = options.scope === 'wrong' ? 'wrong' : 'uncertain';
  const paper: Paper = {
    id: uid('paper'),
    title: options.title?.trim() || `错题重组卷 · ${localDateKey(now)}`,
    createdAt: now,
    updatedAt: now,
    items,
    source,
    subjectNames: Array.from(new Set(items.map((item) => item.snapshot.subjectName))),
  };
  await db.papers.add(paper);
  return paper;
}

export async function renamePaper(id: string, title: string): Promise<void> {
  const paper = await db.papers.get(id);
  if (!paper) throw new Error('试卷不存在。');
  const trimmed = title.trim();
  if (!trimmed) throw new Error('试卷名称不能为空。');
  await db.papers.put({ ...paper, title: trimmed, updatedAt: Date.now() });
}

export async function deletePaper(id: string): Promise<void> {
  await db.papers.delete(id);
}

export async function startPaperSession(paperId: string): Promise<StudySession> {
  const paper = await db.papers.get(paperId);
  if (!paper) throw new Error('试卷不存在或已被删除。');
  if (paper.items.length === 0) throw new Error('这张试卷里还没有题目。');
  const items: PaperItem[] = paper.items.map((item) => ({
    id: uid('item'),
    snapshot: {
      ...item.snapshot,
      options: item.snapshot.options.map((option) => ({ ...option })),
      answer: [...item.snapshot.answer],
      images: item.snapshot.images ? [...item.snapshot.images] : undefined,
    },
  }));
  const session = sessionFromItems(
    'paper',
    paper.title,
    paper.subjectNames?.join('、') ?? '',
    'deferred',
    items,
    { sourcePaperId: paper.id },
  );
  await db.sessions.add(session);
  return session;
}

export async function getStudySession(id: string): Promise<StudySession | undefined> {
  return db.sessions.get(id);
}

export async function getActiveSession(): Promise<StudySession | undefined> {
  const active = await db.sessions.filter((session) => session.status === 'active').toArray();
  active.sort((a, b) => b.updatedAt - a.updatedAt);
  return active[0];
}

export async function deleteSession(id: string): Promise<void> {
  await db.sessions.delete(id);
}

export async function setSessionPosition(sessionId: string, index: number, now = Date.now()): Promise<StudySession> {
  const session = await db.sessions.get(sessionId);
  if (!session) throw new Error('练习记录不存在。');
  if (session.status !== 'active') return session;
  const clamped = Math.max(0, Math.min(index, session.items.length - 1));
  const next = { ...session, currentIndex: clamped, updatedAt: now };
  await db.sessions.put(next);
  return next;
}

// ---------------------------------------------------------------------------
// Sessions: answering
// ---------------------------------------------------------------------------

interface RecordedAnswer {
  attempt: Attempt;
  result: AttemptResult;
}

async function recordAttempt(
  session: StudySession,
  item: PaperItem,
  response: string[],
  now: number,
): Promise<RecordedAnswer> {
  const snapshot = item.snapshot;
  const result = gradeAnswer(snapshot, response);
  const original = await db.questions.get(snapshot.questionId);
  const responseText = formatAnswer(snapshot, response);
  const attemptId = uid('attempt');
  let rollback: Attempt['rollback'];

  if (original) {
    const outcome = applyAttemptOutcome(original, result, { now, responseText });
    rollback = outcome.rollback;
    await db.questions.put(outcome.question);
  }

  const attempt: Attempt = {
    id: attemptId,
    questionId: snapshot.questionId,
    subjectId: snapshot.subjectId,
    chapterId: snapshot.chapterId,
    mode: session.kind === 'paper' ? 'paper' : 'practice',
    context: session.title,
    questionStem: snapshot.stem,
    response: [...response],
    result,
    autoResult: result,
    rollback,
    createdAt: now,
    sessionId: session.id,
    paperId: session.sourcePaperId,
  };
  await db.attempts.put(attempt);
  return { attempt, result };
}

export interface SubmitAnswerResult {
  session: StudySession;
  attempt: Attempt;
  result: AttemptResult;
}

export async function submitSessionAnswer(
  sessionId: string,
  itemId: string,
  response: string[],
  now = Date.now(),
): Promise<SubmitAnswerResult> {
  return db.transaction('rw', db.sessions, db.questions, db.attempts, async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) throw new Error('练习记录不存在。');
    if (session.status !== 'active') throw new Error('这次练习已经结束了。');
    if (session.kind === 'recite') throw new Error('背题模式请直接作答，答对记为「会」，答错记为「不会」。');
    if (session.feedback === 'deferred') throw new Error('当前是统一交卷模式，请点击“交卷”统一判分。');
    const item = session.items.find((candidate) => candidate.id === itemId);
    if (!item) throw new Error('找不到这道题。');
    const previous = session.answers[itemId];
    if (previous?.submitted || previous?.skipped) throw new Error('这道题已经作答或跳过了。');
    if (!meaningfulResponse(item.snapshot, response)) throw new Error('请先作答再提交。');

    const recorded = await recordAttempt(session, item, response, now);
    const answer: SessionAnswer = {
      response: [...response],
      submitted: true,
      result: recorded.result,
      autoResult: recorded.result,
      attemptId: recorded.attempt.id,
    };
    const next: StudySession = {
      ...session,
      answers: { ...session.answers, [itemId]: answer },
      updatedAt: now,
    };
    await db.sessions.put(next);
    return { session: next, attempt: recorded.attempt, result: recorded.result };
  });
}

export async function saveSessionResponse(
  sessionId: string,
  itemId: string,
  response: string[],
  now = Date.now(),
): Promise<StudySession> {
  const session = await db.sessions.get(sessionId);
  if (!session) throw new Error('练习记录不存在。');
  if (session.status !== 'active') return session;
  const item = session.items.find((candidate) => candidate.id === itemId);
  if (!item) throw new Error('找不到这道题。');
  const previous = session.answers[itemId];
  if (previous?.submitted || previous?.skipped || previous?.rating) return session;
  const next: StudySession = {
    ...session,
    answers: { ...session.answers, [itemId]: { ...previous, response: [...response] } },
    updatedAt: now,
  };
  await db.sessions.put(next);
  return next;
}

export async function skipSessionItem(sessionId: string, itemId: string, now = Date.now()): Promise<StudySession> {
  return db.transaction('rw', db.sessions, async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) throw new Error('练习记录不存在。');
    if (session.status !== 'active') return session;
    if (session.kind === 'recite') throw new Error('背题模式不使用跳过。');
    const item = session.items.find((candidate) => candidate.id === itemId);
    if (!item) throw new Error('找不到这道题。');
    const previous = session.answers[itemId];
    if (previous?.submitted || previous?.rating) throw new Error('这道题已经作答，不能再跳过。');
    const answer: SessionAnswer = { ...previous, response: [], skipped: true };
    const next: StudySession = {
      ...session,
      answers: { ...session.answers, [itemId]: answer },
      updatedAt: now,
    };
    await db.sessions.put(next);
    return next;
  });
}

export async function completeSession(sessionId: string, now = Date.now()): Promise<StudySession> {
  const existing = await db.sessions.get(sessionId);
  if (!existing) throw new Error('练习记录不存在。');
  if (existing.status === 'completed') return existing;
  if (existing.kind !== 'recite' && existing.feedback === 'deferred') {
    return finishDeferredSession(sessionId, now);
  }
  const next: StudySession = {
    ...existing,
    status: 'completed',
    completedAt: now,
    updatedAt: now,
  };
  await db.sessions.put(next);
  return next;
}

export async function finishDeferredSession(sessionId: string, now = Date.now()): Promise<StudySession> {
  return db.transaction('rw', db.sessions, db.questions, db.attempts, async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) throw new Error('练习记录不存在。');
    if (session.status === 'completed') return session;
    if (session.kind === 'recite') throw new Error('背题模式不使用统一交卷。');

    const answers: Record<string, SessionAnswer> = { ...session.answers };
    for (const item of session.items) {
      const previous = answers[item.id];
      if (previous?.submitted || previous?.rating) continue;
      if (previous?.skipped) continue;
      const response = previous?.response ?? [];
      if (!meaningfulResponse(item.snapshot, response)) {
        answers[item.id] = { ...previous, response: [], skipped: true };
        continue;
      }
      const recorded = await recordAttempt(session, item, response, now);
      answers[item.id] = {
        response: [...response],
        submitted: true,
        result: recorded.result,
        autoResult: recorded.result,
        attemptId: recorded.attempt.id,
      };
    }
    const next: StudySession = {
      ...session,
      answers,
      status: 'completed',
      completedAt: now,
      updatedAt: now,
    };
    await db.sessions.put(next);
    return next;
  });
}

/**
 * Only a fill-in-the-blank answer can be manually marked correct, and only
 * while its feedback is current (i.e. it is the latest attempt on the question).
 */
export async function overrideWrongAttempt(
  sessionId: string,
  itemId: string,
  now = Date.now(),
): Promise<StudySession> {
  return db.transaction('rw', db.sessions, db.questions, db.attempts, async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) throw new Error('练习记录不存在。');
    if (session.status !== 'active') throw new Error('练习已经结束，不能再修改这次判分。');
    const item = session.items.find((candidate) => candidate.id === itemId);
    if (!item) throw new Error('找不到这道题。');
    if (item.snapshot.type !== 'blank') throw new Error('只有填空题需要人工确认“我答对了”。');
    const previous = session.answers[itemId];
    if (!previous?.submitted || !previous.attemptId) throw new Error('这道题还没有作答。');
    if (previous.overridden || previous.result === 'correct') throw new Error('这道题已经判为正确了。');
    const attempt = await db.attempts.get(previous.attemptId);
    if (!attempt) throw new Error('找不到这次作答记录。');
    if (!attempt.rollback) throw new Error('这次作答没有可以回退的记录。');

    const allAttempts = await db.attempts.where('questionId').equals(attempt.questionId).toArray();
    if (allAttempts.some((other) => other.id !== attempt.id && other.createdAt > attempt.createdAt)) {
      throw new Error('这道题之后又有新的作答，之前的误判不能再改了。');
    }

    const original = await db.questions.get(attempt.questionId);
    if (original) {
      await db.questions.put(revertAttemptOutcome(original, attempt.rollback, now));
    }
    await db.attempts.put({ ...attempt, result: 'correct', overridden: true, overriddenAt: now });
    const answer: SessionAnswer = { ...previous, result: 'correct', overridden: true };
    const next: StudySession = {
      ...session,
      answers: { ...session.answers, [itemId]: answer },
      updatedAt: now,
    };
    await db.sessions.put(next);
    return next;
  });
}

// ---------------------------------------------------------------------------
// Sessions: recitation
// ---------------------------------------------------------------------------

export interface SubmitReciteResult {
  session: StudySession;
  event: ReciteEvent;
  result: AttemptResult;
}

/**
 * Answer-based recite: a real, immediately graded response. It writes a
 * ReciteEvent instead of an Attempt, so it never affects cumulative accuracy.
 * Correct = “会”; wrong or partial = “不会” (one wrong event, correction state
 * is never flipped back).
 */
export async function submitReciteAnswer(
  sessionId: string,
  itemId: string,
  response: string[],
  now = Date.now(),
): Promise<SubmitReciteResult> {
  return db.transaction('rw', db.sessions, db.questions, db.reciteEvents, async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) throw new Error('背题记录不存在。');
    if (session.kind !== 'recite') throw new Error('只有背题模式可以使用背题作答。');
    if (session.status !== 'active') throw new Error('这次背题已经结束了。');
    const item = session.items.find((candidate) => candidate.id === itemId);
    if (!item) throw new Error('找不到这道题。');
    const previous = session.answers[itemId];
    if (previous?.submitted || previous?.skipped || previous?.rating) throw new Error('这道题已经作答过了。');
    if (!meaningfulResponse(item.snapshot, response)) throw new Error('请先作答再提交。');

    const snapshot = item.snapshot;
    const result = gradeAnswer(snapshot, response);
    const rating = result === 'correct' ? 'know' : 'notKnow';
    const responseText = formatAnswer(snapshot, response);
    const original = await db.questions.get(snapshot.questionId);
    let rollback: ReciteEvent['rollback'];
    if (original) {
      // Keep the stored wrong answer in the same raw signature form as a real
      // practice attempt; the event and review screens keep the readable text.
      const outcome = applyReciteOutcome(original, result, { now, responseText: response.join('、') });
      rollback = outcome.rollback;
      await db.questions.put(outcome.question);
    }

    const event: ReciteEvent = {
      id: uid('recite'),
      questionId: snapshot.questionId,
      subjectId: snapshot.subjectId,
      chapterId: snapshot.chapterId,
      sessionId: session.id,
      rating,
      response: [...response],
      result,
      autoResult: result,
      ...(rollback ? { rollback } : {}),
      createdAt: now,
    };
    await db.reciteEvents.put(event);
    const answer: SessionAnswer = {
      ...previous,
      response: [...response],
      submitted: true,
      result,
      autoResult: result,
      rating,
      reciteEventId: event.id,
    };
    const next: StudySession = {
      ...session,
      answers: { ...session.answers, [itemId]: answer },
      updatedAt: now,
    };
    await db.sessions.put(next);
    return { session: next, event, result };
  });
}

/**
 * “百分百会” beside the question: mark before answering, or upgrade a question
 * already answered correctly. A question graded “不会” cannot be promoted in the
 * same review. Mastery only filters new practice/recite sessions.
 */
export async function markReciteMastered(sessionId: string, itemId: string, now = Date.now()): Promise<StudySession> {
  return db.transaction('rw', db.sessions, db.questions, db.reciteEvents, db.settings, async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) throw new Error('背题记录不存在。');
    if (session.kind !== 'recite') throw new Error('只有背题模式可以标记百分百会。');
    if (session.status !== 'active') throw new Error('这次背题已经结束了。');
    const item = session.items.find((candidate) => candidate.id === itemId);
    if (!item) throw new Error('找不到这道题。');
    const previous = session.answers[itemId];
    if (previous?.rating === 'mastered') return session;
    const canUpgrade = previous?.submitted === true && previous?.result === 'correct' && previous?.rating === 'know';
    if (previous?.skipped || (previous?.rating && !canUpgrade) || (previous?.submitted && !canUpgrade)) {
      throw new Error('已经判为「不会」的题不能改成「百分百会」。');
    }

    let existingEvent: ReciteEvent | undefined;
    if (canUpgrade) {
      if (previous?.reciteEventId) existingEvent = await db.reciteEvents.get(previous.reciteEventId);
      if (!existingEvent) {
        const sessionEvents = await db.reciteEvents.where('sessionId').equals(session.id).toArray();
        existingEvent = sessionEvents.find((event) => event.questionId === item.snapshot.questionId);
      }
      if (!existingEvent) throw new Error('找不到这道题的背题记录，暂时不能升级为百分百会。');
    }

    const original = await db.questions.get(item.snapshot.questionId);
    if (original) await db.questions.put(applyReciteMastery(original, now));

    if (existingEvent) {
      await db.reciteEvents.put({ ...existingEvent, rating: 'mastered' });
    } else {
      const event: ReciteEvent = {
        id: uid('recite'),
        questionId: item.snapshot.questionId,
        subjectId: item.snapshot.subjectId,
        chapterId: item.snapshot.chapterId,
        sessionId: session.id,
        rating: 'mastered',
        createdAt: now,
      };
      await db.reciteEvents.put(event);
    }

    const answer: SessionAnswer = { ...previous, rating: 'mastered' };
    const next: StudySession = {
      ...session,
      answers: { ...session.answers, [itemId]: answer },
      updatedAt: now,
    };
    await db.sessions.put(next);
    await db.settings.put({ key: 'masteredIntroSeen', value: true });
    return next;
  });
}

/**
 * Correct a fill-in-the-blank answer misgraded during recite. It withdraws the
 * wrong side effects and turns the same ReciteEvent into “会”, without adding an
 * Attempt or touching cumulative accuracy.
 */
export async function overrideReciteAnswer(sessionId: string, itemId: string, now = Date.now()): Promise<StudySession> {
  return db.transaction('rw', db.sessions, db.questions, db.reciteEvents, db.attempts, async () => {
    const session = await db.sessions.get(sessionId);
    if (!session) throw new Error('背题记录不存在。');
    if (session.kind !== 'recite') throw new Error('只有背题模式可以使用这里的人工确认。');
    if (session.status !== 'active') throw new Error('背题已经结束，不能再修改这次判分。');
    const item = session.items.find((candidate) => candidate.id === itemId);
    if (!item) throw new Error('找不到这道题。');
    if (item.snapshot.type !== 'blank') throw new Error('只有填空题需要人工确认“我答对了”。');
    const previous = session.answers[itemId];
    if (!previous?.submitted || !previous.reciteEventId) throw new Error('这道题还没有作答。');
    if (previous.overridden || previous.result === 'correct') throw new Error('这道题已经判为正确了。');
    const event = await db.reciteEvents.get(previous.reciteEventId);
    if (!event) throw new Error('找不到这次背题记录。');
    if (event.overridden || event.result === 'correct') throw new Error('这道题已经判为正确了。');
    if (!event.rollback) throw new Error('这次作答没有可以回退的记录。');

    const laterAttempts = await db.attempts.where('questionId').equals(event.questionId).toArray();
    if (laterAttempts.some((attempt) => attempt.createdAt > event.createdAt)) {
      throw new Error('这道题之后又有新的作答，之前的误判不能再改了。');
    }
    const relatedEvents = await db.reciteEvents.where('questionId').equals(event.questionId).toArray();
    if (relatedEvents.some((other) => other.id !== event.id && other.createdAt > event.createdAt)) {
      throw new Error('这道题之后又有新的背题记录，之前的误判不能再改了。');
    }

    const original = await db.questions.get(event.questionId);
    if (original) await db.questions.put(revertAttemptOutcome(original, event.rollback, now));
    await db.reciteEvents.put({ ...event, rating: 'know', result: 'correct', overridden: true });
    const answer: SessionAnswer = { ...previous, rating: 'know', result: 'correct', overridden: true };
    const next: StudySession = {
      ...session,
      answers: { ...session.answers, [itemId]: answer },
      updatedAt: now,
    };
    await db.sessions.put(next);
    return next;
  });
}

// ---------------------------------------------------------------------------
// Backup & restore
// ---------------------------------------------------------------------------

export async function exportBackup(now = Date.now()): Promise<BackupPayload> {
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
  return {
    app: 'final-sprint',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: now,
    data: { subjects, chapters, questions, attempts, reciteEvents, papers, sessions, settings },
  };
}

export async function restoreBackup(value: unknown): Promise<BackupPayload> {
  const payload = validateBackupPayload(value);
  await db.transaction(
    'rw',
    [db.subjects, db.chapters, db.questions, db.attempts, db.reciteEvents, db.papers, db.sessions, db.settings],
    async () => {
      await Promise.all([
        db.subjects.clear(),
        db.chapters.clear(),
        db.questions.clear(),
        db.attempts.clear(),
        db.reciteEvents.clear(),
        db.papers.clear(),
        db.sessions.clear(),
        db.settings.clear(),
      ]);
      await db.subjects.bulkPut(payload.data.subjects);
      await db.chapters.bulkPut(payload.data.chapters);
      await db.questions.bulkPut(payload.data.questions);
      await db.attempts.bulkPut(payload.data.attempts);
      await db.reciteEvents.bulkPut(payload.data.reciteEvents);
      await db.papers.bulkPut(payload.data.papers);
      await db.sessions.bulkPut(payload.data.sessions);
      await db.settings.bulkPut(payload.data.settings);
    },
  );
  return payload;
}

export async function clearAllData(): Promise<void> {
  await db.transaction(
    'rw',
    [db.subjects, db.chapters, db.questions, db.attempts, db.reciteEvents, db.papers, db.sessions, db.settings],
    async () => {
      await Promise.all([
        db.subjects.clear(),
        db.chapters.clear(),
        db.questions.clear(),
        db.attempts.clear(),
        db.reciteEvents.clear(),
        db.papers.clear(),
        db.sessions.clear(),
        db.settings.clear(),
      ]);
    },
  );
}

export type { AppSetting };
