import { useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Check,
  CircleAlert,
  CircleCheckBig,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Info,
  Layers,
  LoaderCircle,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useBankData, chapterMapOf } from '../hooks/useBankData';
import { createSubject } from '../db/repository';
import { commitImport, type CommitImportResult, type DuplicateStrategy } from '../lib/import/commit';
import {
  SUPPORTED_IMPORT_ACCEPT,
  getImportKind,
  parseImportFile,
  type ImportProgress,
} from '../lib/import/index';
import { TEMPLATE_FILENAME, buildImportTemplate } from '../lib/import/sheet';
import type { ImportRow } from '../lib/import/textParser';
import { validateImportRow } from '../lib/import/validation';
import { formatAnswer, QUESTION_TYPE_LABEL } from '../lib/grading';
import { downloadBlob } from '../lib/download';
import {
  answersForSave,
  emptyQuestionForm,
  QuestionForm,
  validateQuestionForm,
  type QuestionFormValue,
} from '../components/QuestionForm';
import { EmptyState, Modal, PageHeader, PageLoading, ProgressBar, Switch } from '../components/ui';
import { useToast } from '../components/Toast';

const SUBJECT_COLORS = ['#147d67', '#2f6f9f', '#b86b2d', '#8b5ca8', '#3f7d4e', '#b34d62', '#596773', '#b58a25'];

type Step = 'select' | 'review' | 'done';

function subjectNameFromFile(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[（(][^）)]*[）)]/g, '').trim();
  const cleaned = base.replace(/[\s_\-—]*(?:题库|题目|试题|期末复习|复习题)$/u, '').trim();
  return cleaned.slice(0, 40) || '我的科目';
}

function rowForDisplay(row: ImportRow): { type: ImportRow['type']; options: { id: string; text: string }[]; answer: string[] } {
  const options =
    row.type === 'blank'
      ? []
      : row.type === 'judge'
        ? [
            { id: 'A', text: '正确' },
            { id: 'B', text: '错误' },
          ]
        : row.options.map((option) => ({ id: option.id.toUpperCase(), text: option.text }));
  return { type: row.type, options, answer: row.answer };
}

function formFromRow(row: ImportRow): QuestionFormValue {
  return {
    type: row.type,
    stem: row.stem,
    options:
      row.type === 'judge'
        ? [
            { id: 'A', text: '正确' },
            { id: 'B', text: '错误' },
          ]
        : row.options.map((option) => ({ ...option })),
    answer: row.type === 'blank' ? [row.answer.join('|')] : [...row.answer],
    analysis: row.analysis,
    images: [...row.images],
  };
}

