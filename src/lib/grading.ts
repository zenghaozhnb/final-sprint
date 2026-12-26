import type { AttemptResult, Option, Question, QuestionType } from '../types';

/** Trim, normalize full-width characters, lowercase, and collapse whitespace. */
export function normalizeText(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function choiceIds(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim().toUpperCase()).filter(Boolean)));
}

function answerIds(question: Pick<Question, 'answer'>): Set<string> {
  return new Set(choiceIds(question.answer));
}

/**
 * Grade a submitted response against an answer key.
 * Only multiple-choice questions can be partially correct: a non-empty,
 * strict subset of the correct options with no incorrect option selected.
 */
export function gradeAnswer(question: Pick<Question, 'type' | 'answer'>, response: string[]): AttemptResult {
  if (question.type === 'blank') {
    const accepted = new Set(question.answer.map(normalizeText).filter(Boolean));
    const responseText = normalizeText(response[0] ?? '');
    return responseText && accepted.has(responseText) ? 'correct' : 'wrong';
  }

  const correct = answerIds(question);
  const chosen = new Set(choiceIds(response));

  if (question.type === 'single' || question.type === 'judge') {
    if (response.length !== 1 || chosen.size !== 1 || correct.size !== 1) return 'wrong';
    return chosen.has([...correct][0]) ? 'correct' : 'wrong';
  }

  if (question.type === 'multiple') {
    if (chosen.size === 0) return 'wrong';
    if (chosen.size === correct.size && [...chosen].every((id) => correct.has(id))) return 'correct';
    if ([...chosen].every((id) => correct.has(id))) return 'partial';
    return 'wrong';
  }

  return 'wrong';
}

function optionLabel(options: Option[], id: string): string {
  return options.find((option) => option.id === id)?.text ?? id;
}

/** Human-readable answer text, safe for UI and exports. */
export function formatAnswer(
  question: Pick<Question, 'type' | 'options' | 'answer'>,
  response: string[] = [],
): string {
  const values = response.filter((value) => value.trim() !== '');
  if (values.length === 0) return '';

  if (question.type === 'blank') return values.filter((value) => value.trim() !== '').join(' / ');

  if (question.type === 'judge') {
    return values.map((id) => optionLabel(question.options ?? [], id)).join('、');
  }

  return choiceIds(values).join('、');
}

/** Whether a question has everything the grading engine needs to mark it. */
export function isQuestionGradable(question: Question): boolean {
  const hasStem = Boolean(question.stem && question.stem.trim());
  const hasImages = Boolean(question.images && question.images.length > 0);
  if (!hasStem && !hasImages) return false;

  const answers = question.answer?.map((value) => value.trim()).filter(Boolean) ?? [];
  if (answers.length === 0) return false;
  if (question.type === 'blank') return true;

  if (question.type !== 'single' && question.type !== 'multiple' && question.type !== 'judge') return false;
  const options = question.options ?? [];
  if (options.length < 2) return false;
  const ids = options.map((option) => option.id.trim());
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return false;
  if (options.some((option) => !option.text || !option.text.trim())) return false;
  if (question.type !== 'multiple' && answers.length !== 1) return false;

  const optionSet = new Set(ids);
  const answerSet = new Set(answers);
  if (answerSet.size !== answers.length) return false;
  return answers.every((id) => optionSet.has(id));
}

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  single: '单选题',
  multiple: '多选题',
  judge: '判断题',
  blank: '填空题',
};

export const RESULT_LABEL: Record<AttemptResult, string> = {
  correct: '全对',
  partial: '部分正确',
  wrong: '错误',
};
