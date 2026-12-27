import type { AppSetting, FeedbackMode } from '../types';

export type PracticeMode = 'practice' | 'recite';

export interface AnswerKeys {
  /** Keyboard shortcuts for the first eight answer options, in display order. */
  optionKeys: string[];
  submitNext: string;
  uncertain: string;
}

export interface PracticeDefaults {
  mode: PracticeMode;
  feedback: FeedbackMode;
  autoNext: boolean;
}

export type KeyBindingTarget =
  | { kind: 'option'; index: number }
  | { kind: 'submitNext' }
  | { kind: 'uncertain' };

export type ResolvedKeyAction =
  | { type: 'option'; index: number }
  | { type: 'submitNext' }
  | { type: 'uncertain' };

export type SetAnswerKeyResult =
  | { ok: true; keys: AnswerKeys }
  | { ok: false; error: string };

export const ANSWER_KEYS_SETTING = 'answerKeys';
export const PRACTICE_DEFAULTS_SETTING = 'practiceDefaults';
export const OPTION_IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;
export const OPTION_KEY_COUNT = OPTION_IDS.length;

export function defaultAnswerKeys(): AnswerKeys {
  return {
    optionKeys: [...OPTION_IDS],
    submitNext: 'Enter',
    uncertain: 'M',
  };
}

export function defaultPracticeDefaults(): PracticeDefaults {
  return {
    mode: 'practice',
    feedback: 'immediate',
    autoNext: false,
  };
}

/**
 * Turn a browser `KeyboardEvent.key` (or a stored key name) into the one
 * canonical form used by both settings and the answer-session hotkeys.
 * Returns null for Enter-adjacent or modified keys we intentionally ignore.
 */
export function normalizeBindingKey(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  if (raw === ' ' || raw === 'Spacebar' || raw === 'Space') return 'Space';
  if (raw === 'Enter') return 'Enter';
  if (raw.length !== 1) return null;
  if (/^[a-z]$/i.test(raw)) return raw.toUpperCase();
  if (/^[0-9]$/.test(raw)) return raw;
  return null;
}

export function answerKeyLabel(key: string): string {
  return key === 'Space' ? '空格' : key;
}

function actionLabel(target: KeyBindingTarget): string {
  if (target.kind === 'option') return `选项 ${OPTION_IDS[target.index] ?? target.index + 1}`;
  return target.kind === 'submitNext' ? '提交 / 下一题' : '标记不确定';
}

function targetKey(keys: AnswerKeys, target: KeyBindingTarget): string | null {
  if (target.kind === 'option') return keys.optionKeys[target.index] ?? null;
  return target.kind === 'submitNext' ? keys.submitNext : keys.uncertain;
}

function withKey(keys: AnswerKeys, target: KeyBindingTarget, nextKey: string): AnswerKeys {
  if (target.kind === 'option') {
    const optionKeys = [...keys.optionKeys];
    optionKeys[target.index] = nextKey;
    return { ...keys, optionKeys };
  }
  return target.kind === 'submitNext' ? { ...keys, submitNext: nextKey } : { ...keys, uncertain: nextKey };
}

function bindingsOf(keys: AnswerKeys): { target: KeyBindingTarget; key: string; label: string }[] {
  const bindings: { target: KeyBindingTarget; key: string; label: string }[] = keys.optionKeys.map((key, index) => ({
    target: { kind: 'option', index },
    key,
    label: actionLabel({ kind: 'option', index }),
  }));
  bindings.push(
    { target: { kind: 'submitNext' }, key: keys.submitNext, label: actionLabel({ kind: 'submitNext' }) },
    { target: { kind: 'uncertain' }, key: keys.uncertain, label: actionLabel({ kind: 'uncertain' }) },
  );
  return bindings;
}

