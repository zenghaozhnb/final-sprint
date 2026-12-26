import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  CircleAlert,
  ListChecks,
  Play,
  RotateCcw,
  SkipForward,
  XCircle,
} from 'lucide-react';
import { useBankData } from '../hooks/useBankData';
import {
  deleteSession,
  startPaperSession,
} from '../db/repository';
import { formatAnswer, QUESTION_TYPE_LABEL, RESULT_LABEL } from '../lib/grading';
import { clampPercent, formatDateTime, percent } from '../lib/format';
import type { ReciteRating, SessionAnswer } from '../types';
import { EmptyState, PageLoading } from '../components/ui';
import { useToast } from '../components/Toast';

const RATING_LABEL: Record<ReciteRating, string> = {
  know: '会',
  notKnow: '不会',
  mastered: '百分百会',
};

export function PracticeResultPage() {
  const { sessionId } = useParams();
  const data = useBankData();
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (!data) return <PageLoading label="正在整理这一组的结果…" />;
  const session = data.sessions.find((candidate) => candidate.id === sessionId);
  if (!session) {
    return (
      <div className="page result-page">
        <section className="card">
          <EmptyState
            icon={<CircleAlert size={32} aria-hidden="true" />}
            title="没有找到这次练习的结果"
            description="它可能已经被移除。回到首页，可以开始新的一组。"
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
  if (session.status === 'active') return <Navigate to={`/practice/session/${session.id}`} replace />;

  const isRecite = session.kind === 'recite';
  const isPaper = session.kind === 'paper';
  const items = session.items;
  const answersOf = (itemId: string): SessionAnswer => session.answers[itemId] ?? {};
  const submitted = items.filter((item) => Boolean(answersOf(item.id).result));
  const correct = submitted.filter((item) => answersOf(item.id).result === 'correct');
  const partial = submitted.filter((item) => answersOf(item.id).result === 'partial');
  const wrong = submitted.filter((item) => answersOf(item.id).result === 'wrong');
  const gradedWrong = [...partial, ...wrong];
  const skipped = items.filter((item) => answersOf(item.id).skipped || (!answersOf(item.id).result && !answersOf(item.id).rating));
  const accuracy = submitted.length > 0 ? correct.length / submitted.length : null;
  const ratings = items.map((item) => answersOf(item.id).rating).filter((rating): rating is ReciteRating => Boolean(rating));
  const masteredRatings = ratings.filter((rating) => rating === 'mastered').length;
  const knowRatings = ratings.filter((rating) => rating === 'know').length;
  const notKnowRatings = ratings.filter((rating) => rating === 'notKnow').length;
  const doneCount = isRecite ? ratings.length : submitted.length + skipped.length;
  const firstSubjectId = items[0]?.snapshot.subjectId;
  const paperId = session.sourcePaperId;
  const ringPercent = isRecite
    ? clampPercent(items.length > 0 ? doneCount / items.length : 0)
    : clampPercent(accuracy);

  const title = isRecite ? '这一轮，背完了。' : isPaper ? '这张卷，交上了。' : '这一组，做完了。';
  const lead = isRecite
    ? notKnowRatings > 0
      ? `记住了 ${masteredRatings + knowRatings} 题，还有 ${notKnowRatings} 题不太熟。不会的题已经收进错题本，回头再刷一遍。`
      : '每一题都认真回忆过了。保持这个节奏，考场上会更从容。'
    : gradedWrong.length > 0
      ? `有 ${gradedWrong.length} 道题需要再看一眼。它们已经收进错题本，下次重组卷时再见。`
      : submitted.length === 0
        ? '这一组没有作答的题，未作答不会算错。下次可以试着写下第一题的答案。'
        : '作答的题全部答对，干净利落。趁着手感，可以再来一组。';

  async function retakePaper() {
    if (!paperId || busy) return;
    setBusy(true);
    try {
      for (const other of data!.sessions.filter((candidate) => candidate.status === 'active')) {
        await deleteSession(other.id);
      }
      const next = await startPaperSession(paperId);
      navigate(`/practice/session/${next.id}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能重新开始这张试卷，请稍后再试。', 'error');
    } finally {
      setBusy(false);
    }
  }

  function answerTextForItem(item: (typeof items)[number], stored: SessionAnswer): string {
    if (isRecite) return stored.rating ? RATING_LABEL[stored.rating] : '';
    if (stored.skipped || !stored.result) return '';
    return formatAnswer(item.snapshot, stored.response ?? []);
  }

  return (
    <div className={`page result-page result-${session.kind}`}>
      <div className="result-topline">
        <Link to="/" className="text-link-back">
          <ArrowLeft size={16} aria-hidden="true" />
          回到首页
        </Link>
        <span>完成于 {formatDateTime(session.completedAt ?? session.updatedAt)}</span>
      </div>

      <section className={`result-hero card result-hero-${isRecite ? 'recite' : isPaper ? 'paper' : 'practice'}`}>
        <div className="result-hero-copy">
          <div className="eyebrow">{isRecite ? 'RECITE COMPLETE' : isPaper ? 'PAPER COMPLETE' : 'PRACTICE COMPLETE'}</div>
          <h1>{title}</h1>
          <p className="result-lead">{lead}</p>
          <div className="result-meta">
            <span className="pill pill-plain">{session.title}</span>
            <span className="pill pill-plain">{items.length} 道题</span>
            {!isRecite && skipped.length > 0 ? <span className="pill pill-plain">{skipped.length} 道跳过</span> : null}
          </div>
          <div className="result-actions">
            {isPaper && paperId ? (
              <>
                <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => void retakePaper()}>
                  {busy ? null : <RotateCcw size={18} aria-hidden="true" />}
                  再做一次
                </button>
                <Link to={`/papers/${paperId}`} className="btn btn-secondary btn-lg">
                  <BookOpen size={18} aria-hidden="true" />
                  查看试卷
                </Link>
              </>
            ) : (
              <>
                <Link
                  to={`/practice?subject=${firstSubjectId ?? ''}&mode=${isRecite ? 'recite' : 'practice'}`}
                  className="btn btn-primary btn-lg"
                >
                  <Play size={18} fill="currentColor" aria-hidden="true" />
                  {isRecite ? '再背一轮' : '再来一组'}
                </Link>
                {gradedWrong.length > 0 || notKnowRatings > 0 ? (
                  <Link to="/wrong" className="btn btn-secondary btn-lg">
                    <ListChecks size={18} aria-hidden="true" />
                    去错题本看看
                  </Link>
                ) : null}
              </>
            )}
            <Link to={isPaper && paperId ? `/papers/${paperId}` : '/'} className="btn btn-ghost btn-lg">
              {isPaper ? '回到重组卷' : '回到首页'}
            </Link>
          </div>
        </div>
        <div className="result-hero-ring-wrap">
          <div
            className="result-ring"
            style={{ background: `conic-gradient(var(--pine) ${ringPercent}%, var(--sand-deep) 0)` }}
            role="img"
            aria-label={isRecite ? `完成 ${doneCount} / ${items.length} 题` : `正确率 ${percent(accuracy)}`}
          >
            <div className="result-ring-inner">
              {isRecite ? (
                <>
                  <strong>{doneCount}</strong>
                  <span>/ {items.length} 题</span>
                </>
              ) : (
                <>
                  <strong>{submitted.length > 0 ? percent(accuracy) : '—'}</strong>
                  <span>这次正确率</span>
                </>
              )}
            </div>
          </div>
          <span className="result-ring-caption">
            {isRecite ? '完成自评的题数' : `已作答 ${submitted.length} 题 · 跳过 ${skipped.length} 题`}
          </span>
        </div>
      </section>

      <section className="result-metrics">
        {isRecite ? (
          <>
            <div className="card result-metric result-metric-green">
              <span className="result-metric-icon"><CheckCircle2 size={19} aria-hidden="true" /></span>
              <div>
                <strong>{masteredRatings}</strong>
                <span>百分百会</span>
              </div>
              <small>之后的练习会默认跳过</small>
            </div>
            <div className="card result-metric result-metric-pine">
              <span className="result-metric-icon"><Brain size={19} aria-hidden="true" /></span>
              <div>
                <strong>{knowRatings}</strong>
                <span>会</span>
              </div>
              <small>记住了，正常通过</small>
            </div>
            <div className="card result-metric result-metric-red">
              <span className="result-metric-icon"><XCircle size={19} aria-hidden="true" /></span>
              <div>
                <strong>{notKnowRatings}</strong>
                <span>不会</span>
              </div>
              <small>已加入错题本并记一次错误</small>
            </div>
          </>
        ) : (
          <>
            <div className="card result-metric result-metric-green">
              <span className="result-metric-icon"><CheckCircle2 size={19} aria-hidden="true" /></span>
              <div>
                <strong>{correct.length}</strong>
                <span>全对</span>
              </div>
              <small>答对，稳稳拿下</small>
            </div>
            <div className="card result-metric result-metric-honey">
              <span className="result-metric-icon"><CircleAlert size={19} aria-hidden="true" /></span>
              <div>
                <strong>{partial.length}</strong>
                <span>部分正确</span>
              </div>
              <small>计入错题本和错误次数</small>
            </div>
            <div className="card result-metric result-metric-red">
              <span className="result-metric-icon"><XCircle size={19} aria-hidden="true" /></span>
              <div>
                <strong>{wrong.length}</strong>
                <span>错误</span>
              </div>
              <small>已记入错题本</small>
            </div>
            <div className="card result-metric result-metric-muted">
              <span className="result-metric-icon"><SkipForward size={19} aria-hidden="true" /></span>
              <div>
                <strong>{skipped.length}</strong>
                <span>跳过</span>
              </div>
              <small>不计错，不计入完成数</small>
            </div>
          </>
        )}
      </section>

      {!isRecite && skipped.length > 0 ? (
        <div className="inline-note result-inline-note">
          <CircleAlert size={17} aria-hidden="true" />
          跳过的 {skipped.length} 道题没有算错，也没有计入完成数和正确率。它们不会进入错题本。
        </div>
      ) : null}

      <section className="card result-review">
        <div className="result-review-head">
          <div>
            <div className="eyebrow">REVIEW</div>
            <h2>逐题回顾</h2>
          </div>
          <p>{isRecite ? '答对不是唯一目的，混个脸熟也算进步。' : '每一道题都留下了记录，点开解析再看一眼。'}</p>
        </div>
        <div className="review-list">
          {items.map((item, i) => {
            const stored = answersOf(item.id);
            const snapshot = item.snapshot;
            const rating = stored.rating;
            const answerResult = stored.result;
            const wasSkipped = isRecite ? !rating : stored.skipped || !answerResult;
            const good = isRecite ? rating === 'know' || rating === 'mastered' : answerResult === 'correct';
            const partialResult = !isRecite && answerResult === 'partial';
            const tone = wasSkipped ? 'skipped' : good ? 'good' : partialResult ? 'partial' : 'wrong';
            return (
              <article key={item.id} className={`review-item review-${tone}`}>
                <span className="review-number">{String(i + 1).padStart(2, '0')}</span>
                <div className="review-main">
                  <div className="review-meta">
                    <span className={`pill pill-type pill-${snapshot.type}`}>{QUESTION_TYPE_LABEL[snapshot.type]}</span>
                    {isRecite ? (
                      <span className={`pill pill-result result-pill-${tone}`}>
                        {rating ? RATING_LABEL[rating] : '未自评'}
                      </span>
                    ) : answerResult ? (
                      <span className={`pill pill-result result-pill-${tone}`}>{RESULT_LABEL[answerResult]}</span>
                    ) : (
                      <span className="pill pill-result result-pill-skipped">未作答 · 跳过</span>
                    )}
                  </div>
                  <h3 className="review-stem">{snapshot.stem || '（图片题）'}</h3>
                  {snapshot.images && snapshot.images.length > 0 ? (
                    <div className="review-images">
                      {snapshot.images.map((image, imageIndex) => (
                        <img key={`${item.id}-review-image-${imageIndex}`} src={image} alt={`题目配图 ${imageIndex + 1}`} />
                      ))}
                    </div>
                  ) : null}
                  <div className="review-answer-row">
                    {!wasSkipped && !isRecite ? (
                      <span>
                        <small>你的答案</small>
                        <strong className={good ? 'is-good' : 'is-bad'}>{answerTextForItem(item, stored) || '—'}</strong>
                      </span>
                    ) : null}
                    {!wasSkipped ? (
                      <span>
                        <small>{isRecite ? '正确答案' : '正确答案'}</small>
                        <strong>{formatAnswer(snapshot, snapshot.answer) || '—'}</strong>
                      </span>
                    ) : null}
                    {wasSkipped ? (
                      <span className="review-skipped-note">
                        {isRecite ? '这题没有完成自评，不计入背题进度。' : '这题没有作答，不计错，也不计入完成数。'}
                      </span>
                    ) : null}
                  </div>
                  {!isRecite && stored.overridden ? (
                    <p className="override-note">
                      <CheckCircle2 size={15} aria-hidden="true" />
                      你确认这次答对了，已按全对记录，不计入错题本。
                    </p>
                  ) : null}
                  {!wasSkipped && !good && snapshot.analysis ? (
                    <div className="analysis-box review-analysis">
                      <span>解析</span>
                      <p>{snapshot.analysis}</p>
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <div className="result-bottom-actions">
        <Link to="/" className="btn btn-secondary">
          <ArrowLeft size={17} aria-hidden="true" />
          回到学习首页
        </Link>
        {!isPaper ? (
          <Link
            to={`/practice?subject=${firstSubjectId ?? ''}&mode=${isRecite ? 'recite' : 'practice'}`}
            className="btn btn-primary"
          >
            {isRecite ? '再背一轮' : '再来一组'}
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </div>
  );
}
