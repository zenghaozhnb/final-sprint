import { useId, useRef, type ChangeEvent } from 'react';
import { ImagePlus, Plus, Trash2, X } from 'lucide-react';
import type { Option, QuestionType } from '../types';
import { QUESTION_TYPE_LABEL } from '../lib/grading';
import { validateImportRow, type ImportRowValidation } from '../lib/import/validation';
import type { ImportRow } from '../lib/import/textParser';

export interface QuestionFormValue {
  type: QuestionType;
  stem: string;
  options: Option[];
  answer: string[];
  analysis: string;
  images: string[];
}

export const QUESTION_TYPE_OPTIONS: QuestionType[] = ['single', 'multiple', 'judge', 'blank'];

export function emptyQuestionForm(type: QuestionType = 'single'): QuestionFormValue {
  if (type === 'judge') {
    return {
      type,
      stem: '',
      options: [
        { id: 'A', text: '正确' },
        { id: 'B', text: '错误' },
      ],
      answer: ['A'],
      analysis: '',
      images: [],
    };
  }
  if (type === 'blank') {
    return { type, stem: '', options: [], answer: [''], analysis: '', images: [] };
  }
  return {
    type,
    stem: '',
    options: ['A', 'B', 'C', 'D'].map((id) => ({ id, text: '' })),
    answer: [],
    analysis: '',
    images: [],
  };
}

export function formValueToImportRow(value: QuestionFormValue): ImportRow {
  return {
    id: 'form-check',
    sourceFile: '',
    chapterName: '',
    type: value.type,
    typeWasGuessed: false,
    stem: value.stem,
    options: value.options.map((option) => ({ ...option })),
    answer: value.answer.map((item) => item.trim()).filter(Boolean),
    analysis: value.analysis,
    images: value.images,
  };
}

export function validateQuestionForm(value: QuestionFormValue): ImportRowValidation {
  const row = formValueToImportRow(value);
  if (value.type === 'blank' && row.answer.length === 0) {
    return { ...validateImportRow(row), errors: ['请填写参考答案。'] };
  }
  return validateImportRow(row);
}

