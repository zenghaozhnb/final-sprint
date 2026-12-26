import type { Chapter, Option, Question } from '../../types';
import { db } from '../../db/db';
import { uid } from '../../db/repository';
import type { ImportRow } from './textParser';
import { fingerprintQuestion, rowToQuestionDraft, validateImportRow } from './validation';

export type DuplicateStrategy = 'skip' | 'overwrite' | 'keep';

export interface CommitImportOptions {
  subjectId: string;
  rows: ImportRow[];
  duplicateStrategy?: DuplicateStrategy;
  /** When true, invalid rows are stored as unfinished questions instead of dropped. */
  includeIncomplete?: boolean;
}

export interface CommitImportResult {
  subjectId: string;
  created: number;
  overwritten: number;
  skipped: number;
  invalidSkipped: number;
  incomplete: number;
  chapterIds: string[];
}

function hasAnyContent(row: ImportRow): boolean {
  return Boolean(
    row.stem.trim() ||
      row.answer.some((item) => item.trim()) ||
      row.options.some((option) => option.text.trim()) ||
      row.images.length > 0,
  );
}

/**
 * Persist preview rows into one subject's bank. Valid rows are immediately
 * gradable; invalid rows can be stored as unfinished placeholders. On
 * "overwrite", content fields are replaced while learning history and status
 * stay on the original question record.
 */
export async function commitImport(options: CommitImportOptions): Promise<CommitImportResult> {
  const { subjectId, rows, duplicateStrategy = 'skip', includeIncomplete = true } = options;
  const subject = await db.subjects.get(subjectId);
  if (!subject) throw new Error('所选科目不存在。');
  if (rows.length === 0) throw new Error('没有可导入的题目。');
  const now = Date.now();

  return db.transaction('rw', db.chapters, db.questions, async () => {
    const chapters = await db.chapters.where('subjectId').equals(subjectId).toArray();
    const chapterByName = new Map(chapters.map((chapter) => [chapter.name.trim(), chapter]));
    const newChapters: Chapter[] = [];
    let nextChapterOrder = chapters.reduce((max, chapter) => Math.max(max, chapter.order), -1) + 1;
    const touchedChapters = new Set<string>();

    const existing = (await db.questions.where('subjectId').equals(subjectId).toArray()).filter(
      (question) => question.deletedAt === undefined,
    );
    const byFingerprint = new Map<string, Question>();
    for (const question of existing) {
      byFingerprint.set(fingerprintQuestion(question), question);
    }

    const result: CommitImportResult = {
      subjectId,
      created: 0,
      overwritten: 0,
      skipped: 0,
      invalidSkipped: 0,
      incomplete: 0,
      chapterIds: [],
    };

    const ensureChapter = (name: string): Chapter | null => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const found = chapterByName.get(trimmed);
      if (found) return found;
      const chapter: Chapter = {
        id: uid('chapter'),
        subjectId,
        name: trimmed,
        order: nextChapterOrder,
        createdAt: now,
        updatedAt: now,
      };
      nextChapterOrder += 1;
      chapterByName.set(trimmed, chapter);
      newChapters.push(chapter);
      return chapter;
    };

    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      if (!hasAnyContent(row)) {
        result.skipped += 1;
        continue;
      }
      const valid = validateImportRow(row).errors.length === 0;
      if (!valid && !includeIncomplete) {
        result.invalidSkipped += 1;
        continue;
      }

      // Chapter is intentionally not part of the duplicate signature.
      const baseDraft = rowToQuestionDraft(subjectId, null, row);
      const fingerprint = fingerprintQuestion(baseDraft);
      const duplicate = byFingerprint.get(fingerprint);
      if (duplicate && duplicateStrategy === 'skip') {
        result.skipped += 1;
        continue;
      }

      const chapter = ensureChapter(row.chapterName);
      const draft = rowToQuestionDraft(subjectId, chapter?.id ?? null, row);
      const content = {
        chapterId: draft.chapterId,
        type: draft.type,
        stem: draft.stem,
        options: draft.options as Option[],
        answer: draft.answer,
        analysis: draft.analysis,
        images: draft.images,
      };

      if (duplicate && duplicateStrategy === 'overwrite') {
        const updated: Question = {
          ...duplicate,
          ...content,
          deletedAt: undefined,
          updatedAt: now + index,
        };
        await db.questions.put(updated);
        byFingerprint.set(fingerprint, updated);
        result.overwritten += 1;
        result.incomplete += valid ? 0 : 1;
        if (chapter) touchedChapters.add(chapter.id);
        continue;
      }

      const question: Question = {
        id: uid('question'),
        subjectId,
        ...content,
        uncertain: false,
        mastered: false,
        wrongCount: 0,
        wrongStatus: 'none',
        createdAt: now + index,
        updatedAt: now + index,
      };
      await db.questions.add(question);
      byFingerprint.set(fingerprint, question);
      result.created += 1;
      result.incomplete += valid ? 0 : 1;
      if (chapter) touchedChapters.add(chapter.id);
    }

    if (newChapters.length > 0) await db.chapters.bulkAdd(newChapters);
    result.chapterIds = [...touchedChapters];
    return result;
  });
}
