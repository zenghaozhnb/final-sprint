import { useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  HardDrive,
  Keyboard,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  ShieldCheck,
  Target,
  Trash2,
  Upload,
} from 'lucide-react';
import { useBankData, liveQuestions } from '../hooks/useBankData';
import { clearAllData, exportBackup, restoreBackup, setSetting } from '../db/repository';
import {
  ANSWER_KEYS_SETTING,
  OPTION_IDS,
  PRACTICE_DEFAULTS_SETTING,
  answerKeyLabel,
  answerKeysEqual,
  defaultAnswerKeys,
  defaultPracticeDefaults,
  practiceDefaultsEqual,
  readAnswerKeys,
  readPracticeDefaults,
  setAnswerKey,
} from '../lib/answerSettings';
import type { AnswerKeys, KeyBindingTarget, PracticeDefaults } from '../lib/answerSettings';
import { computeOverview } from '../lib/stats';
import { buildWrongBookWorkbook, wrongBookFileName } from '../lib/export/excel';
import { downloadBlob } from '../lib/download';
import { fileTimestamp, formatDateTime } from '../lib/format';
import type { BackupPayload } from '../types';
import { ConfirmDialog, PageHeader, PageLoading, Switch } from '../components/ui';
import { useToast } from '../components/Toast';

function backupSummary(value: BackupPayload) {
  const data = value.data;
  return {
    subjects: data.subjects?.length ?? 0,
    questions: data.questions?.length ?? 0,
    attempts: data.attempts?.length ?? 0,
    papers: data.papers?.length ?? 0,
    exportedAt: value.exportedAt,
  };
}

const KEY_BINDING_ROWS: { target: KeyBindingTarget; label: string; testId: string }[] = [
  ...OPTION_IDS.map((optionId, index) => ({
    target: { kind: 'option', index } as const,
    label: `选项 ${optionId}`,
    testId: `option-${optionId}`,
  })),
  { target: { kind: 'submitNext' }, label: '提交 / 下一题', testId: 'submit-next' },
  { target: { kind: 'uncertain' }, label: '标记不确定', testId: 'uncertain' },
];

function sameBindingTarget(left: KeyBindingTarget | null, right: KeyBindingTarget): boolean {
  if (!left || left.kind !== right.kind) return false;
  if (left.kind === 'option' && right.kind === 'option') return left.index === right.index;
  return true;
}

function bindingValue(keys: AnswerKeys, target: KeyBindingTarget): string {
  if (target.kind === 'option') return keys.optionKeys[target.index] ?? '';
  return target.kind === 'submitNext' ? keys.submitNext : keys.uncertain;
}