export function ImportPage() {
  const data = useBankData();
  const toast = useToast();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>('select');
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [chapterOverride, setChapterOverride] = useState('');
  const [parsing, setParsing] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [target, setTarget] = useState<string>('new');
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(SUBJECT_COLORS[0]);
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>('skip');
  const [includeIncomplete, setIncludeIncomplete] = useState(true);
  const [committing, setCommitting] = useState(false);
  const [result, setResult] = useState<{ result: CommitImportResult; subjectId: string; subjectName: string } | null>(null);
  const [editing, setEditing] = useState<ImportRow | null>(null);
  const [editForm, setEditForm] = useState<QuestionFormValue>(emptyQuestionForm());
  const [editChapter, setEditChapter] = useState('');

  if (!data) return <PageLoading />;

  const existingSubjects = data.subjects;
  const chapters = data.chapters;
  const chapterMap = chapterMapOf(chapters);
  const editValidation = validateQuestionForm(editForm);
  const validCount = rows.filter((row) => validateImportRow(row).errors.length === 0).length;
  const invalidCount = rows.length - validCount;
  const stepIndex = step === 'select' ? 0 : step === 'review' ? 1 : 2;

  function resetToSelect() {
    setStep('select');
    setFile(null);
    setRows([]);
    setProgress(null);
    setResult(null);
    setEditing(null);
    setChapterOverride('');
  }

  function openFilePicker() {
    if (parsing) return;
    fileInputRef.current?.click();
  }

  async function startParse(nextFile: File) {
    const kind = getImportKind(nextFile.name, nextFile.type);
    if (!kind) {
      toast('暂不支持这种文件格式，请使用 Excel、CSV、Word、PPT、PDF 或图片。', 'error');
      return;
    }
    setFile(nextFile);
    setParsing(true);
    setProgress({ stage: 'reading', message: '准备读取文件…' });
    try {
      const parsed = await parseImportFile(nextFile, {
        chapterName: chapterOverride.trim() || undefined,
        onProgress: (value) => setProgress(value),
      });
      setRows(parsed);
      setTarget(existingSubjects.length > 0 ? existingSubjects[0].id : 'new');
      setNewName(subjectNameFromFile(nextFile.name));
      setResult(null);
      setStep('review');
      if (parsed.length === 0) {
        toast('这次没有识别到完整题目，可以在预览里检查，或换一种格式试试。', 'info');
      } else {
        toast(`识别出 ${parsed.length} 道题。核对一下，再放进题库。`, 'success');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '文件解析失败，请换一份文件试试。', 'error');
      setFile(null);
    } finally {
      setParsing(false);
      setProgress(null);
    }
  }

  function handleFileInput(fileList: FileList | null) {
    const nextFile = fileList?.[0];
    if (nextFile) void startParse(nextFile);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (parsing) return;
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) void startParse(dropped);
  }

  function handleDropzoneKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openFilePicker();
    }
  }

  function downloadTemplate() {
    const bytes = buildImportTemplate();
    const blob = new Blob([new Uint8Array(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    downloadBlob(blob, TEMPLATE_FILENAME);
    toast('模板已开始下载，照着填好再拖回来就行。', 'success');
  }

  function openRowEdit(row: ImportRow) {
    setEditing(row);
    setEditForm(formFromRow(row));
    setEditChapter(row.chapterName);
  }

  function saveRowEdit() {
    if (!editing || editValidation.errors.length > 0) return;
    const type = editForm.type;
    const cleanOptions =
      type === 'blank'
        ? []
        : type === 'judge'
          ? [
              { id: 'A', text: '正确' },
              { id: 'B', text: '错误' },
            ]
          : editForm.options.map((option) => ({ id: option.id.toUpperCase(), text: option.text.trim() }));
    const next: ImportRow = {
      ...editing,
      type,
      stem: editForm.stem.trim(),
      options: cleanOptions,
      answer: answersForSave(editForm),
      analysis: editForm.analysis.trim(),
      images: [...editForm.images],
      chapterName: editChapter.trim(),
      typeWasGuessed: false,
    };
    setRows((current) => current.map((row) => (row.id === editing.id ? next : row)));
    setEditing(null);
  }

  function removeRow(row: ImportRow) {
    setRows((current) => current.filter((item) => item.id !== row.id));
    if (editing?.id === row.id) setEditing(null);
  }

  async function commit() {
    if (rows.length === 0 || committing) return;
    if (target === 'new' && !newName.trim()) {
      toast('请先给新科目起个名字。', 'error');
      return;
    }
    setCommitting(true);
    try {
      let subjectId = target;
      let subjectName = '';
      if (target === 'new') {
        const created = await createSubject(newName.trim(), newColor);
        subjectId = created.id;
        subjectName = created.name;
      } else {
        const existing = existingSubjects.find((subject) => subject.id === target);
        if (!existing) throw new Error('所选科目不存在，请重新选择。');
        subjectName = existing.name;
      }
      const importResult = await commitImport({
        subjectId,
        rows,
        duplicateStrategy,
        includeIncomplete,
      });
      setResult({ result: importResult, subjectId, subjectName });
      setStep('done');
      toast('导入完成，题目已经放进你的题库。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '导入失败，请稍后再试。', 'error');
    } finally {
      setCommitting(false);
    }
  }

  return (
    <div className="page import-page">
      <PageHeader
        eyebrow="IMPORT YOUR OWN BANK"
        title="导入题目"
        description="把你手上的题库交给它。先识别成可编辑的预览，核对之后才会放进题库。"
      />

      <div className="import-steps" aria-label="导入步骤">
        {[
          ['选择文件', Upload],
          ['核对题目', BookOpenCheck],
          ['完成导入', Check],
        ].map(([label, Icon], index) => (
          <div
            key={String(label)}
            className={`import-step${index === stepIndex ? ' is-active' : ''}${index < stepIndex ? ' is-done' : ''}`}
            aria-current={index === stepIndex ? 'step' : undefined}
          >
            <span className="import-step-marker">
              {index < stepIndex ? <Check size={15} aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />}
            </span>
            <span>{label as string}</span>
          </div>
        ))}
      </div>

      <div className={`import-layout${step === 'done' || parsing ? ' is-single' : ''}`}>
        <div className="import-main">
          {parsing ? (
            <section className="card import-progress-card" aria-live="polite">
              <span className="import-progress-icon">
                <LoaderCircle size={30} className="spin" aria-hidden="true" />
              </span>
              <div className="eyebrow">正在处理 · 请保持页面打开</div>
              <h2>正在读取你的题库…</h2>
              <p className="import-progress-message">{progress?.message ?? '正在准备…'}</p>
              <div className="import-progress-track" aria-hidden="true">
                <span style={{ width: `${Math.round((progress?.ratio ?? 0) * 100)}%` }} />
              </div>
              {progress?.stage === 'ocr' ? (
                <p className="import-progress-note">
                  图片和扫描件在本机离线识别，第一次使用会稍慢一点。识别失败的整题图片会被保留为待补全题目，不会丢掉。
                </p>
              ) : (
                <p className="import-progress-note">文件只在这台设备上处理，不会上传到服务器。</p>
              )}
            </section>
          ) : null}

          {!parsing && step === 'select' ? (
            <section className="card import-select-card">
              <div
                className={`dropzone${dragOver ? ' is-dragover' : ''}`}
                role="button"
                tabIndex={0}
                aria-label="选择要导入的题库文件"
                onClick={openFilePicker}
                onKeyDown={handleDropzoneKey}
                onDragEnter={(event) => {
                  event.preventDefault();
                  setDragOver(true);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={(event) => {
                  event.preventDefault();
                  setDragOver(false);
                }}
                onDrop={handleDrop}
              >
                <span className="dropzone-art" aria-hidden="true">
                  <span className="dropzone-sheet dropzone-sheet-back" />
                  <span className="dropzone-sheet dropzone-sheet-front">
                    <Upload size={27} aria-hidden="true" />
                  </span>
                </span>
                <h2>{dragOver ? '松手，把它交给刷刷计划' : '把题库文件拖到这里'}</h2>
                <p>或者点击选择文件 · 一次处理一份资料</p>
                <span className="btn btn-primary btn-lg dropzone-button">
                  <Upload size={18} aria-hidden="true" />
                  选择文件
                </span>
                <small>支持 Excel / CSV / Word / PPT / PDF / 图片 · 全部在本机处理</small>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept={SUPPORTED_IMPORT_ACCEPT}
                className="sr-only"
                data-testid="import-file-input"
                onChange={(event) => {
                  handleFileInput(event.target.files);
                  event.target.value = '';
                }}
              />

              <div className="import-select-extra">
                <label className="field">
                  <span className="field-label">统一章节（可选）</span>
                  <input
                    type="text"
                    value={chapterOverride}
                    placeholder="例如：极限与连续。留空则读取文件里写的章节"
                    onChange={(event) => setChapterOverride(event.target.value)}
                  />
                  <span className="field-hint">适合老师按章节单独发资料的情况；预览里还能逐题调整。</span>
                </label>
                <div className="import-template-box">
                  <div>
                    <strong>第一次导入？从模板开始最省心</strong>
                    <p>Excel 和 CSV 自动识别最稳，题型、选项和答案都能准确落位。</p>
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={downloadTemplate}>
                    <Download size={17} aria-hidden="true" />
                    下载 Excel 模板
                  </button>
                </div>
              </div>
            </section>
          ) : null}

          {!parsing && step === 'review' ? (
            <section className="card import-review-card">
              <div className="import-review-head">
                <div>
                  <div className="eyebrow">第 2 步 · 核对题目</div>
                  <h2>{rows.length} 道题等待入库</h2>
                  <p>
                    来自「{file?.name ?? '所选文件'}」。有需要就直接点编辑，识别结果都可以再改。
                  </p>
                </div>
                <button type="button" className="btn btn-secondary" disabled={committing} onClick={resetToSelect}>
                  <RefreshCw size={16} aria-hidden="true" />
                  换一份文件
                </button>
              </div>

              {rows.length > 0 ? (
                <div className="import-review-stats">
                  <span className="pill pill-green">{validCount} 道可以直接导入</span>
                  {invalidCount > 0 ? <span className="pill pill-red">{invalidCount} 道待补全</span> : null}
                  <span className="pill pill-plain">导入前不会改动现有题库</span>
                </div>
              ) : null}

              {rows.length === 0 ? (
                <EmptyState
                  icon={<CircleAlert size={32} aria-hidden="true" />}
                  title="这次没有识别到题目"
                  description="可能是扫描件或版式比较特殊。可以换一份文件，或者把题目保存成图片再导入试试。"
                  action={
                    <button type="button" className="btn btn-primary" onClick={resetToSelect}>
                      <RefreshCw size={16} aria-hidden="true" />
                      重新选择文件
                    </button>
                  }
                />
              ) : (
                <div className="import-row-list">
                  {rows.map((row, index) => {
                    const validation = validateImportRow(row);
                    const display = rowForDisplay(row);
                    return (
                      <article key={row.id} className={`import-row-card${validation.errors.length > 0 ? ' has-errors' : ''}`}>
                        <div className="import-row-head">
                          <span className="import-row-number">{String(index + 1).padStart(2, '0')}</span>
                          <span className={`pill pill-type pill-${row.type}`}>{QUESTION_TYPE_LABEL[row.type]}</span>
                          {row.typeWasGuessed ? (
                            <span className="pill pill-plain" title="题型是根据选项格式判断的，建议核对">
                              自动判断题型
                            </span>
                          ) : null}
                          {row.chapterName ? <span className="pill pill-plain">{row.chapterName}</span> : null}
                          {validation.errors.length > 0 ? <span className="pill pill-red">待补全</span> : null}
                          <span className="import-row-actions">
                            <button
                              type="button"
                              className="icon-button icon-button-soft"
                              aria-label={`编辑第 ${index + 1} 题`}
                              title="编辑这道题"
                              onClick={() => openRowEdit(row)}
                            >
                              <Pencil size={16} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="icon-button icon-button-soft icon-button-danger"
                              aria-label={`移除第 ${index + 1} 题`}
                              title="不导入这道题"
                              onClick={() => removeRow(row)}
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </span>
                        </div>
                        <h3 className="import-row-stem">{row.stem || '（只有图片的题目，待填写题干）'}</h3>
                        {row.images.length > 0 ? (
                          <div className="import-row-images">
                            {row.images.slice(0, 4).map((image, imageIndex) => (
                              <img key={`${row.id}-image-${imageIndex}`} src={image} alt={`第 ${index + 1} 题的图片 ${imageIndex + 1}`} />
                            ))}
                          </div>
                        ) : null}
                        {row.options.length > 0 && row.type !== 'blank' && row.type !== 'judge' ? (
                          <div className="import-row-options">
                            {row.options.map((option) => (
                              <span key={option.id}>
                                <b>{option.id}</b>
                                {option.text || '（空）'}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        <div className="import-row-answer">
                          <span>答案</span>
                          {display.answer.length > 0 ? formatAnswer(display, display.answer) : '还没有识别到答案'}
                        </div>
                        {validation.errors.length > 0 ? (
                          <ul className="row-errors">
                            {validation.errors.map((error) => (
                              <li key={error}>{error}</li>
                            ))}
                          </ul>
                        ) : null}
                        {validation.warnings.length > 0 ? (
                          <div className="row-warnings">
                            {validation.warnings.map((warning) => (
                              <span key={warning}>
                                <Info size={14} aria-hidden="true" />
                                {warning}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}

              <div className="import-commit-panel">
                <div className="import-commit-head">
                  <div>
                    <div className="eyebrow">最后一步</div>
                    <h3>放进哪个科目？</h3>
                  </div>
                  <span className="import-commit-note">重复题目按下面选的规则处理</span>
                </div>
                <div className="import-commit-grid">
                  <label className="field">
                    <span className="field-label">目标科目</span>
                    <select value={target} onChange={(event) => setTarget(event.target.value)} disabled={committing}>
                      <option value="new">＋ 新建科目</option>
                      {existingSubjects.map((subject) => (
                        <option key={subject.id} value={subject.id}>
                          {subject.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {target === 'new' ? (
                    <label className="field">
                      <span className="field-label">新科目名称</span>
                      <input
                        type="text"
                        value={newName}
                        maxLength={40}
                        placeholder="例如：高等数学"
                        disabled={committing}
                        onChange={(event) => setNewName(event.target.value)}
                      />
                    </label>
                  ) : null}
                  <label className="field">
                    <span className="field-label">遇到重复题目</span>
                    <select
                      value={duplicateStrategy}
                      disabled={committing}
                      onChange={(event) => setDuplicateStrategy(event.target.value as DuplicateStrategy)}
                    >
                      <option value="skip">跳过重复，保留原题</option>
                      <option value="overwrite">覆盖原题内容，保留作答记录</option>
                      <option value="keep">全部保留，不查重</option>
                    </select>
                  </label>
                </div>
                {target === 'new' ? (
                  <div className="color-swatches import-color-swatches" aria-label="新科目颜色">
                    {SUBJECT_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`color-swatch${newColor === color ? ' is-active' : ''}`}
                        style={{ background: color }}
                        aria-label={`选择颜色 ${color}`}
                        aria-pressed={newColor === color}
                        onClick={() => setNewColor(color)}
                      />
                    ))}
                  </div>
                ) : null}
                <div className="import-incomplete-switch">
                  <Switch
                    checked={includeIncomplete}
                    onChange={setIncludeIncomplete}
                    label="保留待补全的题目"
                    hint={
                      includeIncomplete
                        ? '缺少答案或选项的题先放进题库并标为「待补全」，不会进入练习，之后可以编辑补全。'
                        : '待补全的题会在导入时跳过，不写入题库。'
                    }
                  />
                </div>
              </div>

              <div className="import-actions">
                <button type="button" className="btn btn-ghost" disabled={committing} onClick={resetToSelect}>
                  <ArrowLeft size={17} aria-hidden="true" />
                  重新选择
                </button>
                <div className="import-actions-right">
                  {rows.length > 0 && invalidCount > 0 ? (
                    <span className="import-actions-note">
                      还有 {invalidCount} 道待补全，{includeIncomplete ? '会保留为草稿' : '将被跳过'}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-primary btn-lg"
                    disabled={rows.length === 0 || committing || (target === 'new' && !newName.trim())}
                    onClick={() => void commit()}
                  >
                    {committing ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : null}
                    {committing ? '正在放入题库…' : `确认导入 ${rows.length} 道题`}
                    {!committing ? <ArrowRight size={18} aria-hidden="true" /> : null}
                  </button>
                </div>
              </div>
            </section>
          ) : null}

          {!parsing && step === 'done' && result ? (
            <section className="card import-done-card">
              <span className="import-done-mark">
                <CircleCheckBig size={38} aria-hidden="true" />
              </span>
              <div className="eyebrow">导入完成</div>
              <h2>已经放进「{result.subjectName}」</h2>
              <p className="import-done-lead">
                {result.result.created + result.result.overwritten > 0
                  ? '现在可以去题库看一眼，或者直接开始一组练习。'
                  : '这次没有新增题目，可以检查一下文件或重复题目的处理方式。'}
              </p>
              <div className="import-done-stats">
                <div>
                  <strong>{result.result.created}</strong>
                  <span>新增题目</span>
                </div>
                <div>
                  <strong>{result.result.overwritten}</strong>
                  <span>覆盖更新</span>
                </div>
                <div>
                  <strong>{result.result.skipped}</strong>
                  <span>重复跳过</span>
                </div>
                <div className={result.result.incomplete > 0 ? 'is-warning' : ''}>
                  <strong>{result.result.incomplete}</strong>
                  <span>待补全草稿</span>
                </div>
                {result.result.invalidSkipped > 0 ? (
                  <div>
                    <strong>{result.result.invalidSkipped}</strong>
                    <span>未完成的跳过</span>
                  </div>
                ) : null}
              </div>
              {result.result.incomplete > 0 ? (
                <div className="import-done-callout">
                  <Info size={17} aria-hidden="true" />
                  有 {result.result.incomplete} 道题还缺内容。它们已经安全地留在题库里，在「我的题库」里筛选「待补全」就能找到并编辑。
                </div>
              ) : null}
              <div className="import-done-actions">
                <Link to={`/bank?subject=${result.subjectId}`} className="btn btn-primary btn-lg">
                  去题库看看
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
                <Link to={`/practice?subject=${result.subjectId}`} className="btn btn-secondary btn-lg">
                  <BookOpenCheck size={18} aria-hidden="true" />
                  开始练习
                </Link>
                <button type="button" className="btn btn-ghost btn-lg" onClick={resetToSelect}>
                  <Upload size={17} aria-hidden="true" />
                  再导入一份
                </button>
              </div>
            </section>
          ) : null}
        </div>

        {!parsing && step !== 'done' ? (
          <aside className="import-side">
            <section className="card import-side-card">
              <h3>支持哪些文件？</h3>
              <ul className="format-list">
                <li>
                  <span className="format-icon format-icon-green">
                    <FileSpreadsheet size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>Excel / CSV</strong>
                    <p>最推荐。按表头识别题型、题干、选项、答案、章节和解析。</p>
                  </div>
                </li>
                <li>
                  <span className="format-icon format-icon-blue">
                    <FileText size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>Word / PPT</strong>
                    <p>读取 .docx 和 .pptx 里的文字与图片，按题目格式自动分段。</p>
                  </div>
                </li>
                <li>
                  <span className="format-icon format-icon-honey">
                    <Layers size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>PDF</strong>
                    <p>文字型 PDF 直接读取；扫描页会尝试在本机离线识别文字。</p>
                  </div>
                </li>
                <li>
                  <span className="format-icon format-icon-rose">
                    <ImageIcon size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>题目图片</strong>
                    <p>PNG、JPG、WebP 等。识别不准时保留整张原图，不丢题。</p>
                  </div>
                </li>
              </ul>
            </section>

            <section className="card import-side-card import-side-tips">
              <h3>让识别更准一点</h3>
              <ul className="tip-list">
                <li>
                  <span>
                    <Check size={14} aria-hidden="true" />
                  </span>
                  题目用「1. / 2.」或「一、二、」分开，答案写成「答案：A」或「答案：A C D」。
                </li>
                <li>
                  <span>
                    <Check size={14} aria-hidden="true" />
                  </span>
                  单选答案写 A，多选写 ACD，判断写 正确 / 错误，填空多个答案用 A|B。
                </li>
                <li>
                  <span>
                    <Check size={14} aria-hidden="true" />
                  </span>
                  复杂公式和图表建议保留为图片；识别结果不确定的地方，下一步都能改。
                </li>
              </ul>
            </section>

            <div className="local-privacy-note">
              <ShieldCheck size={18} aria-hidden="true" />
              <p>
                <strong>你的资料不会离开这台设备。</strong>
                解析、OCR 和数据库都在浏览器本地运行，不需要登录。
              </p>
            </div>
          </aside>
        ) : null}
      </div>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="核对并修改这道题"
        description="改完后它会以修改后的内容进入题库。"
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>
              先不改
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={editValidation.errors.length > 0}
              onClick={saveRowEdit}
            >
              保存这道题
            </button>
          </>
        }
      >
        {editing ? (
          <div className="question-edit-body">
            <label className="field">
              <span className="field-label">章节（可选）</span>
              <input
                type="text"
                value={editChapter}
                list="import-chapter-options"
                placeholder="留空则归入未分章"
                onChange={(event) => setEditChapter(event.target.value)}
              />
              <datalist id="import-chapter-options">
                {Array.from(new Set([...chapters.map((chapter) => chapter.name), ...rows.map((row) => row.chapterName)])).map((name) =>
                  name ? <option key={name} value={name} /> : null,
                )}
              </datalist>
            </label>
            <QuestionForm value={editForm} onChange={setEditForm} />
            {editValidation.errors.length > 0 ? (
              <div className="form-errors" role="alert">
                <strong>还差一点就能保存：</strong>
                <ul>
                  {editValidation.errors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
