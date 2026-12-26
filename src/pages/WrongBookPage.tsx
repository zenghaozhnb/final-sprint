import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Clock3,
  Download,
  FilePlus2,
  Flag,
  Printer,
  Search,
  Shuffle,
} from 'lucide-react';
import { useBankData, liveQuestions } from '../hooks/useBankData';
import { createPaperFromWrong, setQuestionUncertain } from '../db/repository';
import { selectWrongQuestions } from '../lib/selection';
import { formatAnswer, QUESTION_TYPE_LABEL } from '../lib/grading';
import { formatDate, formatDateTime } from '../lib/format';
import { buildWrongBookWorkbook, wrongBookFileName } from '../lib/export/excel';
import type { Question } from '../types';
import { EmptyState, Modal, PageHeader, PageLoading, Switch } from '../components/ui';
import { useToast } from '../components/Toast';

type Scope = 'wrong' | 'wrongUncertain';
type StatusFilter = 'all' | 'pending' | 'corrected';

export function WrongBookPage() {
  const data = useBankData();
  const toast = useToast();
  const navigate = useNavigate();
  const [scope, setScope] = useState<Scope>('wrong');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [subjectId, setSubjectId] = useState('all');
  const [chapterId, setChapterId] = useState('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [generateOpen, setGenerateOpen] = useState(false);
  const [paperTitle, setPaperTitle] = useState(`错题重组卷 · ${formatDate(Date.now())}`);
  const [shuffle, setShuffle] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [flagging, setFlagging] = useState<string | null>(null);

  const live = useMemo(() => liveQuestions(data?.questions ?? []), [data?.questions]);
  const allWrong = useMemo(() => live.filter((question) => question.wrongCount > 0), [live]);
  const pendingCount = allWrong.filter((question) => question.wrongStatus === 'pending').length;
  const correctedCount = allWrong.filter((question) => question.wrongStatus === 'corrected').length;
  const uncertainCount = live.filter((question) => question.uncertain).length;
  const maxWrong = Math.max(1, ...allWrong.map((question) => question.wrongCount));

  const subjectChapters = useMemo(
    () => (data?.chapters ?? []).filter((chapter) => subjectId === 'all' || chapter.subjectId === subjectId),
    [data?.chapters, subjectId],
  );
  const subjectMap = useMemo(() => new Map((data?.subjects ?? []).map((subject) => [subject.id, subject])), [data?.subjects]);
  const chapterMap = useMemo(() => new Map((data?.chapters ?? []).map((chapter) => [chapter.id, chapter.name])), [data?.chapters]);

  const selectedPool = useMemo(() => {
    if (!data) return [];
    return selectWrongQuestions(data.questions, {
      scope,
      status,
      subjectId: subjectId === 'all' ? null : subjectId,
      chapterIds: chapterId === 'all' ? undefined : [chapterId],
    });
  }, [data, scope, status, subjectId, chapterId]);

  const visiblePool = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return selectedPool;
    return selectedPool.filter((question) =>
      [question.stem, question.analysis ?? '', ...question.options.map((option) => option.text)]
        .join('\n')
        .toLowerCase()
        .includes(keyword),
    );
  }, [selectedPool, search]);

  if (!data) return <PageLoading label="正在翻开错题本…" />;

  const filtersActive = scope !== 'wrong' || status !== 'all' || subjectId !== 'all' || chapterId !== 'all' || search.trim() !== '';
  const wrongStatusPill = (question: Question) =>
    question.wrongStatus === 'corrected' ? (
      <span className="pill pill-corrected">
        <CheckCircle2 size={13} aria-hidden="true" />
        已订正
      </span>
    ) : (
      <span className="pill pill-pending">
        <Clock3 size={13} aria-hidden="true" />
        待订正
      </span>
    );

  function clearFilters() {
    setScope('wrong');
    setStatus('all');
    setSubjectId('all');
    setChapterId('all');
    setSearch('');
  }

  function toggleExpanded(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function exportExcel() {
    if (visiblePool.length === 0) {
      toast('当前筛选下没有可导出的题目。', 'info');
      return;
    }
    try {
      const workbook = buildWrongBookWorkbook({
        questions: visiblePool,
        attempts: data!.attempts,
        subjects: data!.subjects,
        chapters: data!.chapters,
      });
      XLSX.writeFile(workbook, wrongBookFileName());
      toast(`已导出 ${visiblePool.length} 道错题到 Excel。`, 'success');
    } catch {
      toast('导出没有成功，请稍后再试一次。', 'error');
    }
  }

  function printBook() {
    if (visiblePool.length === 0) {
      toast('当前筛选下没有可打印的题目。', 'info');
      return;
    }
    const params = new URLSearchParams({
      scope,
      status,
      subject: subjectId,
      chapter: chapterId,
      search: search.trim(),
    });
    window.open(`#/print/wrong?${params.toString()}`, '_blank', 'noopener');
  }

  function openGenerate() {
    setPaperTitle(`错题重组卷 · ${formatDate(Date.now())}`);
    setShuffle(true);
    setGenerateOpen(true);
  }

  async function generatePaper() {
    if (visiblePool.length === 0 || generating) return;
    setGenerating(true);
    try {
      const paper = await createPaperFromWrong({
        scope,
        status,
        subjectId: subjectId === 'all' ? null : subjectId,
        chapterIds: chapterId === 'all' ? undefined : [chapterId],
        questionIds: visiblePool.map((question) => question.id),
        shuffle,
        title: paperTitle.trim() || undefined,
      });
      setGenerateOpen(false);
      toast(`装订好了，共 ${paper.items.length} 道题。`, 'success');
      navigate(`/papers/${paper.id}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : '没能生成试卷，请稍后再试。', 'error');
    } finally {
      setGenerating(false);
    }
  }

  async function toggleUncertain(question: Question) {
    if (flagging) return;
    setFlagging(question.id);
    try {
      await setQuestionUncertain(question.id, !question.uncertain);
      toast(question.uncertain ? '已取消「不确定」标记。' : '已标记为「不确定」，重组卷时可以选择带上它。', 'success');
    } catch {
      toast('标记没有保存，请再试一次。', 'error');
    } finally {
      setFlagging(null);
    }
  }

  return (
    <div className="page wrong-page">
      <PageHeader
        eyebrow="WRONG BOOK"
        title={
          <>
            错题不是污点，
            <br />
            是下一次得分的路线。
          </>
        }
        description="每一次答错或部分正确都会留下记录。订正了它也不会消失，错误次数会一直累计，方便你看见自己真正卡在哪里。"
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={exportExcel} disabled={visiblePool.length === 0}>
              <Download size={17} aria-hidden="true" />
              导出 Excel
            </button>
            <button type="button" className="btn btn-secondary" onClick={printBook} disabled={visiblePool.length === 0}>
              <Printer size={17} aria-hidden="true" />
              打印 / PDF
            </button>
            <button type="button" className="btn btn-primary" onClick={openGenerate} disabled={visiblePool.length === 0}>
              <FilePlus2 size={17} aria-hidden="true" />
              重组一份错题卷
            </button>
          </>
        }
      />

      <section className="wrong-overview">
        <div className="wrong-overview-main card">
          <div>
            <span className="eyebrow">YOUR WRONG BOOK</span>
            <h2>
              共 <strong>{allWrong.length}</strong> 道错题
            </h2>
            <p>其中 {pendingCount} 道待订正，{correctedCount} 道已经订正。另有 {uncertainCount} 道题被你标记为「不确定」。</p>
          </div>
          <div className="wrong-overview-blocks" aria-hidden="true">
            <span className="wb-block wb-block-1" />
            <span className="wb-block wb-block-2" />
            <span className="wb-block wb-block-3" />
            <span className="wb-block wb-block-4" />
          </div>
        </div>
        {allWrong.length > 0 ? (
          <div className="wrong-overview-side">
            <div className="card wrong-side-card">
              <span>待订正</span>
              <strong>{pendingCount}</strong>
              <small>下一次真正答对后转为已订正</small>
            </div>
            <div className="card wrong-side-card wrong-side-corrected">
              <span>已订正</span>
              <strong>{correctedCount}</strong>
              <small>仍留在错题本，重组卷默认可带上</small>
            </div>
          </div>
        ) : null}
      </section>

      {allWrong.length === 0 && uncertainCount === 0 ? (
        <section className="card">
          <EmptyState
            icon={<CheckCircle2 size={34} aria-hidden="true" />}
            title="错题本还是空的"
            description="这很正常——要么你还没开始练，要么你全都答对了。去练习一组，答错和部分正确的题会自动来到这里。"
            action={
              <div className="empty-actions">
                <Link to="/practice" className="btn btn-primary">
                  开始练习
                </Link>
                <Link to="/import" className="btn btn-secondary">
                  先导入题库
                </Link>
              </div>
            }
          />
        </section>
      ) : (
        <>
          <section className="card wrong-filters" aria-label="筛选错题">
            <div className="wrong-filter-segment" role="group" aria-label="题目范围">
              <button
                type="button"
                className={scope === 'wrong' ? 'is-active' : ''}
                onClick={() => {
                  setScope('wrong');
                  setChapterId('all');
                }}
              >
                只看错题
              </button>
              <button
                type="button"
                className={scope === 'wrongUncertain' ? 'is-active' : ''}
                onClick={() => setScope('wrongUncertain')}
              >
                错题 + 不确定题
              </button>
            </div>
            <div className="wrong-filter-row">
              <label className="search-field wrong-search">
                <Search size={17} aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="搜索题干、选项或解析…"
                  aria-label="搜索错题"
                />
              </label>
              <label className="select-field">
                <span>科目</span>
                <select
                  value={subjectId}
                  onChange={(event) => {
                    setSubjectId(event.target.value);
                    setChapterId('all');
                  }}
                  aria-label="按科目筛选"
                >
                  <option value="all">全部科目</option>
                  {data.subjects.map((subject) => (
                    <option key={subject.id} value={subject.id}>
                      {subject.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="select-field">
                <span>章节</span>
                <select value={chapterId} onChange={(event) => setChapterId(event.target.value)} aria-label="按章节筛选">
                  <option value="all">全部章节</option>
                  {subjectChapters.map((chapter) => (
                    <option key={chapter.id} value={chapter.id}>
                      {chapter.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="select-field">
                <span>订正状态</span>
                <select value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)} aria-label="按订正状态筛选">
                  <option value="all">全部状态</option>
                  <option value="pending">仅待订正</option>
                  <option value="corrected">仅已订正</option>
                </select>
              </label>
              {filtersActive ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
                  清除筛选
                </button>
              ) : null}
            </div>
            <div className="wrong-filter-foot">
              <span>
                当前找到 <strong>{visiblePool.length}</strong> 道题
                {search.trim() ? `（从 ${selectedPool.length} 道中搜索）` : ''}
              </span>
              <span className="wrong-filter-hint">已完全掌握的题仍会保留在错题本中，不参与这里的隐藏。</span>
            </div>
          </section>

          {visiblePool.length === 0 ? (
            <section className="card">
              <EmptyState
                icon={<CircleAlert size={32} aria-hidden="true" />}
                title="这个筛选下没有题"
                description={
                  scope === 'wrongUncertain' && status !== 'all'
                    ? '订正状态只对错题生效；只有「不确定」标记、从未答错的题，需要把状态改为「全部状态」才会出现。'
                    : '试试放宽科目、章节或订正状态，或者清除关键词再找一次。'
                }
                action={
                  <button type="button" className="btn btn-secondary" onClick={clearFilters}>
                    清除筛选
                  </button>
                }
              />
            </section>
          ) : (
            <section className="wrong-list" aria-label="错题列表">
              {visiblePool.map((question, index) => {
                const isOpen = expanded.has(question.id);
                const subject = subjectMap.get(question.subjectId);
                const chapterName = question.chapterId ? chapterMap.get(question.chapterId) : null;
                const frequencyWidth = Math.max(8, Math.round((question.wrongCount / maxWrong) * 100));
                const onlyUncertain = question.wrongCount === 0;
                return (
                  <article key={question.id} className={`card wrong-card${question.wrongStatus === 'pending' && question.wrongCount > 0 ? ' is-pending' : ''}`}>
                    <div className="wrong-card-top">
                      <div className="wrong-card-index">
                        <span>{String(index + 1).padStart(2, '0')}</span>
                        <small>错题序号</small>
                      </div>
                      <div className="wrong-card-main">
                        <div className="wrong-card-meta">
                          <span className="pill pill-subject">
                            <i style={{ background: subject?.color ?? 'var(--pine)' }} aria-hidden="true" />
                            {subject?.name ?? '未命名科目'}
                          </span>
                          <span className="pill pill-plain">{chapterName ?? '未分章'}</span>
                          <span className={`pill pill-type pill-${question.type}`}>{QUESTION_TYPE_LABEL[question.type]}</span>
                          {question.wrongCount > 0 ? wrongStatusPill(question) : <span className="pill pill-uncertain"><Flag size={13} aria-hidden="true" />仅标记不确定</span>}
                          {question.mastered ? (
                            <span className="pill pill-mastered">
                              <CheckCircle2 size={13} aria-hidden="true" />
                              已完全掌握
                            </span>
                          ) : null}
                          {question.uncertain ? (
                            <span className="pill pill-uncertain">
                              <Flag size={13} aria-hidden="true" />
                              不确定
                            </span>
                          ) : null}
                        </div>
                        <h2 className="wrong-card-stem">{question.stem || '（图片题）'}</h2>
                        {question.images && question.images.length > 0 ? (
                          <div className="wrong-card-images">
                            {question.images.map((image, imageIndex) => (
                              <img key={`${question.id}-wrong-image-${imageIndex}`} src={image} alt={`题目配图 ${imageIndex + 1}`} />
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="wrong-card-side">
                        <div className="wrong-frequency">
                          <div className="wrong-frequency-number">
                            <strong>{question.wrongCount}</strong>
                            <span>次错误</span>
                          </div>
                          <div className="wrong-frequency-bar" aria-hidden="true">
                            <span style={{ width: `${onlyUncertain ? 0 : frequencyWidth}%` }} />
                          </div>
                          <small>{question.lastWrongAt ? `最近：${formatDateTime(question.lastWrongAt)}` : '还没有错误记录'}</small>
                        </div>
                        <div className="wrong-card-actions">
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleExpanded(question.id)} aria-expanded={isOpen}>
                            {isOpen ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                            {isOpen ? '收起答案' : '查看答案'}
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${question.uncertain ? 'btn-honey-soft' : 'btn-secondary'}`}
                            disabled={flagging === question.id}
                            onClick={() => void toggleUncertain(question)}
                            aria-pressed={question.uncertain}
                          >
                            <Flag size={15} aria-hidden="true" />
                            {question.uncertain ? '取消不确定' : '标记不确定'}
                          </button>
                        </div>
                      </div>
                    </div>
                    {isOpen ? (
                      <div className="wrong-card-detail">
                        <div className="wrong-detail-options">
                          {question.options.map((option) => (
                            <div key={option.id} className={`wrong-option${question.answer.includes(option.id) ? ' is-correct' : ''}`}>
                              <span>{option.id}</span>
                              <p>{option.text}</p>
                            </div>
                          ))}
                        </div>
                        <div className="wrong-detail-answers">
                          <div>
                            <small>正确答案</small>
                            <strong>{formatAnswer(question, question.answer) || '—'}</strong>
                          </div>
                          {question.wrongCount > 0 ? (
                            <div>
                              <small>最近一次错误答案</small>
                              <strong className="is-bad">{question.lastWrongAnswer || '—'}</strong>
                            </div>
                          ) : null}
                        </div>
                        {question.analysis ? (
                          <div className="analysis-box">
                            <span>解析</span>
                            <p>{question.analysis}</p>
                          </div>
                        ) : null}
                        <div className="wrong-detail-foot">
                          <span>
                            首次答错：{question.firstWrongAt ? formatDateTime(question.firstWrongAt) : '—'} · 最近答错：
                            {question.lastWrongAt ? formatDateTime(question.lastWrongAt) : '—'}
                          </span>
                          <div className="wrong-detail-links">
                            <Link to={`/bank?subject=${question.subjectId}`} className="text-link">
                              在题库中查看 / 编辑
                            </Link>
                            <Link to={`/practice?subject=${question.subjectId}&mode=practice`} className="text-link">
                              去练这个科目
                            </Link>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </section>
          )}
        </>
      )}

      <Modal
        open={generateOpen}
        onClose={() => {
          if (!generating) setGenerateOpen(false);
        }}
        title="装订一份新的错题卷"
        description="题目内容是此刻的快照；以后修改原题不会改变这张卷的题面。重新作答仍会更新这些题的错误次数和订正状态。"
        size="md"
        footer={
          <>
            <button type="button" className="btn btn-ghost" disabled={generating} onClick={() => setGenerateOpen(false)}>
              先不生成
            </button>
            <button type="button" className="btn btn-primary" disabled={generating || visiblePool.length === 0} onClick={() => void generatePaper()}>
              <FilePlus2 size={17} aria-hidden="true" />
              {generating ? '正在装订…' : `生成 ${visiblePool.length} 道题的试卷`}
            </button>
          </>
        }
      >
        <div className="generate-paper-form">
          <label className="field">
            <span className="field-label">试卷名称</span>
            <input
              type="text"
              value={paperTitle}
              onChange={(event) => setPaperTitle(event.target.value)}
              maxLength={60}
              placeholder="给这张卷起个名字"
              autoFocus
            />
          </label>
          <div className="generate-summary">
            <div>
              <span>题目范围</span>
              <strong>{scope === 'wrong' ? '错题' : '错题 + 不确定题'}</strong>
            </div>
            <div>
              <span>筛选条件</span>
              <strong>
                {subjectId === 'all' ? '全部科目' : (subjectMap.get(subjectId)?.name ?? '指定科目')} ·{' '}
                {status === 'all' ? '全部状态' : status === 'pending' ? '仅待订正' : '仅已订正'}
                {search.trim() ? ' · 含搜索关键词' : ''}
              </strong>
            </div>
            <div>
              <span>本次题量</span>
              <strong>{visiblePool.length} 道</strong>
            </div>
            <div>
              <span>其中已完全掌握</span>
              <strong>{visiblePool.filter((question) => question.mastered).length} 道</strong>
            </div>
          </div>
          <Switch checked={shuffle} onChange={setShuffle} label="打乱题目顺序" hint="取消打乱时，按当前列表顺序（优先高频错题）出题。" />
          <div className="inline-note">
            <Shuffle size={16} aria-hidden="true" />
            已完全掌握的题不会被移出错题卷——掌握只影响新的顺序练习和背题模式。
          </div>
          <p className="modal-footnote">生成后可以在试卷详情里改名、打印或开始重做；试卷也可以随时删除。</p>
        </div>
      </Modal>
    </div>
  );
}