/** Turns the editor's compact blank-answer text into multiple accepted answers. */
export function answersForSave(value: QuestionFormValue): string[] {
  if (value.type === 'blank') {
    const raw = value.answer[0] ?? '';
    return raw
      .split('|')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return value.answer.map((item) => item.trim()).filter(Boolean);
}

function nextTypeValue(value: QuestionFormValue, next: QuestionType): QuestionFormValue {
  if (next === value.type) return value;
  if (next === 'judge') {
    return {
      ...value,
      type: next,
      options: [
        { id: 'A', text: '正确' },
        { id: 'B', text: '错误' },
      ],
      answer: value.answer.some((item) => item === 'A' || item === 'B') && value.type !== 'blank' ? [value.answer[0] === 'B' ? 'B' : 'A'] : ['A'],
    };
  }
  if (next === 'blank') {
    return {
      ...value,
      type: next,
      options: [],
      answer: value.type === 'blank' ? value.answer : [''],
    };
  }
  const base =
    value.type === 'judge' || value.options.length < 2
      ? ['A', 'B', 'C', 'D'].map((id) => ({ id, text: '' }))
      : value.options.map((option) => ({ ...option }));
  let answer = value.answer.filter((item) => base.some((option) => option.id === item));
  if (next === 'single') answer = answer.slice(0, 1);
  return { ...value, type: next, options: base, answer };
}

export function QuestionForm({
  value,
  onChange,
  disabled = false,
}: {
  value: QuestionFormValue;
  onChange: (value: QuestionFormValue) => void;
  disabled?: boolean;
}) {
  const imageInput = useRef<HTMLInputElement>(null);
  const imageInputId = useId();
  const isChoice = value.type === 'single' || value.type === 'multiple';

  function update(patch: Partial<QuestionFormValue>) {
    onChange({ ...value, ...patch });
  }

  function updateOption(index: number, text: string) {
    update({ options: value.options.map((option, i) => (i === index ? { ...option, text } : option)) });
  }

  function removeOption(index: number) {
    if (value.options.length <= 2) return;
    const removed = value.options[index];
    const nextOptions = value.options.filter((_, i) => i !== index);
    update({ options: nextOptions, answer: value.answer.filter((item) => item !== removed.id) });
  }

  function addOption() {
    if (value.options.length >= 8) return;
    const id = String.fromCharCode(65 + value.options.length);
    update({ options: [...value.options, { id, text: '' }] });
  }

  function toggleAnswer(id: string) {
    if (value.type === 'multiple') {
      const next = value.answer.includes(id) ? value.answer.filter((item) => item !== id) : [...value.answer, id].sort();
      update({ answer: next });
    } else {
      update({ answer: [id] });
    }
  }

  async function addImages(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    const urls = await Promise.all(
      files.map(
        (file) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error ?? new Error('图片读取失败'));
            reader.readAsDataURL(file);
          }),
      ),
    );
    update({ images: [...value.images, ...urls] });
  }

  return (
    <div className="question-form">
      <fieldset className="field-group">
        <legend className="field-label">题型</legend>
        <div className="type-switch" role="group" aria-label="题型">
          {QUESTION_TYPE_OPTIONS.map((type) => (
            <button
              key={type}
              type="button"
              className={`type-switch-btn${value.type === type ? ' is-active' : ''}`}
              aria-pressed={value.type === type}
              disabled={disabled}
              onClick={() => onChange(nextTypeValue(value, type))}
            >
              {QUESTION_TYPE_LABEL[type]}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span className="field-label">题干</span>
        <textarea
          rows={4}
          value={value.stem}
          disabled={disabled}
          placeholder="输入题目内容。公式或复杂图形可以附在下面的图片里。"
          onChange={(event) => update({ stem: event.target.value })}
        />
      </label>

      {isChoice ? (
        <fieldset className="field-group">
          <legend className="field-label">选项</legend>
          <div className="option-editor">
            {value.options.map((option, index) => (
              <div className="option-editor-row" key={option.id}>
                <span className="option-letter">{option.id}</span>
                <input
                  type="text"
                  value={option.text}
                  disabled={disabled}
                  aria-label={`选项 ${option.id}`}
                  placeholder={`输入选项 ${option.id}`}
                  onChange={(event) => updateOption(index, event.target.value)}
                />
                <button
                  type="button"
                  className="icon-button icon-button-quiet"
                  aria-label={`删除选项 ${option.id}`}
                  disabled={disabled || value.options.length <= 2}
                  onClick={() => removeOption(index)}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
          {value.options.length < 8 ? (
            <button type="button" className="text-button" disabled={disabled} onClick={addOption}>
              <Plus size={16} aria-hidden="true" />
              添加一个选项
            </button>
          ) : null}
        </fieldset>
      ) : null}

      {value.type === 'blank' ? (
        <label className="field">
          <span className="field-label">参考答案</span>
          <input
            type="text"
            value={value.answer[0] ?? ''}
            disabled={disabled}
            placeholder="多个可接受答案用 | 分隔，例如：1919|五四运动"
            onChange={(event) => update({ answer: [event.target.value] })}
          />
          <span className="field-hint">判分时忽略大小写、前后空格和全半角差异；同义答案可用 | 列出。</span>
        </label>
      ) : (
        <fieldset className="field-group">
          <legend className="field-label">正确答案{value.type === 'multiple' ? '（可多选）' : ''}</legend>
          <div className="answer-picker">
            {(value.type === 'judge' ? value.options : value.options).map((option) => {
              const picked = value.answer.includes(option.id);
              const label = value.type === 'judge' ? (option.id === 'A' ? '正确' : '错误') : option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  className={`answer-pick${picked ? ' is-picked' : ''}`}
                  aria-pressed={picked}
                  aria-label={`${picked ? '已选择' : '选择'}正确答案 ${label}`}
                  disabled={disabled}
                  onClick={() => toggleAnswer(option.id)}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <span className="field-hint">
            {value.type === 'multiple' ? '多选题全部选对才算全对；没有选错但漏选会记为部分正确。' : '单选题和判断题只有一个正确答案。'}
          </span>
        </fieldset>
      )}

      <label className="field">
        <span className="field-label">解析（可选）</span>
        <textarea
          rows={3}
          value={value.analysis}
          disabled={disabled}
          placeholder="写下为什么，复习时会更有用。"
          onChange={(event) => update({ analysis: event.target.value })}
        />
      </label>

      <div className="field-group">
        <span className="field-label">题目图片（可选）</span>
        {value.images.length > 0 ? (
          <div className="image-editor-grid">
            {value.images.map((image, index) => (
              <div className="image-editor-item" key={`${image.slice(0, 30)}-${index}`}>
                <img src={image} alt={`题目图片 ${index + 1}`} />
                <button
                  type="button"
                  className="image-remove"
                  aria-label={`删除题目图片 ${index + 1}`}
                  disabled={disabled}
                  onClick={() => update({ images: value.images.filter((_, i) => i !== index) })}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <input ref={imageInput} id={imageInputId} type="file" accept="image/*" multiple hidden onChange={addImages} />
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={disabled}
          onClick={() => imageInput.current?.click()}
        >
          <ImagePlus size={16} aria-hidden="true" />
          添加图片
        </button>
      </div>
    </div>
  );
}
