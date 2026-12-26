import { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { useBankData, liveQuestions } from '../hooks/useBankData';
import { selectWrongQuestions } from '../lib/selection';
import { sortWrongBookQuestions } from '../lib/export/excel';
import { formatAnswer, QUESTION_TYPE_LABEL } from '../lib/grading';
import { formatDateTime } from '../lib/format';
import type { QuestionSnapshot } from '../types';
import { EmptyState, PageLoading } from '../components/ui';

function PrintToolbar({ backTo, backLabel }: { backTo: string; backLabel: string }) {
  return (
    <div className="print-toolbar no-print">
      <Link to={backTo} className="btn btn-ghost">
        <ArrowLeft size={16} aria-hidden="true" />
        {backLabel}
      </Link>
      <div className="print-toolbar-copy">
        <span>打印预览</span>
        <small>在打印对话框里可以选择「另存为 PDF」。建议打开「背景图形」保留颜色标记。</small>
      </div>
      <button type="button" className="btn btn-primary" onClick={() => window.print()}>
        <Printer size={17} aria-hidden="true" />
        打印 / 另存为 PDF
      </button>
    </div>
  );
}

function PrintQuestionBody({ snapshot, showAnswer = true }: { snapshot: QuestionSnapshot; showAnswer?: boolean }) {
  return (
    <div className="print-question-body">
      {snapshot.images && snapshot.images.length > 0 ? (
        <div className="print-images">
          {snapshot.images.map((image, imageIndex) => (
            <img key={imageIndex} src={image} alt={`题目配图 ${imageIndex + 1}`} />
          ))}
        </div>
      ) : null}
      {snapshot.options.length > 0 ? (
        <div className="print-options">
          {snapshot.options.map((option) => (
            <div key={option.id} className="print-option">
              <span>{option.id}.</span>
              <p>{option.text}</p>
            </div>
          ))}
        </div>
      ) : null}
      {showAnswer ? (
        <>
          <div className="print-answer">
            <strong>正确答案：</strong>
            {formatAnswer(snapshot, snapshot.answer) || '—'}
          </div>
          {snapshot.analysis ? (
            <div className="print-analysis">
              <strong>解析：</strong>
              {snapshot.analysis}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function PrintWrongBookPage() {
  const data = useBankData();
  const [searchParams] = useSearchParams();
  const scope = searchParams.get('scope') === 'wrongUncertain' ? 'wrongUncertain' : 'wrong';
  const statusParam = searchParams.get('status');
  const status = statusParam === 'pending' || statusParam === 'corrected' ? statusParam : 'all';
  const subject = searchParams.get('subject') || 'all';
  const chapter = searchParams.get('chapter') || 'all';
  const keyword = (searchParams.get('search') ?? '').trim().toLowerCase();
  const now = Date.now();

  const ordered = useMemo(() => {
    if (!data) return [];
    const pool = selectWrongQuestions(data.questions, {
      scope,
      status,
      subjectId: subject === 'all' ? null : subject,
      chapterIds: chapter === 'all' ? undefined : [chapter],
    });
    const searched = keyword
      ? pool.filter((question) =>
          [question.stem, question.analysis ?? '', ...question.options.map((option) => option.text)]
            .join('\n')
            .toLowerCase()
            .includes(keyword),
        )
      : pool;
    return sortWrongBookQuestions(searched, data.subjects, data.chapters);
  }, [data, scope, status, subject, chapter, keyword]);

  if (!data) return <PageLoading label="正在准备打印内容…" />;
  const subjectName = data.subjects.find((item) => item.id === subject)?.name;
  const chapterName = data.chapters.find((item) => item.id === chapter)?.name;
  const filters = [
    scope === 'wrongUncertain' ? '错题 + 不确定题' : '只看错题',
    status === 'pending' ? '仅待订正' : status === 'corrected' ? '仅已订正' : '全部订正状态',
    subjectName ?? '全部科目',
    chapter === 'all' ? '全部章节' : (chapterName ?? '未分章'),
    keyword ? `搜索「${keyword}」` : null,
  ].filter(Boolean);

  return (
    <div className="print-page">
      <PrintToolbar backTo="/wrong" backLabel="回到错题本" />
      {ordered.length === 0 ? (
        <div className="print-sheet card">
          <EmptyState title="没有可以打印的题目" description="当前筛选条件下的错题数量为零。请回到错题本调整筛选后再试。" />
        </div>
      ) : (
        <article className="print-sheet">
          <header className="print-sheet-head">
            <div className="print-brand">
              <span className="print-brand-mark">刷</span>
              <div>
                <strong>大学生期末刷刷计划</strong>
                <small>FINAL SPRINT · 错题本</small>
              </div>
            </div>
            <div className="print-sheet-title">
              <div className="eyebrow">WRONG BOOK · PRINT EDITION</div>
              <h1>错题本</h1>
              <p>{filters.join(' · ')}</p>
            </div>
            <div className="print-sheet-meta">
              <span>导出时间：{formatDateTime(now)}</span>
              <span>共 {ordered.length} 题 · 累计错误 {ordered.reduce((sum, question) => sum + question.wrongCount, 0)} 次</span>
            </div>
          </header>

          <div className="print-list">
            {ordered.map((question, index) => (
              <section key={question.id} className="print-question">
                <div className="print-question-head">
                  <span className="print-question-no">{String(index + 1).padStart(2, '0')}</span>
                  <div className="print-question-tags">
                    <span>{QUESTION_TYPE_LABEL[question.type]}</span>
                    <span>{data.subjects.find((item) => item.id === question.subjectId)?.name ?? '未命名科目'}</span>
                    <span>{question.chapterId ? (data.chapters.find((item) => item.id === question.chapterId)?.name ?? '未分章') : '未分章'}</span>
                    {question.wrongCount > 0 ? (
                      <span className={question.wrongStatus === 'pending' ? 'print-tag-pending' : 'print-tag-corrected'}>
                        {question.wrongStatus === 'pending' ? '待订正' : '已订正'} · 错 {question.wrongCount} 次
                      </span>
                    ) : null}
                    {question.uncertain ? <span className="print-tag-uncertain">不确定</span> : null}
                    {question.mastered ? <span className="print-tag-mastered">已完全掌握</span> : null}
                  </div>
                </div>
                <h2 className="print-stem">{question.stem || '（图片题）'}</h2>
                <PrintQuestionBody
                  snapshot={{
                    questionId: question.id,
                    subjectId: question.subjectId,
                    chapterId: question.chapterId,
                    subjectName: '',
                    chapterName: null,
                    type: question.type,
                    stem: question.stem,
                    options: question.options,
                    answer: question.answer,
                    analysis: question.analysis,
                    images: question.images,
                  }}
                />
                {question.wrongCount > 0 ? (
                  <div className="print-wrong-foot">
                    <span>最近一次错误答案：{question.lastWrongAnswer || '—'}</span>
                    <span>最近答错：{question.lastWrongAt ? formatDateTime(question.lastWrongAt) : '—'}</span>
                  </div>
                ) : null}
              </section>
            ))}
          </div>
          <footer className="print-sheet-foot">
            <span>大学生期末刷刷计划 · 数据来自你的本机浏览器</span>
            <span>第 1 页 / 共 1 页（按浏览器实际分页为准）</span>
          </footer>
        </article>
      )}
    </div>
  );
}

export function PrintPaperPage() {
  const { paperId } = useParams();
  const data = useBankData();
  const now = Date.now();

  if (!data) return <PageLoading label="正在准备打印内容…" />;
  const paper = data.papers.find((candidate) => candidate.id === paperId);
  if (!paper) {
    return (
      <div className="print-page">
        <PrintToolbar backTo="/papers" backLabel="回到试卷夹" />
        <div className="print-sheet card">
          <EmptyState title="没有找到这张试卷" description="它可能已经被删除，无法打印。" />
        </div>
      </div>
    );
  }

  return (
    <div className="print-page">
      <PrintToolbar backTo={`/papers/${paper.id}`} backLabel="回到试卷详情" />
      <article className="print-sheet">
        <header className="print-sheet-head">
          <div className="print-brand">
            <span className="print-brand-mark">刷</span>
            <div>
              <strong>大学生期末刷刷计划</strong>
              <small>FINAL SPRINT · 重组卷</small>
            </div>
          </div>
          <div className="print-sheet-title">
            <div className="eyebrow">WRONG-RECOMPOSED PAPER · PRINT EDITION</div>
            <h1>{paper.title}</h1>
            <p>
              {paper.source === 'uncertain' ? '错题 + 不确定题' : '错题重组卷'}
              {paper.subjectNames && paper.subjectNames.length > 0 ? ` · ${paper.subjectNames.join('、')}` : ''}
            </p>
          </div>
          <div className="print-sheet-meta">
            <span>打印时间：{formatDateTime(now)}</span>
            <span>共 {paper.items.length} 题 · 生成于 {formatDateTime(paper.createdAt)}</span>
          </div>
        </header>

        <div className="print-list">
          {paper.items.map((item, index) => (
            <section key={item.id} className="print-question">
              <div className="print-question-head">
                <span className="print-question-no">{String(index + 1).padStart(2, '0')}</span>
                <div className="print-question-tags">
                  <span>{QUESTION_TYPE_LABEL[item.snapshot.type]}</span>
                  <span>{item.snapshot.subjectName}</span>
                  {item.snapshot.chapterName ? <span>{item.snapshot.chapterName}</span> : null}
                </div>
              </div>
              <h2 className="print-stem">{item.snapshot.stem || '（图片题）'}</h2>
              <PrintQuestionBody snapshot={item.snapshot} />
            </section>
          ))}
        </div>
        <footer className="print-sheet-foot">
          <span>大学生期末刷刷计划 · 题面为生成时的快照</span>
          <span>按浏览器实际分页为准</span>
        </footer>
      </article>
    </div>
  );
}
