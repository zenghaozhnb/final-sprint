import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Flag,
  Image as ImageIcon,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useBankData, liveQuestions, chapterMapOf } from '../hooks/useBankData';
import type { Question, QuestionType, Subject } from '../types';
import {
  deleteSubject,
  loadSampleBank,
  setQuestionMastered,
  setQuestionUncertain,
  softDeleteQuestion,
  updateQuestion,
  updateSubject,
} from '../db/repository';
import { formatAnswer, isQuestionGradable, QUESTION_TYPE_LABEL } from '../lib/grading';
import { formatDate, formatDateTime, percent } from '../lib/format';
import { computeSubjectStats } from '../lib/stats';
import {
  answersForSave,
  emptyQuestionForm,
  QuestionForm,
  validateQuestionForm,
  type QuestionFormValue,
} from '../components/QuestionForm';
import { ConfirmDialog, EmptyState, Modal, PageHeader, PageLoading, ProgressBar } from '../components/ui';
import { useToast } from '../components/Toast';

const SUBJECT_COLORS = ['#147d67', '#2f6f9f', '#b86b2d', '#8b5ca8', '#3f7d4e', '#b34d62', '#596773', '#b58a25'];

function formFromQuestion(question: Question): QuestionFormValue {
  return {
    type: question.type,
    stem: question.stem,
    options:
      question.type === 'judge' && question.options.length !== 2
        ? [
            { id: 'A', text: '正确' },
            { id: 'B', text: '错误' },
          ]
        : question.options.map((option) => ({ ...option })),
    answer: question.type === 'blank' ? [question.answer.join('|')] : [...question.answer],
    analysis: question.analysis ?? '',
    images: [...(question.images ?? [])],
  };
}

