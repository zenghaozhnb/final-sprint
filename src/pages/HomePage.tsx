import { useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpen,
  BookOpenCheck,
  NotebookTabs,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Upload,
} from 'lucide-react';
import { useBankData, settingValue } from '../hooks/useBankData';
import { computeSubjectStats, computeOverview, computeDailyActivity } from '../lib/stats';
import { clampPercent, formatShortDate, greeting, percent } from '../lib/format';
import { loadSampleBank } from '../db/repository';
import { Metric, PageLoading, ProgressBar } from '../components/ui';
import { useToast } from '../components/Toast';
import { InstallBanner } from '../components/InstallApp';
import type { StudySession } from '../types';

function answeredCount(session: StudySession): number {
  return session.items.filter((item) => {
    const answer = session.answers[item.id];
    return Boolean(answer?.submitted || answer?.rating);
  }).length;
}

export function HomePage() {
  const data = useBankData();
  const toast = useToast();
  const navigate = useNavigate();
  const [loadingSample, setLoadingSample] = useState(false);

  if (!data) return <PageLoading />;

  const now = Date.now();
  const stats = computeOverview(data.questions, data.attempts, data.reciteEvents);
  const subjectStats = computeSubjectStats(data.subjects, data.questions, data.attempts, data.reciteEvents);
  const active =
    data.sessions
      .filter((session) => session.status === 'active')
      .sort((left, right) => right.updatedAt - left.updatedAt)[0] ?? null;
  const dailyGoal = Math.max(1, settingValue<number>(data.settings, 'dailyGoal', 25));
  const today = computeDailyActivity(data.attempts, data.reciteEvents, now, 1)[0]?.total ?? 0;
  const dailyPct = clampPercent((today / dailyGoal) * 100);
  const hasQuestions = stats.totalQuestions > 0;
  const remainingToday = Math.max(0, dailyGoal - today);

  async function addSample() {
    setLoadingSample(true);
    try {
      const subjectId = await loadSampleBank();
      toast('示例题库已就位，先随便刷两题感受一下。', 'success');
      navigate(`/bank?subject=${subjectId}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : '示例题库载入失败，请稍后再试。', 'error');
    } finally {
      setLoadingSample(false);
    }
  }

  const goalCard = (
    <aside className="goal-card" aria-label="今日复习进度">
      <div className="goal-card-head">
        <span className="goal-kicker">今日进度</span>
        <span className="goal-date">{formatShortDate(now)}</span>
      </div>
      <div
        className="goal-ring"
        style={{ '--goal-pct': `${dailyPct}%` } as CSSProperties}
        role="img"
        aria-label={`今日已完成 ${today} 题，目标 ${dailyGoal} 题`}
      >
        <div className="goal-ring-inner">
          <strong>{today}</strong>
          <span>/ {dailyGoal} 题</span>
        </div>
      </div>
      <p className="goal-message">
        {today === 0
          ? '今天还没开始。先做一小组，手感就回来了。'
          : remainingToday === 0
            ? '今日目标已达成，剩下的时间留给复习和休息。'
            : `今天已经留下 ${today} 次学习记录，再完成 ${remainingToday} 题就达标。`}
      </p>
      <div className="goal-card-bar" aria-hidden="true">
        <span style={{ width: `${dailyPct}%` }} />
      </div>
      <Link to="/data" className="goal-settings-link">
        调整每日目标
        <ArrowUpRight size={14} aria-hidden="true" />
      </Link>
    </aside>
  );

  return (
    <div className="page home-page">
      <section className="home-hero">
        <div className="hero-copy">
          <div className="eyebrow">{greeting(new Date(now))} · 期末复习进行时</div>
          <h1>
            把会做的题，
            <br />
            <span className="accent-underline">变成稳稳拿到的分。</span>
          </h1>
          <p className="hero-lead">
            {hasQuestions
              ? `题库已经就位：${data.subjects.length} 个科目，${stats.totalQuestions} 道题。先做一组题，剩下的交给错题本。`
              : '把老师发的题库导进来，用键盘和鼠标刷题，让每一道错题都变成下一次的分数。'}
          </p>
          <div className="hero-actions">
            {hasQuestions ? (
              <>
                <Link to="/practice" className="btn btn-primary btn-lg">
                  <Play size={19} fill="currentColor" aria-hidden="true" />
                  开始练习
                </Link>
                <Link to="/import" className="btn btn-secondary btn-lg">
                  <Upload size={18} aria-hidden="true" />
                  再导入一份
                </Link>
              </>
            ) : (
              <>
                <Link to="/import" className="btn btn-primary btn-lg">
                  <Upload size={18} aria-hidden="true" />
                  导入第一份题库
                </Link>
                <Link to="/practice" className="btn btn-secondary btn-lg">
                  <BookOpen size={18} aria-hidden="true" />
                  看看怎么练
                </Link>
              </>
            )}
          </div>
          <div className="hero-trust">
            <span>
              <ShieldCheck size={15} aria-hidden="true" />
              本地保存
            </span>
            <span>离线可用</span>
            <span>无需注册</span>
          </div>
        </div>
        {goalCard}
      </section>

      <InstallBanner />

      {active ? (
        <Link to={`/practice/session/${active.id}`} className="continue-card">
          <span className="continue-icon">
            <Play size={20} fill="currentColor" aria-hidden="true" />
          </span>
          <span className="continue-copy">
            <span className="continue-kicker">继续上次</span>
            <strong>{active.title}</strong>
            <span className="continue-meta">
              {active.kind === 'recite' ? '已背' : '已作答'} {answeredCount(active)} / {active.items.length} 题
            </span>
          </span>
          <span className="continue-progress" aria-hidden="true">
            <span style={{ width: `${clampPercent((answeredCount(active) / Math.max(1, active.items.length)) * 100)}%` }} />
          </span>
          <span className="continue-action">
            继续
            <ArrowRight size={17} aria-hidden="true" />
          </span>
        </Link>
      ) : null}

      {hasQuestions ? (
        <>
          <div className="metric-grid">
            <Metric
              label="已复习"
              value={stats.reviewedQuestions}
              suffix={`/ ${stats.totalQuestions} 题`}
              hint={`整体进度 ${percent(stats.progress)}`}
              tone="pine"
              icon={<BookOpenCheck size={19} aria-hidden="true" />}
            />
            <Metric
              label="已完全掌握"
              value={stats.masteredCount}
              suffix="题"
              hint="新的练习和背题会默认隐藏"
              tone="honey"
              icon={<Award size={19} aria-hidden="true" />}
            />
            <Metric
              label="累计正确率"
              value={stats.totalAttempts === 0 ? '—' : percent(stats.accuracy)}
              hint={
                stats.totalAttempts === 0
                  ? '还没有作答记录'
                  : `${stats.correctAttempts} / ${stats.totalAttempts} 次作答全对`
              }
              tone="plain"
              icon={<Target size={19} aria-hidden="true" />}
            />
            <Metric
              label="待订正错题"
              value={stats.pendingWrong}
              suffix="道"
              hint={`累计错误 ${stats.totalWrong} 次 · 已订正 ${stats.correctedWrong} 道`}
              tone={stats.pendingWrong > 0 ? 'red' : 'plain'}
              icon={<NotebookTabs size={19} aria-hidden="true" />}
            />
          </div>

          <section className="home-section">
            <div className="section-head">
              <div>
                <h2>按科目继续</h2>
                <p>进度、正确率和待订正的错题，一眼看清。</p>
              </div>
              <Link to="/bank" className="text-link">
                管理题库
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
            <div className="subject-grid">
              {subjectStats.map((item) => {
                const color = item.subject.color || '#147d67';
                const progressValue = clampPercent((item.progress ?? 0) * 100);
                return (
                  <Link
                    key={item.subject.id}
                    to={`/bank?subject=${item.subject.id}`}
                    className="subject-card"
                    style={{ '--subject-color': color } as CSSProperties}
                  >
                    <div className="subject-card-top">
                      <span className="subject-mark" aria-hidden="true">
                        {item.subject.name.slice(0, 1)}
                      </span>
                      <div className="subject-card-title">
                        <h3>{item.subject.name}</h3>
                        <p>
                          {item.totalQuestions} 道题 · {item.reviewedQuestions} 道已复习
                        </p>
                      </div>
                      <ArrowUpRight size={19} className="subject-arrow" aria-hidden="true" />
                    </div>
                    <div className="subject-progress-row">
                      <span>复习进度</span>
                      <strong>{percent(item.progress)}</strong>
                    </div>
                    <ProgressBar value={progressValue} label={`${item.subject.name} 复习进度`} />
                    <div className="subject-card-foot">
                      <span>正确率 {percent(item.accuracy)}</span>
                      <span className={item.pendingWrong > 0 ? 'is-warning' : ''}>
                        {item.pendingWrong > 0 ? `${item.pendingWrong} 道待订正` : '暂无待订正'}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          <div className="home-duo">
            <Link to="/wrong" className="feature-card card">
              <span className="feature-icon feature-icon-red">
                <NotebookTabs size={22} aria-hidden="true" />
              </span>
              <div className="feature-copy">
                <h3>错题本</h3>
                <p>错的题、部分正确的题都会留下来。订正了，也不会抹掉曾经错过的痕迹。</p>
              </div>
              <span className="feature-meta">
                {stats.pendingWrong} 道待订正
                <ArrowRight size={16} aria-hidden="true" />
              </span>
            </Link>
            <Link to="/papers" className="feature-card card">
              <span className="feature-icon feature-icon-honey">
                <RotateCcw size={22} aria-hidden="true" />
              </span>
              <div className="feature-copy">
                <h3>错题重组卷</h3>
                <p>把错题重新排成一份卷子，整体做一遍，看看这次能拿多少分。</p>
              </div>
              <span className="feature-meta">
                {data.papers.length} 份试卷
                <ArrowRight size={16} aria-hidden="true" />
              </span>
            </Link>
          </div>
        </>
      ) : (
        <>
          <section className="card onboarding">
            <div className="onboarding-head">
              <div>
                <div className="eyebrow">三步开始</div>
                <h2>把期末复习，装进一个页面里。</h2>
              </div>
              <p>不用整理成固定格式，也不用注册账号。把资料导进来，剩下的交给刷刷计划。</p>
            </div>
            <div className="onboarding-steps">
              <div className="onboarding-step">
                <span className="step-number">01</span>
                <span className="step-icon">
                  <Upload size={21} aria-hidden="true" />
                </span>
                <h3>导入你的题库</h3>
                <p>Excel、CSV、Word、PPT、PDF 和题目图片都可以。先预览核对，再放进题库。</p>
              </div>
              <div className="onboarding-step">
                <span className="step-number">02</span>
                <span className="step-icon">
                  <BookOpen size={21} aria-hidden="true" />
                </span>
                <h3>用顺手的节奏刷题</h3>
                <p>顺序练习可自己安排反馈节奏，背题每答一题当场看答案。答题按键也能在「数据与设置」里换成自己顺手的一套。</p>
              </div>
              <div className="onboarding-step">
                <span className="step-number">03</span>
                <span className="step-icon">
                  <Target size={21} aria-hidden="true" />
                </span>
                <h3>把错题变成分数</h3>
                <p>自动记录错误频次和订正状态，再把错题重组成一份新卷，反复练到会。</p>
              </div>
            </div>
            <div className="onboarding-actions">
              <Link to="/import" className="btn btn-primary">
                <Upload size={18} aria-hidden="true" />
                导入第一份题库
              </Link>
              <button type="button" className="btn btn-secondary" disabled={loadingSample} onClick={addSample}>
                <Sparkles size={17} aria-hidden="true" />
                {loadingSample ? '正在准备示例…' : '先载入示例题库看看'}
              </button>
              <span className="onboarding-note">示例是 16 道计算机基础题，随时可以在设置里清空。</span>
            </div>
          </section>

          <div className="home-tips">
            <div className="tip-card">
              <span className="tip-label">适合这样用</span>
              <p>老师发了 PPT 或 Word 题库，想用电脑或手机快速刷一遍；错题想集中再练，又不想手动抄。</p>
            </div>
            <div className="tip-card">
              <span className="tip-label">数据在哪里</span>
              <p>全部保存在当前浏览器里，不上传服务器。换设备前，在「数据与设置」里导出备份即可带走。</p>
            </div>
          </div>
        </>
      )}

      <p className="home-footnote">
        <ShieldCheck size={15} aria-hidden="true" />
        所有题库与学习记录仅保存在你的设备上。已处理 {data.subjects.length} 个科目，加油。
      </p>
    </div>
  );
}
