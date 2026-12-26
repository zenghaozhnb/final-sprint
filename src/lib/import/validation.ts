import type { Option, Question, QuestionType } from '../../types';
import type { ImportRow } from './textParser';
import { normalizeText } from '../grading';

export interface ImportRowValidation {
  errors: string[];
  warnings: string[];
}

function textOptions(type: QuestionType, options: Option[]): Option[] {
  const normalized = options
    .map((option, index) => ({
      id: (option.id || String.fromCharCode(65 + index)).trim().toUpperCase(),
      text: option.text.trim(),
    }))
    .filter((option) => option.id !== '' || option.text !== '');
  if (type === 'blank') return [];
  if (type === 'judge') {
    return [
      { id: 'A', text: '正确' },
      { id: 'B', text: '错误' },
    ];
  }
  return normalized;
}

function textAnswers(type: QuestionType, answer: string[]): string[] {
  if (type === 'blank') return answer.map((item) => item.trim()).filter(Boolean);
  if (type === 'judge') return answer.map((item) => item.trim().toUpperCase()).filter(Boolean);
  return answer.map((item) => item.trim().toUpperCase()).filter(Boolean);
}

/** Everything a caller needs to persist an edited preview row as a draft. */
export function rowToQuestionDraft(
  subjectId: string,
  chapterId: string | null,
  row: ImportRow,
): Pick<Question, 'subjectId' | 'chapterId' | 'type' | 'stem' | 'options' | 'answer' | 'analysis' | 'images'> {
  return {
    subjectId,
    chapterId,
    type: row.type,
    stem: row.stem.trim(),
    options: textOptions(row.type, row.options),
    answer: textAnswers(row.type, row.answer),
    analysis: row.analysis.trim() || undefined,
    images: row.images.length > 0 ? [...row.images] : undefined,
  };
}

/**
 * Validate a single editable row. The same rules are shared by the preview UI
 * and by tests; a row with errors can still be kept as an incomplete question.
 */
export function validateImportRow(row: ImportRow): ImportRowValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const stem = row.stem.trim();
  const hasImages = row.images.length > 0 && row.images.some((image) => image.trim() !== '');

  if (!stem && !hasImages) errors.push('缺少题干或题目图片。');

  if (row.type === 'blank') {
    const answers = row.answer.map((item) => item.trim()).filter(Boolean);
    if (answers.length === 0) errors.push('缺少答案。');
  } else {
    const options = row.options;
    if (options.length < 2) errors.push('选择题至少需要两个选项。');
    const ids = new Set<string>();
    options.forEach((option, index) => {
      const id = option.id.trim().toUpperCase();
      const fallbackLabel = String.fromCharCode(65 + index);
      if (!id) errors.push(`选项 ${fallbackLabel} 缺少编号。`);
      if (id && ids.has(id)) errors.push(`选项 ${id} 重复了。`);
      ids.add(id);
      if (!option.text.trim()) errors.push(`选项 ${id || fallbackLabel} 还没有内容。`);
    });
    const answers = row.answer.map((item) => item.trim().toUpperCase()).filter(Boolean);
    if (answers.length === 0) errors.push('缺少答案。');
    if (row.type !== 'multiple' && answers.length > 1) errors.push('单选题或判断题只能有一个答案。');
    if (answers.some((answer) => !ids.has(answer))) errors.push('答案字母不在选项范围内，请检查答案。');
    if (row.type === 'multiple' && answers.length === 1) warnings.push('多选题只有一个正确答案，请确认是否应为单选题。');
    if (row.type === 'judge' && options.length < 2) errors.push('判断题缺少“正确 / 错误”选项。');
  }

  if (row.typeWasGuessed) warnings.unshift('题型是根据选项和答案自动推测的，请确认。');
  return { errors, warnings };
}

export function isRowValid(row: ImportRow): boolean {
  return validateImportRow(row).errors.length === 0;
}

export function countRowErrors(rows: ImportRow[]): number {
  return rows.reduce((total, row) => total + (isRowValid(row) ? 0 : 1), 0);
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function hex(hash: number): string {
  return hash.toString(16).padStart(8, '0');
}

/**
 * Signature used for duplicate detection: type + normalized stem + normalized
 * options. Answer / analysis / images are deliberately excluded so re-import
 * with "overwrite" can correct a key or explanation while keeping the
 * question's id, wrong-count history and mastery status.
 */
export function fingerprintQuestion(
  question: Pick<Question, 'type' | 'stem' | 'options' | 'answer'> & { images?: string[] },
): string {
  const stem = normalizeText(question.stem);
  const options =
    question.type === 'blank'
      ? ''
      : question.options
          .map((option) => `${option.id.trim().toUpperCase()}:${normalizeText(option.text)}`)
          .sort()
          .join('\u001f');
  const content = `${question.type}\u001e${stem}\u001e${options}`;
  return `fp_${hex(fnv1a(content))}`;
}

export function fingerprintRow(row: ImportRow, subjectId: string, chapterId: string | null): string {
  return fingerprintQuestion(rowToQuestionDraft(subjectId, chapterId, row));
}
