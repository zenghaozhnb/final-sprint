import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/db';
import {
  clearAllData,
  createSubject,
  startPracticeSession,
} from '../src/db/repository';
import { commitImport } from '../src/lib/import/commit';
import { fingerprintQuestion, rowToQuestionDraft, validateImportRow } from '../src/lib/import/validation';
import { parseTextQuestions, type ImportRow } from '../src/lib/import/textParser';

function singleRow(overrides: Partial<ImportRow> = {}): ImportRow {
  return {
    id: 'row_test',
    sourceFile: 'sample.xlsx',
    chapterName: '第一章',
    type: 'single',
    typeWasGuessed: false,
    stem: '下面哪个是质数？',
    options: [
      { id: 'A', text: '4' },
      { id: 'B', text: '7' },
      { id: 'C', text: '9' },
    ],
    answer: ['B'],
    analysis: '',
    images: [],
    ...overrides,
  };
}

describe('validateImportRow / fingerprintQuestion', () => {
  it('reports useful field errors', () => {
    const result = validateImportRow(
      singleRow({ stem: '', answer: [], options: [{ id: 'A', text: '' }, { id: 'B', text: '乙' }] }),
    );
    expect(result.errors).toContain('缺少题干或题目图片。');
    expect(result.errors).toContain('缺少答案。');
    expect(result.errors).toContain('选项 A 还没有内容。');
  });

  it('accepts an image-only stem and warns about guessed type / single-answer multiple', () => {
    const row = singleRow({
      type: 'multiple',
      typeWasGuessed: true,
      stem: '',
      images: ['data:image/png;base64,AAA'],
      answer: ['A'],
    });
    const result = validateImportRow(row);
    expect(result.errors).toEqual([]);
    expect(result.warnings.length).toBe(2);
  });

  it('normalizes whitespace/case and ignores answer corrections when matching duplicates', () => {
    const first = rowToQuestionDraft('subject', null, singleRow());
    const second = rowToQuestionDraft(
      'subject',
      null,
      singleRow({
        stem: '  下面哪个是质数？ ',
        options: first.options.map((option) => ({ ...option, text: option.text.toUpperCase() })),
        answer: ['A'],
        analysis: '订正后的解析',
      }),
    );
    expect(fingerprintQuestion(first)).toBe(fingerprintQuestion(second));
    expect(fingerprintQuestion({ ...first, stem: '下面哪个是偶数？' })).not.toBe(fingerprintQuestion(first));
  });
});

describe('commitImport', () => {
  beforeEach(async () => {
    await clearAllData();
  });

  it('creates chapters, skips duplicates, can keep duplicates, and preserves history on overwrite', async () => {
    const subject = await createSubject('导入测试');
    const row = singleRow();
    const rows = parseTextQuestions(
      '1. 下面哪个是质数？\nA. 4\nB. 7\nC. 9\n答案：B\n解析：7 只有 1 和它本身两个因数。',
      'import.txt',
      { chapterName: '第一章' },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].analysis).toBe('7 只有 1 和它本身两个因数。');

    const first = await commitImport({ subjectId: subject.id, rows: [row, ...rows], duplicateStrategy: 'skip' });
    expect(first.created).toBe(1);
    expect(first.skipped).toBe(1);
    expect(first.chapterIds).toHaveLength(1);
    const stored = await db.questions.where('subjectId').equals(subject.id).toArray();
    expect(stored).toHaveLength(1);
    expect(stored[0].chapterId).toBeTruthy();

    // Give the original a learning history, then re-import a corrected answer.
    await db.questions.put({
      ...stored[0],
      wrongCount: 3,
      wrongStatus: 'pending',
      mastered: false,
      lastWrongAnswer: 'A',
      lastWrongAt: 12345,
    });
    const corrected = { ...row, id: 'row_corrected', answer: ['A'], analysis: '纠正后的解析' };
    const overwrite = await commitImport({ subjectId: subject.id, rows: [corrected], duplicateStrategy: 'overwrite' });
    expect(overwrite.overwritten).toBe(1);
    expect(overwrite.created).toBe(0);
    const afterOverwrite = await db.questions.get(stored[0].id);
    expect(afterOverwrite).toMatchObject({
      answer: ['A'],
      analysis: '纠正后的解析',
      wrongCount: 3,
      wrongStatus: 'pending',
      lastWrongAt: 12345,
    });
    expect(await db.questions.where('subjectId').equals(subject.id).count()).toBe(1);

    const skipped = await commitImport({ subjectId: subject.id, rows: [corrected], duplicateStrategy: 'skip' });
    expect(skipped.skipped).toBe(1);

    const kept = await commitImport({ subjectId: subject.id, rows: [corrected], duplicateStrategy: 'keep' });
    expect(kept.created).toBe(1);
    expect(await db.questions.where('subjectId').equals(subject.id).count()).toBe(2);
  });

  it('stores unfinished questions without making them available for practice', async () => {
    const subject = await createSubject('未完成题测试');
    const incomplete = singleRow({
      chapterName: '待补全',
      stem: '照片里没有识别出来的题',
      options: [],
      answer: [],
    });
    const result = await commitImport({ subjectId: subject.id, rows: [incomplete], includeIncomplete: true });
    expect(result.created).toBe(1);
    expect(result.incomplete).toBe(1);
    const question = (await db.questions.where('subjectId').equals(subject.id).toArray())[0];
    expect(question.answer).toEqual([]);
    await expect(
      startPracticeSession({ subjectId: subject.id, feedback: 'immediate' }),
    ).rejects.toThrow('没有可练习的题目');

    const skipped = await commitImport({ subjectId: subject.id, rows: [incomplete], includeIncomplete: false });
    expect(skipped.created).toBe(0);
    expect(skipped.invalidSkipped).toBe(1);
  });
});