export function QuestionBankPage() {
  const data = useBankData();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [chapterFilter, setChapterFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editing, setEditing] = useState<Question | null>(null);
  const [editForm, setEditForm] = useState<QuestionFormValue>(emptyQuestionForm());
  const [editChapterId, setEditChapterId] = useState('none');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [subjectName, setSubjectName] = useState('');
  const [subjectColor, setSubjectColor] = useState(SUBJECT_COLORS[0]);
  const [subjectSaving, setSubjectSaving] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);

  const requestedSubjectId = searchParams.get('subject');
  const subjects = data?.subjects ?? [];
  const activeSubject = subjects.find((subject) => subject.id === requestedSubjectId) ?? subjects[0] ?? null;
  const activeSubjectId = activeSubject?.id ?? '';
  const chapters = (data?.chapters ?? [])
    .filter((chapter) => chapter.subjectId === activeSubjectId)
    .sort((left, right) => left.order - right.order);
  const chapterMap = chapterMapOf(data?.chapters ?? []);

  useEffect(() => {
    setChapterFilter('all');
    setStatusFilter('all');
    setSearch('');
  }, [activeSubjectId]);

  const allLive = useMemo(() => liveQuestions(data?.questions ?? []), [data?.questions]);
  const subjectQuestions = useMemo(
    () => allLive.filter((question) => question.subjectId === activeSubjectId),
    [allLive, activeSubjectId],
  );

  const filteredQuestions = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return subjectQuestions.filter((question) => {
      if (chapterFilter === 'none' && question.chapterId !== null) return false;
      if (chapterFilter !== 'all' && chapterFilter !== 'none' && question.chapterId !== chapterFilter) return false;
      if (statusFilter === 'pending' && question.wrongStatus !== 'pending') return false;
      if (statusFilter === 'corrected' && question.wrongStatus !== 'corrected') return false;
      if (statusFilter === 'mastered' && !question.mastered) return false;
      if (statusFilter === 'uncertain' && !question.uncertain) return false;
      if (statusFilter === 'incomplete' && isQuestionGradable(question)) return false;
      if (keyword) {
        const haystack = [question.stem, question.analysis ?? '', ...question.options.map((option) => option.text)]
          .join('\n')
          .toLowerCase();
        if (!haystack.includes(keyword)) return false;
      }
      return true;
    });
  }, [subjectQuestions, chapterFilter, statusFilter, search]);

  const hasNoneChapter = subjectQuestions.some((question) => !question.chapterId);
  const editValidation = validateQuestionForm(editForm);
  const filtersActive = search.trim() !== '' || chapterFilter !== 'all' || statusFilter !== 'all';

  function chooseSubject(id: string) {
    const next = new URLSearchParams(searchParams);
    next.set('subject', id);
    setSearchParams(next, { replace: true });
  }

  function openEdit(question: Question) {
    setEditing(question);
    setEditForm(formFromQuestion(question));
    setEditChapterId(question.chapterId ?? 'none');
  }

  async function saveEdit() {
    if (!editing || editValidation.errors.length > 0) return;
    setSaving(true);
    try {
      const type: QuestionType = editForm.type;
      const cleanOptions =
        type === 'blank'
          ? []
          : type === 'judge'
            ? [
                { id: 'A', text: '正确' },
                { id: 'B', text: '错误' },
              ]
            : editForm.options.map((option) => ({ id: option.id.toUpperCase(), text: option.text.trim() }));
      await updateQuestion(editing.id, {
        chapterId: editChapterId === 'none' ? null : editChapterId,
        type,
        stem: editForm.stem.trim(),
        options: cleanOptions,
        answer: answersForSave(editForm),
        analysis: editForm.analysis.trim(),
        images: editForm.images,
      });
      setEditing(null);
      toast('题目已更新，原有作答和错误次数都保留。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败，请稍后再试。', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await softDeleteQuestion(deleting.id);
      setDeleting(null);
      toast('题目已删除。历史作答仍保留在备份里，试卷快照不受影响。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败。', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function toggleMastered(question: Question) {
    try {
      await setQuestionMastered(question.id, !question.mastered);
      toast(
        !question.mastered
          ? '已标记为完全掌握，新的顺序练习和背题会默认跳过它。'
          : '已取消完全掌握标记，它会重新出现在练习中。',
        'success',
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败。', 'error');
    }
  }

  async function toggleUncertain(question: Question) {
    try {
      await setQuestionUncertain(question.id, !question.uncertain);
      toast(!question.uncertain ? '已标记为「不确定」，可以一起编进重组卷。' : '已取消不确定标记。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败。', 'error');
    }
  }

  function openSubjectEdit() {
    if (!activeSubject) return;
    setEditingSubject(activeSubject);
    setSubjectName(activeSubject.name);
    setSubjectColor(activeSubject.color || SUBJECT_COLORS[0]);
  }

  async function saveSubject() {
    if (!editingSubject) return;
    if (!subjectName.trim()) {
      toast('科目名称不能为空。', 'error');
      return;
    }
    setSubjectSaving(true);
    try {
      await updateSubject(editingSubject.id, { name: subjectName.trim(), color: subjectColor });
      setEditingSubject(null);
      toast('科目信息已更新。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败。', 'error');
    } finally {
      setSubjectSaving(false);
    }
  }

  async function handleDeleteSubject() {
    if (!editingSubject) return;
    setSubjectSaving(true);
    try {
      await deleteSubject(editingSubject.id);
      setEditingSubject(null);
      toast('空科目已删除。', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败。', 'error');
    } finally {
      setSubjectSaving(false);
    }
  }

  async function addSample() {
    setSampleBusy(true);
    try {
      const subjectId = await loadSampleBank();
      toast('示例题库已载入。', 'success');
      navigate(`/bank?subject=${subjectId}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : '示例载入失败。', 'error');
    } finally {
      setSampleBusy(false);
    }
  }

  if (!data) return <PageLoading />;

  if (subjects.length === 0 || !activeSubject) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="MY QUESTION BANK"
          title="我的题库"
          description="这里收着你的每一道题，以及它们一路走来的作答记录。"
        />
        <div className="card bank-empty-card">
          <EmptyState
            icon={<BookOpen size={34} aria-hidden="true" />}
            title="题库还是空的"
            description="导入一份老师发的题库，或者先载入 16 道示例题，看看整个流程是怎么走的。"
            action={
              <>
                <Link to="/import" className="btn btn-primary">
                  <Upload size={18} aria-hidden="true" />
                  导入题目
                </Link>
                <button type="button" className="btn btn-secondary" disabled={sampleBusy} onClick={addSample}>
                  <Sparkles size={17} aria-hidden="true" />
                  {sampleBusy ? '载入中…' : '载入示例题库'}
                </button>
              </>
            }
          />
        </div>
      </div>
    );
  }

  const subjectStat = computeSubjectStats([activeSubject], data.questions, data.attempts, data.reciteEvents)[0];
  const subjectPending = subjectStat?.pendingWrong ?? 0;
  const chaptersCount = chapters.length;
  const currentProgress = subjectStat ? Math.round((subjectStat.progress ?? 0) * 100) : 0;

  return (
    <div className="page question-bank-page">
      <PageHeader
        eyebrow="MY QUESTION BANK"
        title="我的题库"
        description="改题、分章节、标记不确定。这里是你所有复习资料的大本营。"
        actions={
          <>
            {subjectQuestions.some((question) => isQuestionGradable(question)) ? (
              <Link to={`/practice?subject=${activeSubject.id}`} className="btn btn-secondary">
                <Play size={17} aria-hidden="true" />
                去练习
              </Link>
            ) : null}
            <Link to="/import" className="btn btn-primary">
              <Upload size={18} aria-hidden="true" />
              导入题目
            </Link>
          </>
        }
      />

      <div className="bank-layout">
        <aside className="bank-subjects card" aria-label="科目列表">
          <div className="bank-subjects-head">
            <span>科目</span>
            <button type="button" className="icon-button icon-button-quiet" aria-label="编辑当前科目" onClick={openSubjectEdit}>
              <Pencil size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="bank-subject-list">
            {subjects.map((subject) => {
              const count = allLive.filter((question) => question.subjectId === subject.id).length;
              const active = subject.id === activeSubjectId;
              return (
                <button
                  key={subject.id}
                  type="button"
                  className={`bank-subject${active ? ' is-active' : ''}`}
                  style={{ '--subject-color': subject.color || '#147d67' } as CSSProperties}
                  aria-pressed={active}
                  onClick={() => chooseSubject(subject.id)}
                >
                  <span className="subject-mark subject-mark-sm" aria-hidden="true">
                    {subject.name.slice(0, 1)}
                  </span>
                  <span className="bank-subject-copy">
                    <strong>{subject.name}</strong>
                    <small>{count} 道题</small>
                  </span>
                </button>
              );
            })}
          </div>
          <Link to="/import" className="bank-add-subject">
            <Plus size={16} aria-hidden="true" />
            导入新科目
          </Link>
        </aside>

        <div className="bank-main">
          <section className="card bank-subject-summary" style={{ '--subject-color': activeSubject.color || '#147d67' } as CSSProperties}>
            <div className="bank-subject-summary-top">
              <div>
                <div className="eyebrow">当前科目</div>
                <h2>{activeSubject.name}</h2>
                <p>
                  {subjectQuestions.length} 道题 · {chaptersCount} 个章节 · {subjectStat?.reviewedQuestions ?? 0} 道已复习
                </p>
              </div>
              <div className="bank-summary-progress">
                <span>复习进度</span>
                <strong>{percent(subjectStat?.progress ?? null)}</strong>
              </div>
            </div>
            <ProgressBar value={currentProgress} label={`${activeSubject.name} 复习进度`} height={9} />
            <div className="bank-summary-chips">
              <span>
                <strong>{subjectQuestions.length}</strong> 全部题目
              </span>
              <span>
                <strong>{subjectStat?.masteredCount ?? 0}</strong> 已完全掌握
              </span>
              <span>
                <strong>{percent(subjectStat?.accuracy ?? null)}</strong> 累计正确率
              </span>
              <span className={subjectPending > 0 ? 'is-warning' : ''}>
                <strong>{subjectPending}</strong> 待订正错题
              </span>
            </div>
          </section>

          <section className="card bank-list-card">
            <div className="bank-toolbar">
              <label className="search-field">
                <Search size={18} aria-hidden="true" />
                <span className="sr-only">搜索题目</span>
                <input
                  type="search"
                  value={search}
                  placeholder="搜索题干、选项或解析…"
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <label className="select-field">
                <span className="sr-only">筛选章节</span>
                <select value={chapterFilter} onChange={(event) => setChapterFilter(event.target.value)}>
                  <option value="all">全部章节</option>
                  {chapters.map((chapter) => (
                    <option key={chapter.id} value={chapter.id}>
                      {chapter.name}
                    </option>
                  ))}
                  {hasNoneChapter ? <option value="none">未分章</option> : null}
                </select>
              </label>
              <label className="select-field">
                <span className="sr-only">筛选题目状态</span>
                <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option value="all">全部状态</option>
                  <option value="pending">待订正</option>
                  <option value="corrected">已订正</option>
                  <option value="mastered">已完全掌握</option>
                  <option value="uncertain">不确定</option>
                  <option value="incomplete">待补全</option>
                </select>
              </label>
            </div>

            <div className="bank-result-bar">
              <span>
                显示 <strong>{filteredQuestions.length}</strong> / {subjectQuestions.length} 道题
              </span>
              {filtersActive ? (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setSearch('');
                    setChapterFilter('all');
                    setStatusFilter('all');
                  }}
                >
                  清除筛选
                </button>
              ) : null}
            </div>

            {filteredQuestions.length === 0 ? (
              subjectQuestions.length === 0 ? (
                <EmptyState
                  compact
                  icon={<Upload size={28} aria-hidden="true" />}
                  title="这个科目还没有题目"
                  description="导入一份题库到当前科目，或者切换到其他科目看看。"
                  action={
                    <Link to="/import" className="btn btn-primary btn-sm">
                      导入题目
                    </Link>
                  }
                />
              ) : (
                <EmptyState
                  compact
                  icon={<Search size={28} aria-hidden="true" />}
                  title="没有找到符合条件的题目"
                  description="换个关键词，或者清空筛选条件再看看。"
                  action={
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setSearch('');
                        setChapterFilter('all');
                        setStatusFilter('all');
                      }}
                    >
                      清除筛选
                    </button>
                  }
                />
              )
            ) : (
              <div className="bank-question-list">
                {filteredQuestions.map((question, index) => {
                  const gradable = isQuestionGradable(question);
                  const chapterName = question.chapterId ? chapterMap.get(question.chapterId)?.name : null;
                  return (
                    <article key={question.id} className={`bank-question${gradable ? '' : ' is-incomplete'}`}>
                      <div className="bank-question-index" aria-hidden="true">
                        {String(index + 1).padStart(2, '0')}
                      </div>
                      <div className="bank-question-body">
                        <div className="tag-row">
                          <span className={`pill pill-type pill-${question.type}`}>{QUESTION_TYPE_LABEL[question.type]}</span>
                          <span className="pill pill-plain">{chapterName ?? '未分章'}</span>
                          {question.wrongStatus === 'pending' ? <span className="pill pill-red">待订正</span> : null}
                          {question.wrongStatus === 'corrected' ? <span className="pill pill-green">已订正</span> : null}
                          {question.mastered ? <span className="pill pill-pine">已完全掌握</span> : null}
                          {question.uncertain ? <span className="pill pill-honey">不确定</span> : null}
                          {!gradable ? <span className="pill pill-gray">待补全</span> : null}
                        </div>
                        <h3 className="bank-question-stem">{question.stem || '（只有图片的题目）'}</h3>
                        {question.images && question.images.length > 0 ? (
                          <div className="bank-question-images" aria-label={`${question.images.length} 张题目图片`}>
                            {question.images.slice(0, 4).map((image, imageIndex) => (
                              <img key={`${question.id}-img-${imageIndex}`} src={image} alt={`第 ${index + 1} 题的图片 ${imageIndex + 1}`} />
                            ))}
                            {question.images.length > 4 ? (
                              <span className="bank-image-more">
                                <ImageIcon size={15} aria-hidden="true" />+{question.images.length - 4}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {question.options.length > 0 && question.type !== 'judge' ? (
                          <div className="bank-question-options">
                            {question.options.map((option) => (
                              <span key={option.id}>
                                <b>{option.id}</b>
                                {option.text}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {gradable ? (
                          <div className="bank-question-answer">
                            <span>答案</span>
                            {question.type === 'blank' ? question.answer.join(' / ') : formatAnswer(question, question.answer)}
                          </div>
                        ) : (
                          <div className="bank-question-warning">还缺少题干、选项或答案，补全后才会进入练习。</div>
                        )}
                        <div className="bank-question-meta">
                          <span className={question.wrongCount > 0 ? 'is-warning' : ''}>错误 {question.wrongCount} 次</span>
                          {question.lastWrongAt ? <span>最近答错 {formatDate(question.lastWrongAt)}</span> : null}
                          <span>更新于 {formatDateTime(question.updatedAt)}</span>
                        </div>
                      </div>
                      <div className="bank-question-actions">
                        <button
                          type="button"
                          className={`icon-button icon-button-soft${question.mastered ? ' is-on' : ''}`}
                          aria-label={question.mastered ? '取消完全掌握' : '标记完全掌握'}
                          title={question.mastered ? '取消完全掌握' : '标记完全掌握'}
                          aria-pressed={question.mastered}
                          onClick={() => void toggleMastered(question)}
                        >
                          <Award size={17} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={`icon-button icon-button-soft${question.uncertain ? ' is-on-honey' : ''}`}
                          aria-label={question.uncertain ? '取消不确定标记' : '标记不确定'}
                          title={question.uncertain ? '取消不确定标记' : '标记不确定'}
                          aria-pressed={question.uncertain}
                          onClick={() => void toggleUncertain(question)}
                        >
                          <Flag size={17} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="icon-button icon-button-soft"
                          aria-label="编辑题目"
                          title="编辑题目"
                          onClick={() => openEdit(question)}
                        >
                          <Pencil size={17} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="icon-button icon-button-soft icon-button-danger"
                          aria-label="删除题目"
                          title="删除题目"
                          onClick={() => setDeleting(question)}
                        >
                          <Trash2 size={17} aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <Modal
        open={editing !== null}
        onClose={() => {
          if (!saving) setEditing(null);
        }}
        title="编辑题目"
        description="改动只影响题面；已有的作答记录、错误次数和订正状态会保留。"
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => setEditing(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving || editValidation.errors.length > 0}
              onClick={() => void saveEdit()}
            >
              {saving ? '保存中…' : '保存修改'}
            </button>
          </>
        }
      >
        {editing ? (
          <div className="question-edit-body">
            <label className="field">
              <span className="field-label">所属章节</span>
              <select value={editChapterId} onChange={(event) => setEditChapterId(event.target.value)} disabled={saving}>
                <option value="none">未分章</option>
                {chapters.map((chapter) => (
                  <option key={chapter.id} value={chapter.id}>
                    {chapter.name}
                  </option>
                ))}
              </select>
            </label>
            <QuestionForm value={editForm} onChange={setEditForm} disabled={saving} />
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

      <ConfirmDialog
        open={deleting !== null}
        title="删除这道题？"
        description={
          <>
            <p>「{(deleting?.stem ?? '').slice(0, 70)}{(deleting?.stem.length ?? 0) > 70 ? '…' : ''}」会被移出题库，不再出现在练习和统计里。</p>
            <p className="confirm-muted">历史作答会随备份保留；已经生成的试卷仍显示组卷时的题面。</p>
          </>
        }
        confirmLabel="删除题目"
        busy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />

      <Modal
        open={editingSubject !== null}
        onClose={() => {
          if (!subjectSaving) setEditingSubject(null);
        }}
        title="编辑科目"
        description="给科目改个名字，或换一个更好认的颜色。"
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-ghost" disabled={subjectSaving} onClick={() => setEditingSubject(null)}>
              取消
            </button>
            <button type="button" className="btn btn-primary" disabled={subjectSaving} onClick={() => void saveSubject()}>
              {subjectSaving ? '保存中…' : '保存'}
            </button>
          </>
        }
      >
        <div className="subject-edit-body">
          <label className="field">
            <span className="field-label">科目名称</span>
            <input type="text" value={subjectName} onChange={(event) => setSubjectName(event.target.value)} maxLength={40} />
          </label>
          <fieldset className="field-group">
            <legend className="field-label">主题颜色</legend>
            <div className="color-swatches">
              {SUBJECT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`color-swatch${subjectColor === color ? ' is-active' : ''}`}
                  style={{ background: color }}
                  aria-label={`选择颜色 ${color}`}
                  aria-pressed={subjectColor === color}
                  onClick={() => setSubjectColor(color)}
                />
              ))}
            </div>
          </fieldset>
          <button
            type="button"
            className="text-button text-button-danger"
            disabled={subjectSaving || subjectQuestions.length > 0}
            onClick={() => void handleDeleteSubject()}
          >
            <Trash2 size={15} aria-hidden="true" />
            {subjectQuestions.length > 0 ? '科目下还有题目，暂时不能删除' : '删除这个空科目'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