export function DataPage() {
  const data = useBankData();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pendingRestore, setPendingRestore] = useState<BackupPayload | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savingGoal, setSavingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [listening, setListening] = useState<KeyBindingTarget | null>(null);
  const [keyDraft, setKeyDraft] = useState<AnswerKeys | null>(null);
  const [defaultsDraft, setDefaultsDraft] = useState<PracticeDefaults | null>(null);

  const storedKeys = readAnswerKeys(data?.settings);
  const storedDefaults = readPracticeDefaults(data?.settings);
  const keyDraftValue = keyDraft ?? storedKeys;
  const defaultsDraftValue = defaultsDraft ?? storedDefaults;
  const keysDirty = keyDraft !== null && !answerKeysEqual(keyDraft, storedKeys);
  const defaultsDirty = defaultsDraft !== null && !practiceDefaultsEqual(defaultsDraft, storedDefaults);
  const settingsDirty = keysDirty || defaultsDirty;

  if (!data) return <PageLoading label="正在核对本机数据…" />;

  const { attempts, subjects, chapters } = data;
  const live = liveQuestions(data.questions);
  const overview = computeOverview(data.questions, data.attempts, data.reciteEvents);
  const wrongQuestions = live.filter((question) => question.wrongCount > 0);
  const sizes = {
    subjects: data.subjects.length,
    questions: live.length,
    attempts: data.attempts.length,
    papers: data.papers.length,
    sessions: data.sessions.length,
  };
  const lastBackupRow = data.settings.find((setting) => setting.key === 'lastBackupAt');
  const lastBackupAt = typeof lastBackupRow?.value === 'number' ? lastBackupRow.value : null;
  const dailyGoal = Math.min(200, Math.max(5, Number(data.settings.find((setting) => setting.key === 'dailyGoal')?.value) || 25));

  async function saveDailyGoal(raw: string) {
    if (savingGoal) return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      toast('请输入 5 到 200 之间的题数。', 'error');
      return;
    }
    const next = Math.min(200, Math.max(5, Math.round(parsed)));
    setSavingGoal(true);
    try {
      await setSetting('dailyGoal', next);
      setGoalDraft(null);
      toast(`每日目标已更新为 ${next} 题。`, 'success');
    } catch {
      toast('目标没有保存成功，请稍后再试。', 'error');
    } finally {
      setSavingGoal(false);
    }
  }

  function handleBindingKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    target: KeyBindingTarget,
  ): void {
    if (!sameBindingTarget(listening, target)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setListening(null);
      return;
    }
    if (event.key === 'Tab') {
      setListening(null);
      return;
    }
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey || event.altKey) {
      toast('请直接按一个键，不要同时按 Ctrl、Alt 或 ⌘。', 'info');
      return;
    }
    const result = setAnswerKey(keyDraftValue, target, event.key);
    if (!result.ok) {
      toast(result.error, 'info');
      return;
    }
    setKeyDraft(result.keys);
    setListening(null);
  }

  async function saveAnswerSettings(): Promise<void> {
    if (savingSettings || !settingsDirty) return;
    setSavingSettings(true);
    try {
      const tasks: Promise<unknown>[] = [];
      if (keysDirty) tasks.push(setSetting(ANSWER_KEYS_SETTING, keyDraftValue));
      if (defaultsDirty) tasks.push(setSetting(PRACTICE_DEFAULTS_SETTING, defaultsDraftValue));
      await Promise.all(tasks);
      setKeyDraft(keyDraftValue);
      setDefaultsDraft(defaultsDraftValue);
      setListening(null);
      toast('答题设置已保存，下一组练习会按新设置开始。', 'success');
    } catch {
      toast('答题设置没有保存成功，请检查浏览器存储空间后再试。', 'error');
    } finally {
      setSavingSettings(false);
    }
  }

  async function restoreAnswerDefaults(): Promise<void> {
    if (savingSettings) return;
    setSavingSettings(true);
    try {
      const keys = defaultAnswerKeys();
      const defaults = defaultPracticeDefaults();
      await Promise.all([
        setSetting(ANSWER_KEYS_SETTING, keys),
        setSetting(PRACTICE_DEFAULTS_SETTING, defaults),
      ]);
      setKeyDraft(keys);
      setDefaultsDraft(defaults);
      setListening(null);
      toast('答题设置已恢复默认：A–H 选项、Enter 提交、M 标记不确定。', 'success');
    } catch {
      toast('默认设置没有恢复成功，请稍后再试。', 'error');
    } finally {
      setSavingSettings(false);
    }
  }

  async function downloadJsonBackup() {
    setBusy(true);
    try {
      const payload = await exportBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      downloadBlob(blob, `final-sprint-backup-${fileTimestamp()}.json`);
      await setSetting('lastBackupAt', Date.now());
      toast('备份文件已生成。把它放到安全的地方，比如网盘或自己的另一台设备。', 'success');
    } catch {
      toast('备份没有成功，请稍后再试。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function exportWrongBook() {
    if (wrongQuestions.length === 0) {
      toast('错题本还是空的，暂时没有可导出的题。', 'info');
      return;
    }
    try {
      const workbook = buildWrongBookWorkbook({
        questions: wrongQuestions,
        attempts,
        subjects,
        chapters,
      });
      XLSX.writeFile(workbook, wrongBookFileName());
      toast(`已导出全部 ${wrongQuestions.length} 道错题。`, 'success');
    } catch {
      toast('导出没有成功，请稍后再试。', 'error');
    }
  }

  function openPrintBook() {
    if (wrongQuestions.length === 0) {
      toast('错题本还是空的，暂时没有可打印的题。', 'info');
      return;
    }
    window.open('#/print/wrong?scope=wrong&status=all&subject=all&chapter=all', '_blank', 'noopener');
  }

  async function handleBackupFile(file: File | undefined) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        (parsed as { app?: unknown }).app !== 'final-sprint' ||
        typeof (parsed as { data?: unknown }).data !== 'object' ||
        (parsed as { data?: unknown }).data === null
      ) {
        throw new Error('不是刷刷计划的备份文件');
      }
      setPendingRestore(parsed as BackupPayload);
    } catch {
      toast('这个文件读不出来，可能不是有效的刷刷计划备份（.json）。', 'error');
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function confirmRestore() {
    if (!pendingRestore || busy) return;
    setBusy(true);
    try {
      await restoreBackup(pendingRestore);
      setPendingRestore(null);
      setKeyDraft(null);
      setDefaultsDraft(null);
      setListening(null);
      toast('备份已恢复到这台设备。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '恢复没有成功，备份文件可能已损坏。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function confirmClear() {
    if (busy) return;
    setBusy(true);
    try {
      await clearAllData();
      setClearOpen(false);
      setKeyDraft(null);
      setDefaultsDraft(null);
      setListening(null);
      toast('所有本机数据已清空，一切重新开始。', 'success');
    } catch {
      toast('清空没有成功，请稍后再试。', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page data-page">
      <PageHeader
        eyebrow="YOUR DATA"
        title={
          <>
            你的题库，你的
            <br />
            答题记录。
          </>
        }
        description="所有题目、练习记录和错题都在这个浏览器里，不会上传到服务器。换设备或清理浏览器前，记得先导出一份完整备份。"
      />

      <section className="data-hero card">
        <div className="data-hero-icon">
          <ShieldCheck size={32} aria-hidden="true" />
        </div>
        <div className="data-hero-copy">
          <div className="eyebrow">LOCAL-FIRST · PRIVATE BY DEFAULT</div>
          <h2>数据只存在你的设备上</h2>
          <p>
            这是一个本地优先的离线应用：没有账号、没有云端、没有埋点。网络只在第一次打开时帮忙把应用和离线识字资源带下来，之后即使断网也能练。
          </p>
          <div className="data-privacy-pills">
            <span className="pill pill-plain"><CheckCircle2 size={13} aria-hidden="true" />无需注册</span>
            <span className="pill pill-plain"><CheckCircle2 size={13} aria-hidden="true" />离线可用</span>
            <span className="pill pill-plain"><CheckCircle2 size={13} aria-hidden="true" />数据不上传</span>
          </div>
        </div>
        <div className="data-hero-side">
          <span>上次备份</span>
          <strong>{lastBackupAt ? formatDateTime(lastBackupAt) : '还没有备份过'}</strong>
          <small>{lastBackupAt ? '备份文件由你保存，这里只记时间。' : '建议做完第一组练习后就导出一次。'}</small>
        </div>
      </section>

      <div className="data-grid">
        <section className="card data-card data-card-wide">
          <div className="data-card-head">
            <div className="data-card-icon"><Database size={20} aria-hidden="true" /></div>
            <div>
              <h2>本机学习数据</h2>
              <p>当前设备上的题库与练习足迹，一目了然。</p>
            </div>
          </div>
          <div className="data-stat-grid">
            <div>
              <span>科目</span>
              <strong>{sizes.subjects}</strong>
            </div>
            <div>
              <span>题目</span>
              <strong>{sizes.questions}</strong>
            </div>
            <div>
              <span>已练题目</span>
              <strong>{overview.reviewedQuestions}</strong>
            </div>
            <div>
              <span>作答记录</span>
              <strong>{sizes.attempts}</strong>
            </div>
            <div>
              <span>重组卷</span>
              <strong>{sizes.papers}</strong>
            </div>
            <div>
              <span>累计错误</span>
              <strong>{overview.totalWrong}</strong>
            </div>
          </div>
          <div className="data-stat-foot">
            <span>共保存 {sizes.sessions} 组练习（含再进行中的草稿）</span>
            <span>存储位置：这台设备的浏览器 IndexedDB</span>
          </div>
        </section>

        <section className="card data-card data-card-wide data-goal-card">
          <div className="data-card-head">
            <div className="data-card-icon data-card-icon-honey"><Target size={20} aria-hidden="true" /></div>
            <div>
              <h2>每日复习目标</h2>
              <p>给今天定个小目标，首页的进度环会跟着你走。范围 5–200 题，只保存在这台设备上。</p>
            </div>
          </div>
          <div className="goal-editor">
            <div className="goal-stepper">
              <button
                type="button"
                className="icon-button"
                aria-label="减少 5 题"
                disabled={savingGoal}
                onClick={() => setGoalDraft(String(Math.max(5, dailyGoal - 5)))}
              >
                <Minus size={17} aria-hidden="true" />
              </button>
              <label className="goal-stepper-value">
                <input
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={200}
                  step={1}
                  value={goalDraft ?? String(dailyGoal)}
                  onChange={(event) => setGoalDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void saveDailyGoal(goalDraft ?? String(dailyGoal));
                  }}
                  aria-label="每日目标题数"
                />
                <span>题 / 天</span>
              </label>
              <button
                type="button"
                className="icon-button"
                aria-label="增加 5 题"
                disabled={savingGoal}
                onClick={() => setGoalDraft(String(Math.min(200, dailyGoal + 5)))}
              >
                <Plus size={17} aria-hidden="true" />
              </button>
            </div>
            <div className="goal-presets" aria-label="常用目标">
              {[15, 25, 40, 60].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`goal-preset${dailyGoal === value ? ' is-active' : ''}`}
                  disabled={savingGoal}
                  onClick={() => void saveDailyGoal(String(value))}
                >
                  {value} 题
                </button>
              ))}
            </div>
            <div className="goal-editor-save">
              <button
                type="button"
                className="btn btn-primary"
                disabled={savingGoal || (goalDraft !== null && goalDraft.trim() === String(dailyGoal))}
                onClick={() => void saveDailyGoal(goalDraft ?? String(dailyGoal))}
              >
                {savingGoal ? '正在保存…' : '保存目标'}
              </button>
            </div>
          </div>
        </section>

        <section className="card data-card data-card-wide answer-settings-card" aria-labelledby="answer-settings-title">
          <div className="data-card-head answer-settings-head">
            <div className="data-card-icon data-card-icon-green"><Keyboard size={20} aria-hidden="true" /></div>
            <div>
              <div className="eyebrow">YOUR SHORTCUTS</div>
              <h2 id="answer-settings-title">答题设置</h2>
              <p>把键盘调成顺手的样子。改好后点保存，下一组练习就会按新键位来。</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm answer-settings-reset"
              disabled={savingSettings}
              data-testid="restore-answer-defaults"
              onClick={() => void restoreAnswerDefaults()}
            >
              <RotateCcw size={15} aria-hidden="true" />
              全部恢复默认
            </button>
          </div>

          <div className="answer-settings-grid">
            <div className="answer-settings-block">
              <div className="answer-settings-block-head">
                <h3>作答按键</h3>
                <p>点一下想改的键，再按新的键。支持单个字母、数字、Enter 或空格；同一个键只能用于一个动作。</p>
              </div>
              <div className="keybinding-grid" aria-label="自定义答题按键">
                {KEY_BINDING_ROWS.map((row) => {
                  const active = sameBindingTarget(listening, row.target);
                  const value = bindingValue(keyDraftValue, row.target);
                  return (
                    <button
                      key={row.testId}
                      type="button"
                      className={`keybinding${active ? ' is-listening' : ''}`}
                      aria-pressed={active}
                      aria-label={`${row.label}：${active ? '等待新按键' : `当前 ${answerKeyLabel(value)}`}`}
                      data-testid={`keybinding-${row.testId}`}
                      onClick={() => setListening(active ? null : row.target)}
                      onBlur={() => {
                        if (active) setListening(null);
                      }}
                      onKeyDown={(event) => handleBindingKeyDown(event, row.target)}
                    >
                      <span className="keybinding-label">{row.label}</span>
                      <kbd className="keybinding-value">{active ? '请按键…' : answerKeyLabel(value)}</kbd>
                    </button>
                  );
                })}
              </div>
              <p className="answer-settings-note">
                选项按键不会改动题目原本的 A、B、C… 选项编号。填空题输入时 Enter 始终用于提交；其他按键在非输入状态生效。
              </p>
            </div>

            <div className="answer-settings-block">
              <div className="answer-settings-block-head">
                <h3>每次开始的默认选择</h3>
                <p>只是替你预先选好，开始一组前仍然可以临时更换。</p>
              </div>

              <fieldset className="answer-default-field">
                <legend>默认练习方式</legend>
                <div className="answer-default-toggle" role="radiogroup" aria-label="默认练习方式">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={defaultsDraftValue.mode === 'practice'}
                    className={`answer-default-option${defaultsDraftValue.mode === 'practice' ? ' is-active' : ''}`}
                    onClick={() => setDefaultsDraft({ ...defaultsDraftValue, mode: 'practice' })}
                  >
                    顺序练习
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={defaultsDraftValue.mode === 'recite'}
                    className={`answer-default-option${defaultsDraftValue.mode === 'recite' ? ' is-active' : ''}`}
                    onClick={() => setDefaultsDraft({ ...defaultsDraftValue, mode: 'recite' })}
                  >
                    背题模式
                  </button>
                </div>
              </fieldset>

              <fieldset className="answer-default-field">
                <legend>默认反馈节奏（顺序练习）</legend>
                <div className="answer-default-toggle" role="radiogroup" aria-label="默认反馈节奏">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={defaultsDraftValue.feedback === 'immediate'}
                    className={`answer-default-option${defaultsDraftValue.feedback === 'immediate' ? ' is-active' : ''}`}
                    onClick={() => setDefaultsDraft({ ...defaultsDraftValue, feedback: 'immediate' })}
                  >
                    即时反馈
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={defaultsDraftValue.feedback === 'deferred'}
                    className={`answer-default-option${defaultsDraftValue.feedback === 'deferred' ? ' is-active' : ''}`}
                    onClick={() => setDefaultsDraft({ ...defaultsDraftValue, feedback: 'deferred' })}
                  >
                    交卷后统一看
                  </button>
                </div>
                {defaultsDraftValue.mode === 'recite' ? (
                  <p className="answer-default-note">背题模式总是当场给答案；这里选择的节奏会在你使用顺序练习时生效。</p>
                ) : null}
              </fieldset>

              <div className="answer-default-switch">
                <Switch
                  checked={defaultsDraftValue.autoNext}
                  onChange={(checked) => setDefaultsDraft({ ...defaultsDraftValue, autoNext: checked })}
                  label="答对后自动下一题"
                  hint="只在顺序练习的即时反馈中生效。完全答对后约 1 秒自动继续；答错、部分正确或交卷后统一看时不会跳题。"
                />
              </div>
            </div>
          </div>

          <div className="answer-settings-foot">
            <span className={`answer-settings-state${settingsDirty && !listening ? ' is-dirty' : ''}`} role="status" aria-live="polite">
              {savingSettings
                ? '正在保存设置…'
                : listening
                  ? '请按下新的按键，按 Esc 取消'
                  : settingsDirty
                    ? '有尚未保存的修改'
                    : '设置已保存，下一组练习生效'}
            </span>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!settingsDirty || savingSettings}
              data-testid="save-answer-settings"
              onClick={() => void saveAnswerSettings()}
            >
              {savingSettings ? '正在保存…' : '保存设置'}
            </button>
          </div>
        </section>

        <section className="card data-card">
          <div className="data-card-head">
            <div className="data-card-icon data-card-icon-honey"><HardDrive size={20} aria-hidden="true" /></div>
            <div>
              <h2>完整备份</h2>
              <p>把一个 JSON 带走，换设备、重装浏览器都不丢。</p>
            </div>
          </div>
          <ul className="data-check-list">
            <li><CheckCircle2 size={16} aria-hidden="true" />包含题库、图片、错题次数、答题记录与重组卷</li>
            <li><CheckCircle2 size={16} aria-hidden="true" />也包含练习到一半的进行中记录</li>
            <li><CheckCircle2 size={16} aria-hidden="true" />只在本机生成文件，不会自动上传</li>
          </ul>
          <div className="data-card-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void downloadJsonBackup()}>
              <Download size={17} aria-hidden="true" />
              {busy ? '正在准备…' : '导出完整备份 (.json)'}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => fileInput.current?.click()}>
              <Upload size={17} aria-hidden="true" />
              从备份恢复
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="visually-hidden"
              aria-label="选择刷刷计划备份文件"
              onChange={(event) => void handleBackupFile(event.target.files?.[0])}
            />
          </div>
          <p className="data-card-note">恢复会用备份中的内容替换这台设备上现有的全部数据，所以恢复前会再请你确认一次。</p>
        </section>

        <section className="card data-card">
          <div className="data-card-head">
            <div className="data-card-icon data-card-icon-green"><FileSpreadsheet size={20} aria-hidden="true" /></div>
            <div>
              <h2>错题本导出</h2>
              <p>想要打印出来划重点，或者用表格再看一遍？</p>
            </div>
          </div>
          <div className="data-export-preview">
            <div>
              <span>全部错题</span>
              <strong>{wrongQuestions.length} 道</strong>
            </div>
            <div>
              <span>待订正</span>
              <strong>{overview.pendingWrong} 道</strong>
            </div>
            <div>
              <span>已订正</span>
              <strong>{overview.correctedWrong} 道</strong>
            </div>
          </div>
          <div className="data-card-actions">
            <button type="button" className="btn btn-secondary" disabled={wrongQuestions.length === 0} onClick={exportWrongBook}>
              <Download size={17} aria-hidden="true" />
              导出全部错题 Excel
            </button>
            <button type="button" className="btn btn-secondary" disabled={wrongQuestions.length === 0} onClick={openPrintBook}>
              <Printer size={17} aria-hidden="true" />
              打印 / PDF 错题本
            </button>
          </div>
          <p className="data-card-note">
            想只导出某个科目或只导出待订正？到
            <Link to="/wrong" className="text-link">错题本</Link>
            里筛选后再导出，导出内容会跟当前列表一致。
          </p>
        </section>
      </div>

      <section className="card data-danger">
        <div>
          <h2>重新开始</h2>
          <p>清空这台设备上的全部科目、题目、练习记录和试卷。这个操作不可撤销，也无法从我们这里找回。</p>
        </div>
        <button type="button" className="btn btn-ghost-danger" onClick={() => setClearOpen(true)}>
          <Trash2 size={17} aria-hidden="true" />
          清空全部数据
        </button>
      </section>

      <ConfirmDialog
        open={Boolean(pendingRestore)}
        title="用这份备份替换当前数据吗？"
        description={
          pendingRestore ? (
            <div className="restore-preview">
              <p>备份来自 {pendingRestore.exportedAt ? formatDateTime(pendingRestore.exportedAt) : '未知时间'}，包含：</p>
              <div className="restore-preview-grid">
                <span><strong>{backupSummary(pendingRestore).subjects}</strong> 个科目</span>
                <span><strong>{backupSummary(pendingRestore).questions}</strong> 道题</span>
                <span><strong>{backupSummary(pendingRestore).attempts}</strong> 条作答记录</span>
                <span><strong>{backupSummary(pendingRestore).papers}</strong> 份重组卷</span>
              </div>
              <p className="restore-warning">现在这台设备上的数据会被全部替换。如果还没有备份当前数据，请先取消并导出一份。</p>
            </div>
          ) : (
            ''
          )
        }
        confirmLabel="替换并恢复"
        busy={busy}
        onConfirm={() => void confirmRestore()}
        onCancel={() => setPendingRestore(null)}
      />

      <ConfirmDialog
        open={clearOpen}
        title="确定清空全部数据吗？"
        description="这不是重置设置，而是删除所有科目、题目、错题次数、练习记录和重组卷。清空后无法撤销；如果还没有备份，建议先点「取消」去导出一份完整备份。"
        confirmLabel="我确认，清空全部数据"
        busy={busy}
        onConfirm={() => void confirmClear()}
        onCancel={() => setClearOpen(false)}
      />
    </div>
  );
}
