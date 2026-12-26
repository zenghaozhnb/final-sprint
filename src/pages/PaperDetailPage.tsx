import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronDown,
  CircleAlert,
  Clock3,
  FileText,
  Pencil,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useBankData } from '../hooks/useBankData';
import { deletePaper, deleteSession, renamePaper, startPaperSession } from '../db/repository';
import { formatAnswer, QUESTION_TYPE_LABEL } from '../lib/grading';
import { formatDateTime, percent } from '../lib/format';
import type { Paper, StudySession } from '../types';
import { ConfirmDialog, EmptyState, Modal, PageLoading } from '../components/ui';
import { useToast } from '../components/Toast';

function sessionSummary(session: StudySession) {
  const answers = Object.values(session.answers).filter((answer) => Boolean(answer.result));
  const correct = answers.filter((answer) => answer.result === 'correct').length;
  return { correct, total: answers.length, accuracy: answers.length > 0 ? correct / answers.length : null };
}

export function PaperDetailPage() {
  const { paperId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const data = useBankData();
  const navigate = useNavigate();
  const toast = useToast();
  const [renameOpen, setRenameOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [startConfirm, setStartConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const autoStartHandled = useRef(false);

  const paper: Paper | undefined = data?.papers.find((candidate) => candidate.id === paperId);
  const startRequested = searchParams.get('start') === '1';
  const activeSessions = data?.sessions.filter((session) => session.status === 'active') ?? [];
  const retakes = (data?.sessions ?? [])
    .filter((session) => session.sourcePaperId === paperId && session.status === 'completed')
    .sort((left, right) => (right.completedAt ?? right.updatedAt) - (left.completedAt ?? left.updatedAt));

  useEffect(() => {
    if (!data || !paper || !startRequested || autoStartHandled.current) return;
    autoStartHandled.current = true;
    setSearchParams({}, { replace: true });
    if (activeSessions.length > 0) setStartConfirm(true);
    else void beginStart();
    // The handler intentionally runs once per arriving "start=1" link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, paper, startRequested]);

  if (!data) return <PageLoading label="正在翻出这张试卷…" />;
  if (!paper) {
    return (
      <div className="page">
        <section className="card">
          <EmptyState
            icon={<CircleAlert size={32} aria-hidden="true" />}
            title="没有找到这张试卷"
            description="它可能已经被删除了。试卷删除后不可恢复，但原题和错题本不受影响。"
            action={
              <Link to="/papers" className="btn btn-primary">
                回到试卷夹
              </Link>
            }
          />
        </section>
      </div>
    );
  }

  async function beginStart() {
    if (!paper || busy) return;
    setBusy(true);
    try {
      for (const active of activeSessions) {
        await deleteSession(active.id);
      }
      const session = await startPaperSession(paper.id);
      setStartConfirm(false);
      navigate(`/practice/session/${session.id}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能开始重做，请稍后再试。', 'error');
    } finally {
      setBusy(false);
    }
  }

  function requestStart() {
    if (activeSessions.length > 0) setStartConfirm(true);
    else void beginStart();
  }

  async function saveRename() {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      toast('试卷名称不能为空。', 'error');
      return;
    }
    setBusy(true);
    try {
      await renamePaper(paper!.id, trimmed);
      setRenameOpen(false);
      toast('试卷名称已更新。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '改名字没有成功，请再试一次。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (busy) return;
    setBusy(true);
    try {
      await deletePaper(paper!.id);
      toast('试卷已删除。原题和错题记录不受影响。', 'success');
      navigate('/papers');
    } catch {
      toast('删除没有成功，请再试一次。', 'error');
      setBusy(false);
    }
  }

  function printPaper() {
    window.open(`#/print/paper/${paper!.id}`, '_blank', 'noopener');
  }

  return (
    <div className="page paper-detail-page">
      <div className="detail-topline">
        <Link to="/papers" className="text-link-back">
          <ArrowLeft size={16} aria-hidden="true" />
          回到试卷夹
        </Link>
        <span>更新于 {formatDateTime(paper.updatedAt)}</span>
      </div>

      <section className="card paper-sheet-hero">
        <div className="paper-sheet-hero-copy">
          <div className="eyebrow">WRONG-PAPER · SNAPSHOT</div>
          <h1>{paper.title}</h1>
          <div className="paper-sheet-meta">
            <span className="pill pill-honey">{paper.source === 'uncertain' ? '错题 + 不确定题' : '错题重组卷'}</span>
            {paper.subjectNames && paper.subjectNames.length > 0 ? (
              <span className="pill pill-plain">{paper.subjectNames.join('、')}</span>
            ) : null}
            <span className="pill pill-plain">{paper.items.length} 道题</span>
            <span className="pill pill-plain">生成于 {formatDateTime(paper.createdAt)}</span>
          </div>
          <p className="paper-sheet-lead">
            这沓卷子是一份快照：之后编辑或删除原题，不会改变这里看到的题面和答案。但当你重做时，每一道题的成绩仍会写回原题的累计错误次数和订正状态。
          </p>
          <div className="paper-sheet-actions">
            <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={requestStart}>
              <Play size={18} fill="currentColor" aria-hidden="true" />
              重做这张卷
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={printPaper}>
              <Printer size={18} aria-hidden="true" />
              打印 / 存为 PDF
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-lg"
              onClick={() => {
                setTitleDraft(paper.title);
                setRenameOpen(true);
              }}
            >
              <Pencil size={17} aria-hidden="true" />
              改名
            </button>
            <button type="button" className="btn btn-ghost-danger btn-lg" onClick={() => setDeleteOpen(true)}>
              <Trash2 size={17} aria-hidden="true" />
              删除试卷
            </button>
          </div>
        </div>
        <div className="paper-sheet-stamp" aria-hidden="true">
          <span>错题重组卷</span>
          <strong>{String(paper.items.length).padStart(2, '0')}</strong>
          <small>QUESTIONS</small>
        </div>
      </section>

      <div className="paper-detail-grid">
        <div className="paper-detail-main">
          <div className="section-heading">
            <div>
              <div className="eyebrow">QUESTIONS</div>
              <h2>卷面题目</h2>
            </div>
            <span>点击题目，展开答案与解析</span>
          </div>
          <div className="paper-question-list">
            {paper.items.map((item, index) => {
              const snapshot = item.snapshot;
              return (
                <details key={item.id} className="card paper-question">
                  <summary>
                    <span className="paper-question-number">{String(index + 1).padStart(2, '0')}</span>
                    <div className="paper-question-summary">
                      <div className="paper-question-meta">
                        <span className={`pill pill-type pill-${snapshot.type}`}>{QUESTION_TYPE_LABEL[snapshot.type]}</span>
                        <span className="pill pill-plain">{snapshot.subjectName}</span>
                        {snapshot.chapterName ? <span className="pill pill-plain">{snapshot.chapterName}</span> : null}
                      </div>
                      <h3>{snapshot.stem || '（图片题）'}</h3>
                    </div>
                    <ChevronDown className="paper-question-chevron" size={19} aria-hidden="true" />
                  </summary>
                  <div className="paper-question-body">
                    {snapshot.images && snapshot.images.length > 0 ? (
                      <div className="paper-question-images">
                        {snapshot.images.map((image, imageIndex) => (
                          <img key={`${item.id}-image-${imageIndex}`} src={image} alt={`题目配图 ${imageIndex + 1}`} />
                        ))}
                      </div>
                    ) : null}
                    {snapshot.options.length > 0 ? (
                      <div className="paper-question-options">
                        {snapshot.options.map((option) => (
                          <div key={option.id} className={`paper-option${snapshot.answer.includes(option.id) ? ' is-correct' : ''}`}>
                            <span>{option.id}</span>
                            <p>{option.text}</p>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <div className="paper-question-answer">
                      <small>正确答案</small>
                      <strong>{formatAnswer(snapshot, snapshot.answer) || '—'}</strong>
                    </div>
                    {snapshot.analysis ? (
                      <div className="analysis-box">
                        <span>解析</span>
                        <p>{snapshot.analysis}</p>
                      </div>
                    ) : null}
                  </div>
                </details>
              );
            })}
          </div>
        </div>

        <aside className="paper-detail-side">
          <section className="card paper-retakes">
            <div className="paper-side-head">
              <h2>重做记录</h2>
              <RotateCcw size={17} aria-hidden="true" />
            </div>
            {retakes.length === 0 ? (
              <p className="paper-side-empty">还没有重做过。第一次做完后，这里会记下你的正确率和时间。</p>
            ) : (
              <div className="paper-retake-list">
                {retakes.map((session, index) => {
                  const summary = sessionSummary(session);
                  return (
                    <Link key={session.id} to={`/practice/result/${session.id}`} className="paper-retake-row">
                      <div>
                        <strong>第 {retakes.length - index} 次重做</strong>
                        <span>
                          <Clock3 size={13} aria-hidden="true" />
                          {formatDateTime(session.completedAt ?? session.updatedAt)}
                        </span>
                      </div>
                      <div className="paper-retake-score">
                        <strong>{percent(summary.accuracy)}</strong>
                        <span>
                          {summary.correct} / {summary.total} 题
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
            <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={requestStart}>
              <RotateCcw size={17} aria-hidden="true" />
              再重做一次
            </button>
          </section>
          <section className="card paper-side-note">
            <FileText size={22} aria-hidden="true" />
            <h3>再找一些题进来？</h3>
            <p>这张卷生成后不会自动变化。如果错题本里又有了新的题，可以再去装订一份新的。</p>
            <Link to="/wrong" className="text-link">
              <Plus size={15} aria-hidden="true" />
              从错题本生成新卷
            </Link>
          </section>
        </aside>
      </div>

      <Modal
        open={renameOpen}
        onClose={() => {
          if (!busy) setRenameOpen(false);
        }}
        title="给试卷改个名字"
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setRenameOpen(false)}>
              取消
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !titleDraft.trim()} onClick={() => void saveRename()}>
              保存名称
            </button>
          </>
        }
      >
        <label className="field">
          <span className="field-label">试卷名称</span>
          <input
            type="text"
            value={titleDraft}
            onChange={(event) => setTitleDraft(event.target.value)}
            maxLength={60}
            autoFocus
            onKeyDown={(event) => {
              if (event.key === 'Enter') void saveRename();
            }}
          />
        </label>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        title="要删除这张试卷吗？"
        description={
          <>
            删除的是「<strong>{paper.title}</strong>」这张卷子和它的题面快照。原题、错题次数、订正状态和已有的作答记录都会保留，但这份试卷本身无法恢复。
          </>
        }
        confirmLabel="删除试卷"
        busy={busy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteOpen(false)}
      />

      <ConfirmDialog
        open={startConfirm}
        title="替换还没有做完的那一组吗？"
        description="第一版同一时间只保留一组进行中的练习。开始重做这张卷，会结束当前未完成的练习（已提交的作答记录会保留）。"
        confirmLabel="替换并开始重做"
        tone="primary"
        busy={busy}
        onConfirm={() => void beginStart()}
        onCancel={() => setStartConfirm(false)}
      />
    </div>
  );
}
