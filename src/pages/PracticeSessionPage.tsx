import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Flag,
  Keyboard,
  Lightbulb,
  ListChecks,
  LoaderCircle,
  SkipForward,
  X,
  XCircle,
} from 'lucide-react';
import { useBankData, settingValue } from '../hooks/useBankData';
import {
  completeSession,
  markReciteMastered,
  overrideReciteAnswer,
  overrideWrongAttempt,
  saveSessionResponse,
  setQuestionMastered,
  setQuestionUncertain,
  setSessionPosition,
  skipSessionItem,
  submitSessionAnswer,
  submitReciteAnswer,
} from '../db/repository';
import {
  answerKeyLabel,
  keyForOption,
  readAnswerKeys,
  readPracticeDefaults,
  resolveKeyAction,
} from '../lib/answerSettings';
import { formatAnswer, gradeAnswer, QUESTION_TYPE_LABEL, RESULT_LABEL } from '../lib/grading';
import type { AttemptResult, PaperItem, SessionAnswer } from '../types';
import { ConfirmDialog, EmptyState, PageLoading, ProgressBar } from '../components/ui';
import { useToast } from '../components/Toast';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('button, a, input, textarea, select, [role="button"]'));
}

const AUTO_NEXT_DELAY_MS = 1100;

export function PracticeSessionPage() {
  const { sessionId } = useParams();
  const data = useBankData();
  const toast = useToast();
  const navigate = useNavigate();

  const answerKeys = readAnswerKeys(data?.settings);
  const practiceDefaults = readPracticeDefaults(data?.settings);
  const session = data?.sessions.find((candidate) => candidate.id === sessionId);
  const [index, setIndex] = useState<number | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [blankValue, setBlankValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [localAnswers, setLocalAnswers] = useState<Record<string, SessionAnswer>>({});

  const initializedFor = useRef<string | null>(null);
  const localAnswersRef = useRef<Record<string, SessionAnswer>>({});
  const draftTimer = useRef<number | null>(null);
  const feedbackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!session || session.status !== 'active') return;
    if (initializedFor.current === session.id) return;
    initializedFor.current = session.id;
    localAnswersRef.current = {};
    setLocalAnswers({});
    setSelected([]);
    setBlankValue('');
    setBusy(false);
    setConfirmSubmit(false);
    setIndex(Math.max(0, Math.min(session.currentIndex, session.items.length - 1)));
  }, [session]);

  useEffect(() => {
    if (!session || session.status !== 'active' || index === null) return;
    const current = session.items[index];
    if (!current) return;
    const stored = localAnswersRef.current[current.id] ?? session.answers[current.id];
    const response = stored?.response ?? [];
    if (current.snapshot.type === 'blank') {
      setSelected([]);
      setBlankValue(response[0] ?? '');
    } else {
      setSelected(response);
      setBlankValue('');
    }
    // Restore only when moving to another item; live DB updates must not reset typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, session?.id]);

  useEffect(
    () => () => {
      if (draftTimer.current) window.clearTimeout(draftTimer.current);
    },
    [],
  );

  const item: PaperItem | undefined =
    session && session.status === 'active' && index !== null ? session.items[index] : undefined;
  const snapshot = item?.snapshot;
  const answer = item ? localAnswers[item.id] ?? session?.answers[item.id] : undefined;
  const isRecite = session?.kind === 'recite';
  const isDeferred = session ? session.kind === 'paper' || (session.kind === 'practice' && session.feedback === 'deferred') : false;
  const showResult = isRecite ? Boolean(answer?.submitted || answer?.rating || answer?.result) : !isDeferred && Boolean(answer?.submitted);
  const canAnswer = Boolean(item && answer?.submitted !== true && answer?.skipped !== true && answer?.rating === undefined);
  const liveQuestion = snapshot ? data?.questions.find((question) => question.id === snapshot.questionId) : undefined;
  const legacyRatingResult: AttemptResult | undefined =
    answer?.rating === 'know' ? 'correct' : answer?.rating === 'notKnow' ? 'wrong' : undefined;
  const displayedResult: AttemptResult | undefined = answer?.result ?? (isRecite ? legacyRatingResult : undefined);
  const autoNextEnabled = Boolean(
    practiceDefaults.autoNext && session?.kind === 'practice' && session.feedback === 'immediate',
  );
  const autoNextPending = Boolean(autoNextEnabled && showResult && displayedResult === 'correct');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!session || session.status !== 'active' || !item || !snapshot || index === null) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.repeat) return;
      if (document.querySelector('.modal-backdrop')) return;
      const target = event.target;
      const typing = isTypingTarget(target);
      const interactive = isInteractiveTarget(target);

      // A single-line blank field keeps Enter as its submit key, even when the
      // user has rebound other shortcuts. While typing, all other keys belong
      // to the input and must never trigger an answer option or a toggle.
      if (typing) {
        if (event.key === 'Enter' && target instanceof HTMLInputElement && target.type === 'text') {
          event.preventDefault();
          if (!isDeferred && canAnswer) void submitCurrent();
        }
        return;
      }

      const action = resolveKeyAction(answerKeys, event.key);
      if (!action) return;

      if (action.type === 'uncertain') {
        event.preventDefault();
        void toggleUncertain();
        return;
      }

      if (isDeferred) return;

      if (action.type === 'submitNext') {
        // Enter / Space on a focused button already activate it natively.
        // Other rebinds must still work while a button happens to hold focus.
        if (interactive && (event.key === 'Enter' || event.key === ' ')) return;
        if (!canAnswer && (answer?.submitted || answer?.skipped || answer?.rating)) {
          event.preventDefault();
          void nextAfterAnswer();
        } else if (canAnswer && snapshot.type !== 'single' && snapshot.type !== 'judge') {
          event.preventDefault();
          void submitCurrent();
        }
        return;
      }

      const option = snapshot.options[action.index];
      if (!option || !canAnswer) return;
      if (snapshot.type === 'multiple') {
        event.preventDefault();
        toggleMultiple(option.id);
      } else if (snapshot.type === 'single' || snapshot.type === 'judge') {
        event.preventDefault();
        void chooseOption(option.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    if (!session || session.status !== 'active' || index === null || !item || busy) return;
    if (!autoNextPending) return;
    const timer = window.setTimeout(() => {
      void nextAfterAnswer();
    }, AUTO_NEXT_DELAY_MS);
    return () => window.clearTimeout(timer);
    // The timer always calls the nextAfterAnswer from the render that scheduled it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoNextPending, busy, session?.id, session?.status, index, item?.id]);

  useEffect(() => {
    if (!showResult) return;
    if (typeof window === 'undefined' || !window.matchMedia('(max-width: 760px)').matches) return;
    // On a phone the feedback lives below the options. Bring it into view as
    // soon as it appears instead of making the learner guess that they need
    // to scroll (and never let that scroll feel like a loading delay).
    const timer = window.setTimeout(() => {
      feedbackRef.current?.scrollIntoView({ behavior: 'auto', block: 'center' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [showResult, displayedResult, answer?.rating, session?.id, item?.id]);

  if (!data) return <PageLoading />;
  if (!session) {
    return (
      <div className="page session-page">
        <section className="card">
          <EmptyState
            icon={<CircleAlert size={32} aria-hidden="true" />}
            title="没有找到这次练习"
            description="它可能已经被结束或移除了。回到首页可以重新开始一组。"
            action={
              <Link to="/" className="btn btn-primary">
                回到首页
              </Link>
            }
          />
        </section>
      </div>
    );
  }
  if (session.status === 'completed') return <Navigate to={`/practice/result/${session.id}`} replace />;
  if (index === null || !item || !snapshot) return <PageLoading label="正在翻开这一组题…" />;

  const activeItem: PaperItem = item;
  const activeSnapshot = snapshot;
  const currentIndex = index;
  const total = session.items.length;
  const currentNumber = currentIndex + 1;
  const response = selected;
  const effectiveAnswer = answer;
  const isLast = currentIndex >= total - 1;
  const doneForProgress = (candidate: PaperItem, i: number): boolean => {
    const stored = localAnswers[candidate.id] ?? session.answers[candidate.id];
    if (stored?.submitted || stored?.skipped || stored?.rating) return true;
    if (isDeferred) {
      if (i === currentIndex) {
        return candidate.snapshot.type === 'blank' ? blankValue.trim().length > 0 : selected.length > 0;
      }
      return Boolean(stored?.response?.some((value) => value.trim().length > 0));
    }
    return false;
  };
  const doneCount = session.items.filter(doneForProgress).length;
  const completedInDb = (candidate: PaperItem): boolean => {
    const stored = localAnswersRef.current[candidate.id] ?? session.answers[candidate.id];
    return Boolean(stored?.submitted || stored?.skipped || stored?.rating);
  };
  const unansweredCount = session.items.filter((candidate, i) => {
    if (completedInDb(candidate)) return false;
    if (i === currentIndex) {
      return candidate.snapshot.type === 'blank' ? blankValue.trim().length === 0 : selected.length === 0;
    }
    return !doneForProgress(candidate, i);
  }).length;
  const showGradedAnswer = showResult && Boolean(displayedResult);
  const isMastered = Boolean(liveQuestion?.mastered) || effectiveAnswer?.rating === 'mastered';
  const canMasterNow = Boolean(liveQuestion) && (
    canAnswer
    || (isRecite
      ? effectiveAnswer?.submitted === true && effectiveAnswer.result === 'correct' && effectiveAnswer.rating === 'know'
      : effectiveAnswer?.result === 'correct')
  );
  const masteredIntroSeen = settingValue<boolean>(data.settings, 'masteredIntroSeen', false) === true;

  function applyLocalAnswer(itemId: string, next: SessionAnswer): void {
    localAnswersRef.current = { ...localAnswersRef.current, [itemId]: next };
    setLocalAnswers(localAnswersRef.current);
  }

  function restoreLocalAnswer(itemId: string, previous: SessionAnswer | undefined): void {
    const next = { ...localAnswersRef.current };
    if (previous) next[itemId] = previous;
    else delete next[itemId];
    localAnswersRef.current = next;
    setLocalAnswers(next);
  }

  function blurActive(): void {
    window.requestAnimationFrame(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
  }

  async function toggleUncertain(): Promise<void> {
    if (!snapshot) return;
    const original = data?.questions.find((question) => question.id === snapshot.questionId);
    if (!original) {
      toast('原题已经不在题库里，无法修改不确定标记。', 'info');
      return;
    }
    try {
      const next = !original.uncertain;
      await setQuestionUncertain(original.id, next);
      toast(
        next
          ? '已标记为「不确定」，重组卷时可以选择把它一起带上。'
          : '已取消「不确定」标记。',
        'info',
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能修改标记，请稍后再试。', 'error');
    }
  }

  async function persistDraft(itemId: string, nextResponse: string[]): Promise<void> {
    if (!session || !isDeferred || isRecite) return;
    const previous = localAnswersRef.current[itemId] ?? session.answers[itemId];
    if (previous?.submitted || previous?.rating || previous?.skipped) return;
    applyLocalAnswer(itemId, { ...previous, response: [...nextResponse] });
    if (draftTimer.current) window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      draftTimer.current = null;
      void saveSessionResponse(session.id, itemId, nextResponse).catch(() => {
        toast('草稿没有保存成功，请检查浏览器存储空间。', 'error');
      });
    }, 160);
  }

  async function saveChoiceDraft(itemId: string, nextResponse: string[]): Promise<void> {
    if (!session || !isDeferred || isRecite) return;
    const previous = localAnswersRef.current[itemId] ?? session.answers[itemId];
    applyLocalAnswer(itemId, { ...previous, response: [...nextResponse] });
    try {
      await saveSessionResponse(session.id, itemId, nextResponse);
    } catch {
      toast('草稿没有保存成功，请检查浏览器存储空间。', 'error');
    }
  }

  async function flushCurrentDraft(): Promise<void> {
    if (!session || !isDeferred || isRecite) return;
    if (draftTimer.current) {
      window.clearTimeout(draftTimer.current);
      draftTimer.current = null;
    }
    const previous = localAnswersRef.current[activeItem.id] ?? session.answers[activeItem.id];
    if (previous?.submitted || previous?.rating || previous?.skipped) return;
    const latest = activeSnapshot.type === 'blank' ? (blankValue.trim() ? [blankValue] : []) : selected;
    try {
      await saveSessionResponse(session.id, activeItem.id, latest);
    } catch {
      throw new Error('草稿没有保存成功，请检查浏览器存储空间后再试。');
    }
  }

  async function submitResponse(nextResponse: string[]): Promise<void> {
    if (!session || !item || busy || !canAnswer || isDeferred) return;
    if (nextResponse.every((value) => value.trim() === '')) return;
    const submitItem = item;
    const submitSnapshot = snapshot;
    if (!submitSnapshot) return;
    const wasRecite = isRecite;
    const previousAnswer = localAnswersRef.current[submitItem.id] ?? session.answers[submitItem.id];
    const predictedResult = gradeAnswer(submitSnapshot, nextResponse);
    // Paint the grading result now. The IndexedDB transaction still owns the
    // durable record, but a slow phone disk must never delay the answer or
    // make a tap look ignored. If persistence fails we restore the exact
    // previous answer below and surface the error.
    applyLocalAnswer(submitItem.id, {
      ...(previousAnswer ?? {}),
      response: [...nextResponse],
      submitted: true,
      result: predictedResult,
    });
    setSelected(nextResponse);
    setBusy(true);
    blurActive();
    try {
      if (wasRecite) {
        const submitted = await submitReciteAnswer(session.id, submitItem.id, nextResponse);
        applyLocalAnswer(submitItem.id, submitted.session.answers[submitItem.id]);
      } else {
        const submitted = await submitSessionAnswer(session.id, submitItem.id, nextResponse);
        applyLocalAnswer(submitItem.id, submitted.session.answers[submitItem.id]);
      }
    } catch (error) {
      restoreLocalAnswer(submitItem.id, previousAnswer);
      toast(error instanceof Error ? error.message : '答案没能提交，请再试一次。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function submitCurrent(): Promise<void> {
    if (!snapshot) return;
    if (snapshot.type === 'blank') {
      if (!blankValue.trim()) {
        toast('先写上你的答案，再提交。', 'info');
        return;
      }
      await submitResponse([blankValue]);
    } else {
      if (selected.length === 0) {
        toast(snapshot.type === 'multiple' ? '先选出答案，再提交。' : '先选一个选项。', 'info');
        return;
      }
      await submitResponse(selected);
    }
  }

  async function chooseOption(optionId: string): Promise<void> {
    if (!session || !item || !snapshot || busy || !canAnswer) return;
    if (snapshot.type === 'multiple') {
      toggleMultiple(optionId);
      return;
    }
    setSelected([optionId]);
    if (isDeferred) {
      await saveChoiceDraft(item.id, [optionId]);
    } else {
      await submitResponse([optionId]);
    }
  }

  function toggleMultiple(optionId: string): void {
    if (!session || !item || busy || !canAnswer) return;
    const next = selected.includes(optionId)
      ? selected.filter((id) => id !== optionId)
      : [...selected, optionId];
    setSelected(next);
    if (isDeferred) void saveChoiceDraft(item.id, next);
  }

  async function moveTo(targetIndex: number): Promise<void> {
    if (!session || busy || targetIndex < 0 || targetIndex >= session.items.length || targetIndex === currentIndex) return;
    setBusy(true);
    try {
      await flushCurrentDraft();
      await setSessionPosition(session.id, targetIndex);
      setIndex(targetIndex);
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能翻到那道题，请再试一次。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function nextAfterAnswer(): Promise<void> {
    if (!session || busy) return;
    setBusy(true);
    try {
      const allOthersDone = session.items.every((candidate, i) => i === currentIndex || completedInDb(candidate));
      if (allOthersDone) {
        await completeSession(session.id);
        navigate(`/practice/result/${session.id}`, { replace: true });
        return;
      }
      const nextIndex = currentIndex + 1 < total
        ? currentIndex + 1
        : session.items.findIndex((candidate, i) => i !== currentIndex && !completedInDb(candidate));
      if (nextIndex >= 0) {
        await setSessionPosition(session.id, nextIndex);
        setIndex(nextIndex);
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能进入下一题，请再试一次。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function skipCurrent(): Promise<void> {
    if (!session || !item || busy || !canAnswer || isDeferred || isRecite) return;
    setBusy(true);
    try {
      const next = await skipSessionItem(session.id, item.id);
      applyLocalAnswer(item.id, next.answers[item.id] ?? { skipped: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能跳过这道题，请再试一次。', 'error');
      setBusy(false);
      return;
    }
    setBusy(false);
    await nextAfterAnswer();
  }

  async function overrideAsCorrect(): Promise<void> {
    if (!session || !item || busy) return;
    setBusy(true);
    try {
      if (isRecite) {
        const next = await overrideReciteAnswer(session.id, item.id);
        applyLocalAnswer(
          item.id,
          next.answers[item.id] ?? { ...(answer ?? {}), rating: 'know', result: 'correct', overridden: true },
        );
        toast('已按「我答对了」改为「会」，这次错误已经撤回。', 'success');
      } else {
        const next = await overrideWrongAttempt(session.id, item.id);
        applyLocalAnswer(item.id, next.answers[item.id] ?? { ...(answer ?? {}), result: 'correct', overridden: true });
        toast('已记为答对。这次不会算进错题本，之前的记录也没有被改动。', 'success');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能修改这次判分，请再试一次。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function markCurrentMastered(): Promise<void> {
    if (!session || !item || busy || isDeferred || isMastered) return;
    if (!liveQuestion) {
      toast('原题已经不在题库里，无法标为百分百会。', 'info');
      return;
    }
    if (!canMasterNow) {
      toast(
        isRecite
          ? '已经判为「不会」的题不能改成「百分百会」。下一组再把它真正做对，才是真的会。'
          : '这道题这次没有答对，先不标为百分百会。真正掌握后，可以在题库里手动标记。',
        'info',
      );
      return;
    }
    setBusy(true);
    try {
      if (isRecite) {
        const next = await markReciteMastered(session.id, item.id);
        applyLocalAnswer(item.id, next.answers[item.id] ?? { ...(answer ?? {}), rating: 'mastered' });
      } else {
        await setQuestionMastered(liveQuestion.id, true);
      }
      if (!masteredIntroSeen) {
        toast('已标为「百分百会」。之后的顺序练习和背题会默认跳过它；开始前打开「包含已完全掌握」就能再练。', 'info');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能标为百分百会，请再试一次。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function finishDeferredNow(): Promise<void> {
    if (!session || busy) return;
    setBusy(true);
    try {
      await flushCurrentDraft();
      await completeSession(session.id);
      navigate(`/practice/result/${session.id}`, { replace: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : '交卷没有成功，请再试一次。', 'error');
    } finally {
      setBusy(false);
      setConfirmSubmit(false);
    }
  }

  function requestFinish(): void {
    if (!session || busy) return;
    if (unansweredCount > 0) setConfirmSubmit(true);
    else void finishDeferredNow();
  }

  const correctAnswerText = formatAnswer(snapshot, snapshot.answer);

  return (
    <div className={`page session-page session-${session.kind}`}>
      <header className="session-topbar">
        <Link to="/" className="session-exit">
          <ChevronLeft size={18} aria-hidden="true" />
          保存并退出
        </Link>
        <div className="session-heading">
          <span className="eyebrow">
            {isRecite ? 'RECITE MODE' : isDeferred ? 'EXAM MODE' : 'PRACTICE MODE'} · 自动保存进度
          </span>
          <h1>{session.title}</h1>
        </div>
        <div className="session-top-actions">
          {isDeferred ? (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={requestFinish}>
              <CheckCircle2 size={17} aria-hidden="true" />
              交卷
            </button>
          ) : (
            <span className="session-mode-pill">
              {isRecite ? <Brain size={15} aria-hidden="true" /> : <ListChecks size={15} aria-hidden="true" />}
              {isRecite ? '背题模式' : '即时反馈'}
            </span>
          )}
        </div>
      </header>

      <div className="session-progress-row">
        <div className="session-progress-numbers">
          <strong>
            {String(currentNumber).padStart(2, '0')}
            <span> / {String(total).padStart(2, '0')}</span>
          </strong>
          <span className="session-progress-caption">
            {isDeferred ? `已作答 ${doneCount} 题` : `已完成 ${doneCount} / ${total} 题`}
          </span>
        </div>
        <ProgressBar value={total > 0 ? (doneCount / total) * 100 : 0} tone={isDeferred ? 'honey' : isRecite ? 'green' : 'pine'} label="本次练习进度" height={7} />
      </div>

      {isDeferred ? (
        <nav className="question-nav" aria-label="题目导航">
          <span className="question-nav-label">题目</span>
          <div className="question-nav-grid">
            {session.items.map((candidate, i) => {
              const done = doneForProgress(candidate, i);
              const dbDone = completedInDb(candidate);
              return (
                <button
                  key={candidate.id}
                  type="button"
                  className={`question-nav-item${i === currentIndex ? ' is-current' : ''}${done ? ' is-done' : ''}${dbDone ? ' is-submitted' : ''}`}
                  aria-current={i === currentIndex ? 'step' : undefined}
                  aria-label={`第 ${i + 1} 题${done ? '，已作答' : '，未作答'}`}
                  disabled={busy}
                  onClick={() => void moveTo(i)}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}

      <main className={`card question-card${isRecite ? ' recite-card' : ''}`}>
        <div className="question-meta">
          <span className={`pill pill-type pill-${snapshot.type}`}>{QUESTION_TYPE_LABEL[snapshot.type]}</span>
          {snapshot.chapterName ? <span className="pill pill-plain">{snapshot.chapterName}</span> : null}
          {isMastered ? (
            <span className="pill pill-mastered">
              <Check size={12} aria-hidden="true" />
              已完全掌握
            </span>
          ) : null}
          <button
            type="button"
            className={`uncertain-toggle${liveQuestion?.uncertain ? ' is-active' : ''}`}
            aria-pressed={Boolean(liveQuestion?.uncertain)}
            disabled={!liveQuestion}
            title={liveQuestion ? `标记为不确定（快捷键 ${answerKeyLabel(answerKeys.uncertain)}）` : '原题已经不在题库里'}
            onClick={() => void toggleUncertain()}
          >
            <Flag size={14} aria-hidden="true" />
            {liveQuestion?.uncertain ? '已标记不确定' : '标记不确定'}
            <kbd>{answerKeyLabel(answerKeys.uncertain)}</kbd>
          </button>
          {!isDeferred && !isMastered ? (
            <button
              type="button"
              className="uncertain-toggle mastery-toggle"
              disabled={!canMasterNow || busy}
              title={
                !liveQuestion
                  ? '原题已经不在题库里，无法标为百分百会'
                  : canMasterNow
                    ? '标为「百分百会」：之后的顺序练习和背题默认跳过它'
                    : '这道题这次没有答对，不能标为百分百会'
              }
              onClick={() => void markCurrentMastered()}
            >
              <Check size={14} aria-hidden="true" />
              百分百会
            </button>
          ) : null}
        </div>

        <div className="question-body">
          <h2 className="question-stem">{snapshot.stem || '请根据图片作答。'}</h2>
          {snapshot.images && snapshot.images.length > 0 ? (
            <div className="question-images">
              {snapshot.images.map((image, imageIndex) => (
                <img key={`${item.id}-image-${imageIndex}`} src={image} alt={`题目配图 ${imageIndex + 1}`} />
              ))}
            </div>
          ) : null}
        </div>

        {snapshot.type === 'blank' ? (
          <div className="blank-answer-box">
            <label className="field">
              <span className="field-label">你的答案</span>
              <input
                className="blank-answer-input"
                type="text"
                value={blankValue}
                placeholder="在这里写下答案，多个可接受答案任填其一…"
                autoComplete="off"
                spellCheck={false}
                disabled={!canAnswer || busy || showResult}
                onChange={(event) => {
                  const value = event.target.value;
                  setBlankValue(value);
                  if (showResult) return;
                  if (isDeferred) void persistDraft(item.id, value.trim() ? [value] : []);
                }}
              />
            </label>
            {!showResult ? (
              <p className="answer-hint-line">
                <Lightbulb size={15} aria-hidden="true" />
                {isRecite
                  ? '按作答结果判对错：答对记为「会」，答错或部分正确记为「不会」。'
                  : '忽略前后空格、大小写和全半角差异。多个可接受答案之间用「 / 」分隔显示。'}
              </p>
            ) : null}
          </div>
        ) : (
          <div className={`answer-options answer-options-${snapshot.type}`} role={snapshot.type === 'multiple' ? 'group' : 'radiogroup'} aria-label="答案选项">
            {snapshot.options.map((option, optionIndex) => {
              const picked = response.includes(option.id);
              const isCorrectOption = snapshot.answer.includes(option.id);
              const hotkey = keyForOption(answerKeys, optionIndex);
              const shortcut = hotkey
                && (snapshot.type === 'judge' || hotkey.toUpperCase() !== option.id.toUpperCase())
                ? hotkey
                : null;
              const classes = ['answer-option'];
              if (picked) classes.push('is-selected');
              if (showGradedAnswer) {
                if (isCorrectOption) classes.push('is-correct');
                if (isCorrectOption && !picked) classes.push('is-missed');
                if (picked && !isCorrectOption) classes.push('is-wrong');
              }
              return (
                <button
                  key={option.id}
                  type="button"
                  className={classes.join(' ')}
                  aria-pressed={picked}
                  disabled={!canAnswer || busy}
                  data-option-id={option.id}
                  onClick={() => void chooseOption(option.id)}
                >
                  <span className="answer-option-key">{snapshot.type === 'judge' ? (option.id === snapshot.options[0]?.id ? '对' : '错') : option.id}</span>
                  <span className="answer-option-text">{option.text}</span>
                  {shortcut ? (
                    <kbd className="answer-option-shortcut" title={`快捷键 ${answerKeyLabel(shortcut)}`}>
                      {answerKeyLabel(shortcut)}
                    </kbd>
                  ) : null}
                  <span className="answer-option-state" aria-hidden="true">
                    {showGradedAnswer && isCorrectOption ? (
                      <Check size={18} />
                    ) : showGradedAnswer && picked && !isCorrectOption ? (
                      <X size={18} />
                    ) : picked ? (
                      <span className="answer-option-dot" />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {isRecite && effectiveAnswer?.rating === 'mastered' && !displayedResult ? (
          <div className="answer-feedback feedback-correct mastery-feedback" role="status" ref={feedbackRef} data-testid="answer-feedback">
            <div className="feedback-head">
              <span className="feedback-icon">
                <CheckCircle2 size={23} aria-hidden="true" />
              </span>
              <div>
                <strong>百分百会</strong>
                <p>
                  这道题已标为完全掌握，接下来的顺序练习和背题会默认跳过它；错题本和重组卷照常包含它。
                </p>
              </div>
              <span className="feedback-tag">已掌握</span>
            </div>
            <div className="feedback-answers">
              <div>
                <span>正确答案</span>
                <strong>{correctAnswerText || '—'}</strong>
              </div>
            </div>
            {snapshot.analysis ? (
              <div className="analysis-box">
                <span>解析</span>
                <p>{snapshot.analysis}</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {showResult && displayedResult ? (
          <div className={`answer-feedback feedback-${displayedResult}`} role="status" ref={feedbackRef} data-testid="answer-feedback">
            <div className="feedback-head">
              <span className="feedback-icon">
                {displayedResult === 'correct' ? (
                  <CheckCircle2 size={23} aria-hidden="true" />
                ) : (
                  <XCircle size={23} aria-hidden="true" />
                )}
              </span>
              <div>
                <strong>
                  {isRecite
                    ? displayedResult === 'correct'
                      ? '会 · 答对了'
                      : displayedResult === 'partial'
                        ? '不会 · 部分正确'
                        : '不会 · 这题答错了'
                    : displayedResult === 'correct'
                      ? '答对了'
                      : displayedResult === 'partial'
                        ? '部分正确'
                        : '这题答错了'}
                </strong>
                <p>
                  {isRecite
                    ? displayedResult === 'correct'
                      ? '答对了，记为「会」。背题不计入累计正确率，但会记入复习进度。'
                      : displayedResult === 'partial'
                        ? '选对了一部分，但多选需要全部选对才算全对。这次记为「不会」，并记入错题本。'
                        : '这次记为「不会」。已记入错题本，错误次数 +1。订正状态不会被背题改动。'
                    : displayedResult === 'correct'
                      ? '这题稳稳拿下。继续下一道。'
                      : displayedResult === 'partial'
                        ? '选对了一部分，但多选需要全部选对才算全对。已记入错题本。'
                        : '别急，知道错在哪里就是进步。已记入错题本，错误次数 +1。'}
                </p>
              </div>
              <span className="feedback-tag">
                {isRecite ? (displayedResult === 'correct' ? '会' : '不会') : RESULT_LABEL[displayedResult]}
              </span>
            </div>
            <div className="feedback-answers">
              <div>
                <span>你的答案</span>
                <strong className={displayedResult === 'correct' ? 'is-good' : 'is-bad'}>
                  {formatAnswer(snapshot, effectiveAnswer?.response ?? []) || '未作答'}
                </strong>
              </div>
              <div>
                <span>正确答案</span>
                <strong>{correctAnswerText || '—'}</strong>
              </div>
            </div>
            {snapshot.analysis ? (
              <div className="analysis-box">
                <span>解析</span>
                <p>{snapshot.analysis}</p>
              </div>
            ) : null}
            {snapshot.type === 'blank' && displayedResult === 'wrong' && !effectiveAnswer?.overridden ? (
              <div className="fill-override">
                <p>你写的答案和参考答案字面不同，但意思其实对？</p>
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void overrideAsCorrect()}>
                  <Check size={15} aria-hidden="true" />
                  我答对了
                </button>
              </div>
            ) : null}
            {effectiveAnswer?.overridden ? (
              <p className="override-note">
                <CheckCircle2 size={15} aria-hidden="true" />
                {isRecite
                  ? '已按「我答对了」改为「会」，这次错误已经撤回。'
                  : '已按「我答对了」记为全对，这次不计入错题本或错误次数。'}
              </p>
            ) : null}
            {isRecite && displayedResult === 'correct' && effectiveAnswer?.rating === 'mastered' ? (
              <p className="override-note">
                <CheckCircle2 size={15} aria-hidden="true" />
                已同时标为「百分百会」，之后的顺序练习和背题默认跳过这道题。
              </p>
            ) : null}
          </div>
        ) : null}

        {!isDeferred && !showResult ? (
          <div className={`question-actions${snapshot.type === 'multiple' || snapshot.type === 'blank' ? ' has-submit' : ''}`}>
            <div className="question-actions-note">
              <Keyboard size={16} aria-hidden="true" />
              {snapshot.type === 'single' || snapshot.type === 'judge'
                ? isRecite
                  ? '点选项或按选项快捷键，直接作答并当场判对错'
                  : '按选项快捷键或鼠标点选，直接提交'
                : snapshot.type === 'multiple'
                  ? isRecite
                    ? `可多选，选好后按 ${answerKeyLabel(answerKeys.submitNext)} 提交并判对错`
                    : `可多选，选好后按 ${answerKeyLabel(answerKeys.submitNext)} 提交`
                  : '填好答案后按 Enter 提交'}
            </div>
            <div className="question-actions-buttons">
              {!isRecite ? (
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void skipCurrent()}>
                  <SkipForward size={16} aria-hidden="true" />
                  暂不做，跳过
                </button>
              ) : null}
              {snapshot.type === 'multiple' || snapshot.type === 'blank' ? (
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  disabled={busy || selected.length === 0 && (snapshot.type !== 'blank' || !blankValue.trim())}
                  onClick={() => void submitCurrent()}
                >
                  {busy ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : null}
                  提交答案
                  <kbd className="btn-kbd">{snapshot.type === 'blank' ? 'Enter' : answerKeyLabel(answerKeys.submitNext)}</kbd>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {showResult ? (
          <div className="question-next-row">
            <span className="question-next-note">
              <Keyboard size={15} aria-hidden="true" />
              {autoNextPending
                ? '答对了，约 1 秒后自动继续'
                : `按 ${answerKeyLabel(answerKeys.submitNext)} 继续`}
            </span>
            <button type="button" className="btn btn-primary btn-lg" disabled={busy} data-testid="next-question" onClick={() => void nextAfterAnswer()}>
              {isLast ? '完成并查看结果' : '下一题'}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {isDeferred ? (
          <div className="deferred-actions">
            <button type="button" className="btn btn-secondary" disabled={busy || currentIndex === 0} onClick={() => void moveTo(currentIndex - 1)}>
              <ChevronLeft size={17} aria-hidden="true" />
              上一题
            </button>
            <div className="deferred-actions-note">
              <span className="autosave-dot" aria-hidden="true" />
              作答自动保存 · 交卷后统一判分
            </div>
            {isLast ? (
              <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={requestFinish}>
                <CheckCircle2 size={18} aria-hidden="true" />
                交卷并查看结果
              </button>
            ) : (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void moveTo(currentIndex + 1)}>
                下一题
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        ) : null}
      </main>

      <footer className="session-footer-note">
        {isRecite ? (
          <span>
            <Keyboard size={15} aria-hidden="true" />
            {`${answerKeys.optionKeys.join('/')} 作答 · ${answerKeyLabel(answerKeys.submitNext)} 提交或继续 · ${answerKeyLabel(answerKeys.uncertain)} 标记不确定 · 百分百会只影响之后的新练习`}
          </span>
        ) : isDeferred ? (
          <span>
            <ArrowLeft size={15} aria-hidden="true" />
            {`${answerKeys.optionKeys.join('/')} 选择 · ${answerKeyLabel(answerKeys.uncertain)} 标记不确定 · 未作答的题会在交卷时按跳过处理，不会算错，也不计入完成数。`}
          </span>
        ) : (
          <span>
            <Keyboard size={15} aria-hidden="true" />
            {`${answerKeys.optionKeys.join('/')} 选择选项 · ${answerKeyLabel(answerKeys.submitNext)} 提交或继续 · ${answerKeyLabel(answerKeys.uncertain)} 标记不确定 · 进度会在每次操作后自动保存`}
          </span>
        )}
      </footer>

      <ConfirmDialog
        open={confirmSubmit}
        title="确认交卷吗？"
        description={
          <p>
            还有 {unansweredCount} 道题没有作答。未作答会按跳过处理，不计错、不计入完成数。交卷后这一组就会统一判分。
          </p>
        }
        confirmLabel="确认交卷"
        cancelLabel="再检查一下"
        tone="primary"
        busy={busy}
        onCancel={() => setConfirmSubmit(false)}
        onConfirm={() => void finishDeferredNow()}
      />
    </div>
  );
}
