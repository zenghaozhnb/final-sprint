import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Clock3, FilePlus2, FileText, RotateCcw } from 'lucide-react';
import { useBankData } from '../hooks/useBankData';
import { formatDateTime, percent } from '../lib/format';
import type { Paper } from '../types';
import { EmptyState, PageHeader, PageLoading } from '../components/ui';

export function PapersPage() {
  const data = useBankData();
  if (!data) return <PageLoading label="正在整理试卷夹…" />;

  const sessions = data.sessions.filter((session) => session.kind === 'paper' && session.sourcePaperId);

  function summaryOf(paper: Paper) {
    const finished = sessions
      .filter((session) => session.sourcePaperId === paper.id && session.status === 'completed')
      .sort((left, right) => (right.completedAt ?? 0) - (left.completedAt ?? 0));
    const latest = finished[0];
    if (!latest) return null;
    const results = Object.values(latest.answers).filter((answer) => Boolean(answer.result));
    const correct = results.filter((answer) => answer.result === 'correct').length;
    return { latest, correct, total: results.length };
  }

  return (
    <div className="page papers-page">
      <PageHeader
        eyebrow="PAPER FOLDER"
        title={
          <>
            把错题，重新
            <br />
            装订成一份卷。
          </>
        }
        description="这里放着你从错题本里生成的每一份卷。题目是生成那一刻的快照，重做后会照常更新原题的错误次数和订正状态。"
        actions={
          <Link to="/wrong" className="btn btn-primary">
            <FilePlus2 size={17} aria-hidden="true" />
            从错题本生成新卷
          </Link>
        }
      />

      {data.papers.length === 0 ? (
        <section className="card papers-empty">
          <EmptyState
            icon={<FileText size={34} aria-hidden="true" />}
            title="试卷夹里还没有卷子"
            description="打开错题本，筛出你此刻最想攻克的题，点击「重组一份错题卷」，它就会出现在这里。"
            action={
              <Link to="/wrong" className="btn btn-primary">
                去错题本看看
              </Link>
            }
          />
        </section>
      ) : (
        <>
          <div className="papers-summary">
            <span>
              试卷夹里 <strong>{data.papers.length}</strong> 份卷子，共 <strong>{data.papers.reduce((sum, paper) => sum + paper.items.length, 0)}</strong> 道题
            </span>
            <span>从旧到新，按最近更新排序</span>
          </div>
          <div className="paper-grid">
            {data.papers.map((paper, index) => {
              const summary = summaryOf(paper);
              const latest = summary?.latest;
              return (
                <article key={paper.id} className="card paper-card">
                  <div className="paper-card-tab">
                    <span>NO. {String(data.papers.length - index).padStart(2, '0')}</span>
                    <FileText size={16} aria-hidden="true" />
                  </div>
                  <div className="paper-card-body">
                    <div className="paper-card-tags">
                      <span className="pill pill-honey">{paper.source === 'uncertain' ? '错题 + 不确定题' : '错题重组卷'}</span>
                      {paper.subjectNames && paper.subjectNames.length > 0 ? (
                        <span className="pill pill-plain">{paper.subjectNames.join('、')}</span>
                      ) : null}
                    </div>
                    <h2>{paper.title}</h2>
                    <div className="paper-card-stats">
                      <span>
                        <strong>{paper.items.length}</strong> 道题
                      </span>
                      <span>
                        <Clock3 size={14} aria-hidden="true" />
                        {formatDateTime(paper.createdAt)} 生成
                      </span>
                    </div>
                    {latest ? (
                      <div className="paper-last-result">
                        <RotateCcw size={15} aria-hidden="true" />
                        <span>
                          最近一次重做：答对 {summary?.correct ?? 0} / {summary?.total ?? 0} 题，正确率{' '}
                          <strong>{percent(summary && summary.total > 0 ? summary.correct / summary.total : null)}</strong>
                        </span>
                      </div>
                    ) : (
                      <div className="paper-last-result paper-not-yet">
                        <BookOpen size={15} aria-hidden="true" />
                        <span>还没有重做过，正等着你落笔。</span>
                      </div>
                    )}
                  </div>
                  <div className="paper-card-foot">
                    <Link to={`/papers/${paper.id}`} className="btn btn-secondary">
                      查看试卷
                    </Link>
                    <Link to={`/papers/${paper.id}?start=1`} className="btn btn-primary">
                      开始重做
                      <ArrowRight size={17} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
