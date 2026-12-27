import { describe, expect, it } from 'vitest';
import {
  ANSWER_KEYS_SETTING,
  PRACTICE_DEFAULTS_SETTING,
  defaultAnswerKeys,
  defaultPracticeDefaults,
  normalizeBindingKey,
  readAnswerKeys,
  readPracticeDefaults,
  resolveKeyAction,
  setAnswerKey,
} from '../src/lib/answerSettings';

describe('answer settings', () => {
  it('starts with readable defaults for every answer key', () => {
    expect(defaultAnswerKeys()).toEqual({
      optionKeys: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      submitNext: 'Enter',
      uncertain: 'M',
    });
    expect(defaultPracticeDefaults()).toEqual({
      mode: 'practice',
      feedback: 'immediate',
      autoNext: false,
    });
    expect(readAnswerKeys([])).toEqual(defaultAnswerKeys());
    expect(readPracticeDefaults([])).toEqual(defaultPracticeDefaults());
  });

  it('normalizes the keys a browser can send without accepting arbitrary keys', () => {
    expect(normalizeBindingKey('a')).toBe('A');
    expect(normalizeBindingKey('7')).toBe('7');
    expect(normalizeBindingKey(' ')).toBe('Space');
    expect(normalizeBindingKey('Space')).toBe('Space');
    expect(normalizeBindingKey('Enter')).toBe('Enter');
    expect(normalizeBindingKey('Escape')).toBeNull();
    expect(normalizeBindingKey('ArrowLeft')).toBeNull();
    expect(normalizeBindingKey('Ctrl')).toBeNull();
    expect(normalizeBindingKey('a1')).toBeNull();
  });

  it('reads valid persisted settings and falls back safely for malformed values', () => {
    const storedKeys = {
      optionKeys: ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i'],
      submitNext: ' ',
      uncertain: 'm',
    };
    const settings = [
      { key: ANSWER_KEYS_SETTING, value: storedKeys },
      { key: PRACTICE_DEFAULTS_SETTING, value: { mode: 'recite', feedback: 'deferred', autoNext: true } },
    ];
    expect(readAnswerKeys(settings)).toEqual({
      optionKeys: ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I'],
      submitNext: 'Space',
      uncertain: 'M',
    });
    expect(readPracticeDefaults(settings)).toEqual({ mode: 'recite', feedback: 'deferred', autoNext: true });

    expect(readAnswerKeys([{ key: ANSWER_KEYS_SETTING, value: { optionKeys: ['A', 'A'], submitNext: 'Enter', uncertain: 'M' } }]))
      .toEqual(defaultAnswerKeys());
    expect(readAnswerKeys([{ key: ANSWER_KEYS_SETTING, value: null }])).toEqual(defaultAnswerKeys());
    expect(readPracticeDefaults([
      { key: PRACTICE_DEFAULTS_SETTING, value: { mode: 'exam', feedback: 'deferred', autoNext: 'yes' } },
    ])).toEqual({ mode: 'practice', feedback: 'deferred', autoNext: false });
  });

  it('rebinds an answer key, preserves the other bindings and never mutates the input', () => {
    const before = defaultAnswerKeys();
    const result = setAnswerKey(before, { kind: 'option', index: 0 }, 'z');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.keys.optionKeys).toEqual(['Z', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    expect(result.keys.submitNext).toBe('Enter');
    expect(result.keys.uncertain).toBe('M');
    expect(before.optionKeys[0]).toBe('A');
    expect(result.keys).not.toBe(before);

    const submit = setAnswerKey(result.keys, { kind: 'submitNext' }, ' ');
    expect(submit.ok && submit.keys.submitNext).toBe('Space');
    const uncertain = setAnswerKey(submit.ok ? submit.keys : result.keys, { kind: 'uncertain' }, '9');
    expect(uncertain.ok && uncertain.keys.uncertain).toBe('9');
  });

  it('accepts pressing the key that is already assigned to the same action', () => {
    const before = defaultAnswerKeys();
    const result = setAnswerKey(before, { kind: 'submitNext' }, 'Enter');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.keys).toEqual(before);
  });

  it('rejects duplicate bindings with a message naming both actions', () => {
    const keys = defaultAnswerKeys();
    const optionClash = setAnswerKey(keys, { kind: 'option', index: 1 }, 'a');
    expect(optionClash.ok).toBe(false);
    if (!optionClash.ok) expect(optionClash.error).toContain('选项 A');

    const submitClash = setAnswerKey(keys, { kind: 'submitNext' }, 'm');
    expect(submitClash.ok).toBe(false);
    if (!submitClash.ok) expect(submitClash.error).toContain('标记不确定');

    const uncertainClash = setAnswerKey(keys, { kind: 'uncertain' }, 'c');
    expect(uncertainClash.ok).toBe(false);
    if (!uncertainClash.ok) expect(uncertainClash.error).toContain('选项 C');
  });

  it('rejects keys that are not a single letter, digit, Enter or Space', () => {
    for (const raw of ['Shift', 'ArrowUp', 'F1', 'Insert', '']) {
      const result = setAnswerKey(defaultAnswerKeys(), { kind: 'option', index: 2 }, raw);
      expect(result.ok).toBe(false);
    }
  });

  it('resolves a pressed key to exactly one action', () => {
    const keys = {
      optionKeys: ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I'],
      submitNext: 'Space',
      uncertain: 'M',
    };
    expect(resolveKeyAction(keys, 'q')).toEqual({ type: 'option', index: 0 });
    expect(resolveKeyAction(keys, 'W')).toEqual({ type: 'option', index: 1 });
    expect(resolveKeyAction(keys, ' ')).toEqual({ type: 'submitNext' });
    expect(resolveKeyAction(keys, 'm')).toEqual({ type: 'uncertain' });
    expect(resolveKeyAction(keys, 'A')).toBeNull();
    expect(resolveKeyAction(keys, 'Shift')).toBeNull();
  });
});
