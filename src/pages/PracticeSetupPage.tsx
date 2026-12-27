import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpenCheck,
  Brain,
  Check,
  Clock3,
  Eye,
  EyeOff,
  Info,
  Keyboard,
  ListChecks,
  Play,
  RotateCcw,
} from 'lucide-react';
import { useBankData } from '../hooks/useBankData';
import {
  deleteSession,
  startPracticeSession,
  startReciteSession,
} from '../db/repository';
import { isQuestionGradable } from '../lib/grading';
import { answerKeyLabel, readAnswerKeys, readPracticeDefaults } from '../lib/answerSettings';
import type { FeedbackMode } from '../types';
import { ConfirmDialog, EmptyState, PageHeader, PageLoading, Switch } from '../components/ui';
import { useToast } from '../components/Toast';

type PracticeMode = 'practice' | 'recite';

function isLive(question: { deletedAt?: number | null }): boolean {
  return question.deletedAt === undefined || question.deletedAt === null;
}

export function PracticeSetupPage() {
  const data = useBankData();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const subjectParam = searchParams.get('subject') ?? '';
  const modeParam = searchParams.get('mode');

  const [subjectId, setSubjectId] = useState(subjectParam);
  const [mode, setMode] = useState<PracticeMode>(modeParam === 'recite' ? 'recite' : 'practice');
  const [feedback, setFeedback] = useState<FeedbackMode>('immediate');
  const [includeMastered, setIncludeMastered] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [selectedChapters, setSelectedChapters] = useState<Set<string>>(new Set());
  const [starting, setStarting] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const defaultsHydrated = useRef(false);

  useEffect(() => {
    if (!data || defaultsHydrated.current) return;
    defaultsHydrated.current = true;
    const defaults = readPracticeDefaults(data.settings);
    if (modeParam !== 'practice' && modeParam !== 'recite') setMode(defaults.mode);
    setFeedback(defaults.feedback);
  }, [data, modeParam]);

  const subjects = data?.subjects ?? [];
  const chapters = useMemo(
    () => (data?.chapters ?? []).filter((chapter) => chapter.subjectId === subjectId).sort((a, b) => a.order - b.order),
    [data?.chapters, subjectId],
  );
  const chapterKey = chapters.map((chapter) => chapter.id).join('|');
  const subject = subjects.find((item) => item.id === subjectId);

  useEffect(() => {
    if (subjects.length === 0) return;
    if (!subjectId || !subjects.some((item) => item.id === subjectId)) {
      setSubjectId(subjects[0].id);
    }
  }, [subjectId, subjects]);

  useEffect(() => {
    const all = (data?.chapters ?? [])
      .filter((chapter) => chapter.subjectId === subjectId)
      .map((chapter) => chapter.id);
    setSelectedChapters(new Set(all));
    // Reset chapter selection only when the subject's chapter list itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectId, chapterKey]);

  if (!data) return <PageLoading />;

  const header = (
    <PageHeader
      eyebrow="BUILD A FOCUSED SET"
      title="开始一组练习"
      description="选好范围和方式，剩下的交给节奏。每道题都会自动记录，不用手动保存。"
    />
  );

  if (subjects.length === 0) {
    return (
      <div className="page setup-page">
        {header}
        <section className="card">
          <EmptyState
            icon={<BookOpenCheck size={32} aria-hidden="true" />}
            title="题库还是空的"
            description="先导入一份自己的题库，或者载入示例题试试看。之后就可以选择科目和章节开始练习了。"
            action={
              <div className="inline-actions">
                <Link to="/import" className="btn btn-primary">
                  导入自己的题库
                </Link>
                <Link to="/" className="btn btn-secondary">
                  回首页载入示例
                </Link>
              </div>
            }
          />
        </section>
      </div>
    );
  }

  const subjectQuestions = data.questions.filter((question) => question.subjectId === subjectId && isLive(question));
  const gradable = subjectQuestions.filter(isQuestionGradable);
  const selectedCount = chapters.length === 0 || selectedChapters.size === 0 || selectedChapters.size === chapters.length
    ? null
    : selectedChapters.size;
  const inSelectedChapters = (question: (typeof gradable)[number]) =>
    selectedCount === null ? true : question.chapterId !== null && selectedChapters.has(question.chapterId);
  const eligible = gradable.filter(
    (question) => inSelectedChapters(question) && (includeMastered || !question.mastered),
  );
  const masteredInScope = gradable.filter((question) => inSelectedChapters(question) && question.mastered).length;
  const count = eligible.length;
  const totalInChapters = gradable.filter(inSelectedChapters).length;
  const activeSessions = data.sessions.filter((session) => session.status === 'active');
  const answerKeys = readAnswerKeys(data.settings);
  const practiceDefaults = readPracticeDefaults(data.settings);

  function toggleChapter(id: string) {
    setSelectedChapters((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllChapters() {
    setSelectedChapters(new Set(chapters.map((chapter) => chapter.id)));
  }

  async function startNew() {
    if (starting || count === 0) return;
    setStarting(true);
    try {
      for (const session of activeSessions) {
        await deleteSession(session.id);
      }
      const chapterIds = selectedCount === null ? undefined : Array.from(selectedChapters);
      const session =
        mode === 'recite'
          ? await startReciteSession({ subjectId, chapterIds, includeMastered, shuffle })
          : await startPracticeSession({ subjectId, chapterIds, includeMastered, feedback, shuffle });
      navigate(`/practice/session/${session.id}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能开始这组练习，请稍后再试。', 'error');
    } finally {
      setStarting(false);
      setConfirmReplace(false);
    }
  }

  function requestStart() {
    if (activeSessions.length > 0) {
      setConfirmReplace(true);
      return;
    }
    void startNew();
  }

  return (
    <div className="page setup-page">
      {header}
      <div className="setup-layout">
        <div className="setup-main">
          {activeSessions.length > 0 ? (
            <div className="setup-resume card">
              <span className="setup-resume-icon">
                <Clock3 size={19} aria-hidden="true" />
              </span>
              <div>
                <strong>你有一组还没做完的练习</strong>
                <p>「{activeSessions[0].title}」的进度还在。可以继续上次，也可以开始新的一组。</p>
              </div>
              <Link to={`/practice/session/${activeSessions[0].id}`} className="btn btn-secondary btn-sm">
                继续上次
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          ) : null}

          <section className="card setup-section">
            <div className="setup-section-head">
              <span className="setup-section-number">01</span>
              <div>
                <h2>选择科目</h2>
                <p>这次想复习哪一科？</p>
              </div>
            </div>
            <div className="subject-choice-grid" role="radiogroup" aria-label="选择科目">
              {subjects.map((item) => {
                const active = item.id === subjectId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`subject-choice${active ? ' is-active' : ''}`}
                    onClick={() => setSubjectId(item.id)}
                  >
                    <span className="subject-choice-mark" style={{ background: item.color }}>
                      {item.name.slice(0, 1)}
                    </span>
                    <span className="subject-choice-copy">
                      <strong>{item.name}</strong>
                      <small>
                        {data.questions.filter((q) => q.subjectId === item.id && isLive(q) && isQuestionGradable(q)).length} 道可练习
                      </small>
                    </span>
                    <span className="subject-choice-check">{active ? <Check size={15} aria-hidden="true" /> : null}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card setup-section">
            <div className="setup-section-head">
              <span className="setup-section-number">02</span>
              <div>
                <h2>选择方式</h2>
                <p>想自己安排反馈节奏，还是每答一题当场看结果？</p>
              </div>
            </div>
            <div className="mode-choice-grid" role="radiogroup" aria-label="练习方式">
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'practice'}
                className={`mode-choice${mode === 'practice' ? ' is-active' : ''}`}
                onClick={() => setMode('practice')}
              >
                <span className="mode-choice-icon">
                  <ListChecks size={24} aria-hidden="true" />
                </span>
                <span className="mode-choice-copy">
                  <strong>顺序练习</strong>
                  <small>动笔作答，系统自动判分。单选、判断、填空和选择题都能练。</small>
                </span>
                <span className="mode-choice-radio" aria-hidden="true">
                  <span />
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'recite'}
                className={`mode-choice${mode === 'recite' ? ' is-active' : ''}`}
                onClick={() => setMode('recite')}
              >
                <span className="mode-choice-icon">
                  <Brain size={24} aria-hidden="true" />
                </span>
                <span className="mode-choice-copy">
                  <strong>背题模式</strong>
                  <small>也按真实作答判对错：答对记「会」，答错或部分正确记「不会」，当场给答案。</small>
                </span>
                <span className="mode-choice-radio" aria-hidden="true">
                  <span />
                </span>
              </button>
            </div>
          </section>

          {mode === 'practice' ? (
            <section className="card setup-section">
              <div className="setup-section-head">
                <span className="setup-section-number">03</span>
                <div>
                  <h2>选择反馈节奏</h2>
                  <p>这一组题什么时候对答案？</p>
                </div>
              </div>
              <div className="feedback-choice-grid" role="radiogroup" aria-label="反馈节奏">
                <button
                  type="button"
                  role="radio"
                  aria-checked={feedback === 'immediate'}
                  className={`feedback-choice${feedback === 'immediate' ? ' is-active' : ''}`}
                  onClick={() => setFeedback('immediate')}
                >
                  <Eye size={21} aria-hidden="true" />
                  <span>
                    <strong>即时反馈</strong>
                    <small>每题提交后立刻看到正误和答案。</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={feedback === 'deferred'}
                  className={`feedback-choice${feedback === 'deferred' ? ' is-active' : ''}`}
                  onClick={() => setFeedback('deferred')}
                >
                  <EyeOff size={21} aria-hidden="true" />
                  <span>
                    <strong>交卷后统一看</strong>
                    <small>整组做完再判分，中间可以自由前后翻看和修改。</small>
                  </span>
                </button>
              </div>
            </section>
          ) : (
            <section className="setup-section setup-recite-note">
              <div className="inline-note">
                <Info size={17} aria-hidden="true" />
                背题模式不计入累计正确率，也不会改变错题的订正状态。按真实作答判对错：答对记「会」；答错或部分正确记「不会」，记一次错误并加入错题本。答题时旁边的「百分百会」只影响之后新开始的练习和背题。
              </div>
            </section>
          )}

          <section className="card setup-section">
            <div className="setup-section-head">
              <span className="setup-section-number">{mode === 'practice' ? '04' : '03'}</span>
              <div>
                <h2>范围与顺序</h2>
                <p>默认只练还没完全掌握的题，按章节顺序来。</p>
              </div>
            </div>

            {chapters.length > 0 ? (
              <div className="chapter-filter">
                <div className="chapter-filter-head">
                  <span className="field-label">章节范围</span>
                  <div className="chapter-filter-actions">
                    <button type="button" className="text-button" onClick={selectAllChapters}>
                      <RotateCcw size={13} aria-hidden="true" />
                      全选
                    </button>
                    <button type="button" className="text-button" onClick={() => setSelectedChapters(new Set())}>
                      清空
                    </button>
                  </div>
                </div>
                <div className="chapter-chip-grid">
                  {chapters.map((chapter) => {
                    const active = selectedCount === null ? selectedChapters.size === chapters.length : selectedChapters.has(chapter.id);
                    const chapterCount = gradable.filter(
                      (q) => q.chapterId === chapter.id && (includeMastered || !q.mastered),
                    ).length;
                    return (
                      <button
                        key={chapter.id}
                        type="button"
                        className={`chapter-chip${active ? ' is-active' : ''}`}
                        aria-pressed={active}
                        title={selectedChapters.size === 0 ? '未选择章节时默认全部章节' : undefined}
                        onClick={() => toggleChapter(chapter.id)}
                      >
                        <span className="chapter-chip-check">{active ? <Check size={13} aria-hidden="true" /> : null}</span>
                        <span>{chapter.name}</span>
                        <small>{chapterCount}</small>
                      </button>
                    );
                  })}
                </div>
                {selectedChapters.size === 0 && chapters.length > 0 ? (
                  <p className="chapter-filter-empty-note">没有选中任何章节，会默认练习全部章节。</p>
                ) : null}
              </div>
            ) : (
              <p className="chapter-filter-empty-note">这个科目的题目没有分章节，这次会练习全部可作答的题。</p>
            )}

            <div className="setup-switches">
              <Switch
                checked={includeMastered}
                onChange={setIncludeMastered}
                label="包含已完全掌握"
                hint={
                  masteredInScope > 0
                    ? `当前范围内有 ${masteredInScope} 道已完全掌握。默认跳过，打开后会重新加入这一组。`
                    : '目前范围内没有已完全掌握的题。打开后，以后被标为完全掌握的题也会加入。'
                }
              />
              <Switch
                checked={shuffle}
                onChange={setShuffle}
                label="打乱题目顺序"
                hint="打乱这一组题目的先后顺序，章节归属不会改变。"
              />
            </div>
          </section>
        </div>

        <aside className="setup-summary card">
          <div className="setup-summary-kicker">
            <span className="setup-summary-icon">{mode === 'recite' ? <Brain size={22} aria-hidden="true" /> : <BookOpenCheck size={22} aria-hidden="true" />}</span>
            <span>这一组的配置</span>
          </div>
          <h2>{mode === 'recite' ? '背题模式' : '顺序练习'}</h2>
          <div className="setup-summary-subject">
            <span className="subject-dot" style={{ background: subject?.color ?? '#147d67' }} />
            {subject?.name ?? '未选择科目'}
          </div>
          <div className="setup-count">
            <strong>{count}</strong>
            <span>道题会进入这一组</span>
          </div>
          <dl className="setup-summary-list">
            <div>
              <dt>章节范围</dt>
              <dd>{selectedCount === null ? '全部章节' : `已选 ${selectedCount} 个章节`}</dd>
            </div>
            <div>
              <dt>反馈方式</dt>
              <dd>{mode === 'recite' ? '每答一题立即判对错并给答案' : feedback === 'immediate' ? '每题提交后即时反馈' : '全部作答后统一交卷'}</dd>
            </div>
            <div>
              <dt>题目顺序</dt>
              <dd>{shuffle ? '随机打乱' : '按章节与题序'}</dd>
            </div>
            <div>
              <dt>已完全掌握</dt>
              <dd>{includeMastered ? '包含在组内' : masteredInScope > 0 ? `跳过 ${masteredInScope} 道` : '暂无跳过'}</dd>
            </div>
          </dl>

          {count === 0 ? (
            <div className="setup-zero-note" role="status">
              <Info size={16} aria-hidden="true" />
              <span>
                {totalInChapters === 0
                  ? '这个范围内还没有可作答的题。可以换个章节，或先去题库补全题目。'
                  : '这个范围内的题都已完全掌握。打开「包含已完全掌握」就能再练它们。'}
              </span>
            </div>
          ) : null}

          <button
            type="button"
            className="btn btn-primary btn-lg setup-start-btn"
            disabled={count === 0 || starting}
            data-testid="start-session"
            onClick={requestStart}
          >
            {starting ? null : <Play size={18} fill="currentColor" aria-hidden="true" />}
            {starting ? '正在准备这一组…' : count === 0 ? '暂时没有可开始的题' : `开始${mode === 'recite' ? '背题' : '练习'} · ${count} 题`}
          </button>

          <div className="setup-shortcuts">
            <Keyboard size={15} aria-hidden="true" />
            <span>{`作答时可用键盘：${answerKeys.optionKeys.join('/')} 选项 · ${answerKeyLabel(answerKeys.submitNext)} 提交 / 下一题 · ${answerKeyLabel(answerKeys.uncertain)} 标记不确定`}</span>
          </div>
          {mode === 'recite' ? (
            <div className="setup-shortcuts">
              <Info size={15} aria-hidden="true" />
              <span>单选、判断点选项即出答案；多选、填空提交后判分。「百分百会」在题目旁随时可点。</span>
            </div>
          ) : null}
          {mode === 'practice' && feedback === 'immediate' && practiceDefaults.autoNext ? (
            <div className="setup-shortcuts">
              <Info size={15} aria-hidden="true" />
              <span>已开启「答对后自动下一题」：全部答对后约 1 秒自动继续，答错或部分正确时会停下来。</span>
            </div>
          ) : null}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmReplace}
        title="要开始新的一组吗？"
        description={
          <p>
            开始新的一组会结束并移除上次还没做完的练习，已经提交的题目记录仍然保留。也可以先取消，从上方继续上次的进度。
          </p>
        }
        confirmLabel="开始新的一组"
        cancelLabel="先不开始"
        tone="primary"
        busy={starting}
        onCancel={() => setConfirmReplace(false)}
        onConfirm={() => void startNew()}
      />
    </div>
  );
}