/** Change one binding unless the key is invalid, already used by another action, or out of range. */
export function setAnswerKey(keys: AnswerKeys, target: KeyBindingTarget, rawKey: string): SetAnswerKeyResult {
  if (target.kind === 'option' && (!Number.isInteger(target.index) || target.index < 0 || target.index >= OPTION_KEY_COUNT)) {
    return { ok: false, error: '只能为前 8 个选项设置快捷键。' };
  }
  const nextKey = normalizeBindingKey(rawKey);
  if (!nextKey) {
    return { ok: false, error: '这个键不能用。请按单个字母、数字、Enter 或空格。' };
  }
  if (targetKey(keys, target) === nextKey) return { ok: true, keys };

  for (const binding of bindingsOf(keys)) {
    if (binding.key !== nextKey) continue;
    let sameTarget = false;
    if (binding.target.kind === 'option' && target.kind === 'option') {
      sameTarget = binding.target.index === target.index;
    } else {
      sameTarget = binding.target.kind === target.kind;
    }
    if (sameTarget) return { ok: true, keys };
    return {
      ok: false,
      error: `键「${answerKeyLabel(nextKey)}」已经被「${binding.label}」使用，请换一个键，或先改掉原来的绑定。`,
    };
  }
  return { ok: true, keys: withKey(keys, target, nextKey) };
}

export function resolveKeyAction(keys: AnswerKeys, rawKey: string): ResolvedKeyAction | null {
  const key = normalizeBindingKey(rawKey);
  if (!key) return null;
  if (key === keys.submitNext) return { type: 'submitNext' };
  if (key === keys.uncertain) return { type: 'uncertain' };
  const index = keys.optionKeys.indexOf(key);
  return index >= 0 ? { type: 'option', index } : null;
}

export function keyForOption(keys: AnswerKeys, index: number): string | null {
  return keys.optionKeys[index] ?? null;
}

function sanitizeStoredKeys(raw: unknown): AnswerKeys | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as { optionKeys?: unknown; submitNext?: unknown; uncertain?: unknown };
  if (!Array.isArray(candidate.optionKeys) || candidate.optionKeys.length !== OPTION_KEY_COUNT) return null;
  const optionKeys = candidate.optionKeys.map((value) => (typeof value === 'string' ? normalizeBindingKey(value) : null));
  const submitNext = typeof candidate.submitNext === 'string' ? normalizeBindingKey(candidate.submitNext) : null;
  const uncertain = typeof candidate.uncertain === 'string' ? normalizeBindingKey(candidate.uncertain) : null;
  if (optionKeys.some((value) => value === null) || !submitNext || !uncertain) return null;
  const completeOptionKeys = optionKeys as string[];
  const allKeys = [...completeOptionKeys, submitNext, uncertain];
  if (new Set(allKeys).size !== allKeys.length) return null;
  return { optionKeys: completeOptionKeys, submitNext, uncertain };
}

/** Settings from a backup may be missing, older, or hand-edited; anything invalid rolls back to defaults. */
export function readAnswerKeys(settings: AppSetting[] | undefined): AnswerKeys {
  const stored = settings?.find((setting) => setting.key === ANSWER_KEYS_SETTING)?.value;
  return sanitizeStoredKeys(stored) ?? defaultAnswerKeys();
}

export function answerKeysEqual(left: AnswerKeys, right: AnswerKeys): boolean {
  return left.submitNext === right.submitNext
    && left.uncertain === right.uncertain
    && left.optionKeys.length === right.optionKeys.length
    && left.optionKeys.every((key, index) => key === right.optionKeys[index]);
}

export function readPracticeDefaults(settings: AppSetting[] | undefined): PracticeDefaults {
  const defaults = defaultPracticeDefaults();
  const stored = settings?.find((setting) => setting.key === PRACTICE_DEFAULTS_SETTING)?.value;
  if (!stored || typeof stored !== 'object') return defaults;
  const candidate = stored as { mode?: unknown; feedback?: unknown; autoNext?: unknown };
  return {
    mode: candidate.mode === 'recite' ? 'recite' : defaults.mode,
    feedback: candidate.feedback === 'deferred' ? 'deferred' : defaults.feedback,
    autoNext: candidate.autoNext === true,
  };
}

export function practiceDefaultsEqual(left: PracticeDefaults, right: PracticeDefaults): boolean {
  return left.mode === right.mode && left.feedback === right.feedback && left.autoNext === right.autoNext;
}
