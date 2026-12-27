import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/db';
import {
  clearAllData,
  completeSession,
  createPaperFromWrong,
  createQuestion,
  createSubject,
  exportBackup,
  finishDeferredSession,
  loadSampleBank,
  markReciteMastered,
  overrideReciteAnswer,
  overrideWrongAttempt,
  renamePaper,
  restoreBackup,
  saveSessionResponse,
  setQuestionMastered,
  softDeleteQuestion,
  startPaperSession,
  startPracticeSession,
  startReciteSession,
  submitReciteAnswer,
  submitSessionAnswer,
  updateQuestion,
} from '../src/db/repository';
import { computeOverview } from '../src/lib/stats';
import { isQuestionGradable } from '../src/lib/grading';

async function sampleSetup() {
  const subjectId = await loadSampleBank();
  const questions = await db.questions.where('subjectId').equals(subjectId).toArray();
  return { subjectId, questions };
}

function itemFor(session: Awaited<ReturnType<typeof startPracticeSession>>, questionId: string) {
  return session.items.find((item) => item.snapshot.questionId === questionId)!;
}

beforeEach(async () => {
  await clearAllData();
});

describe('sample bank', () => {
  it('加载 16 道可判分示例题、4 个章节，并且重复点击不会重复添加', async () => {
    const first = await loadSampleBank();
    const second = await loadSampleBank();
    expect(second).toBe(first);
    const questions = await db.questions.where('subjectId').equals(first).toArray();
    expect(questions).toHaveLength(16);
    expect(questions.every(isQuestionGradable)).toBe(true);
    expect(await db.chapters.where('subjectId').equals(first).count()).toBe(4);
    expect(new Set(questions.map((q) => q.type))).toEqual(new Set(['single', 'multiple', 'judge', 'blank']));
  });
});

describe('即时练习、错题状态与回退', () => {
  it('真实答错进入错题本，再答对变为已订正；背题“不会”不改变已订正状态', async () => {
    const { subjectId } = await sampleSetup();
    const cpu = (await db.questions.where('subjectId').equals(subjectId).toArray()).find((q) => q.stem.includes('CPU'))!;
    expect(cpu.answer).toEqual(['A']);

    const first = await startPracticeSession({ subjectId, feedback: 'immediate' });
    expect(first.items).toHaveLength(16);
    const wrong = await submitSessionAnswer(first.id, itemFor(first, cpu.id).id, ['B'], 1_000);
    expect(wrong.result).toBe('wrong');
    let saved = await db.questions.get(cpu.id);
    expect(saved).toMatchObject({ wrongCount: 1, wrongStatus: 'pending', lastWrongAnswer: 'B' });
    expect(saved?.lastWrongAt).toBe(1_000);
    expect(await db.attempts.count()).toBe(1);
    await completeSession(first.id, 1_100);

    const second = await startPracticeSession({ subjectId, feedback: 'immediate' });
    const right = await submitSessionAnswer(second.id, itemFor(second, cpu.id).id, ['A'], 2_000);
    expect(right.result).toBe('correct');
    saved = await db.questions.get(cpu.id);
    expect(saved).toMatchObject({ wrongCount: 1, wrongStatus: 'corrected', lastWrongAnswer: 'B' });
    expect(saved?.lastWrongAt).toBe(1_000);
    await completeSession(second.id, 2_100);

    const recite = await startReciteSession({ subjectId });
    const reciteItem = itemFor(recite, cpu.id);
    const answered = await submitReciteAnswer(recite.id, reciteItem.id, ['B'], 3_000);
    expect(answered.result).toBe('wrong');
    saved = await db.questions.get(cpu.id);
    expect(saved).toMatchObject({ wrongCount: 2, wrongStatus: 'corrected', lastWrongAnswer: 'B' });
    expect(saved?.lastWrongAt).toBe(3_000);
    expect(await db.attempts.count()).toBe(2);
    expect(await db.reciteEvents.count()).toBe(1);
  });

  it('填空题“我答对了”只修正最近一次作答：作答记录改为正确，题目状态完整回滚', async () => {
    const { subjectId, questions } = await sampleSetup();
    const byte = questions.find((q) => q.type === 'blank')!;
    const session = await startPracticeSession({ subjectId, feedback: 'immediate' });
    const item = itemFor(session, byte.id);
    const submitted = await submitSessionAnswer(session.id, item.id, ['1024'], 1_000);
    expect(submitted.result).toBe('wrong');
    expect((await db.questions.get(byte.id))?.wrongCount).toBe(1);

    const overridden = await overrideWrongAttempt(session.id, item.id, 2_000);
    expect(overridden.answers[item.id]).toMatchObject({ result: 'correct', overridden: true });
    const attempt = await db.attempts.get(submitted.attempt.id);
    expect(attempt).toMatchObject({ result: 'correct', autoResult: 'wrong', overridden: true });
    expect(attempt?.overriddenAt).toBe(2_000);
    const restored = await db.questions.get(byte.id);
    expect(restored).toMatchObject({ wrongCount: 0, wrongStatus: 'none', mastered: false });
    expect(restored?.firstWrongAt).toBeUndefined();
    expect(restored?.lastWrongAt).toBeUndefined();
    expect(restored?.lastWrongAnswer).toBeUndefined();

    const attempts = await db.attempts.toArray();
    const reciteEvents = await db.reciteEvents.toArray();
    const overview = computeOverview(await db.questions.toArray(), attempts, reciteEvents);
    expect(overview.accuracy).toBe(1);
    await expect(overrideWrongAttempt(session.id, item.id, 3_000)).rejects.toThrow('已经判为正确');
  });

  it('只有填空题能使用“我答对了”，且多选题部分正确会计为待订正', async () => {
    const { subjectId, questions } = await sampleSetup();
    const multiple = questions.find((q) => q.type === 'multiple')!;
    const session = await startPracticeSession({ subjectId, feedback: 'immediate' });
    const result = await submitSessionAnswer(session.id, itemFor(session, multiple.id).id, [multiple.answer[0]], 1_000);
    expect(result.result).toBe('partial');
    expect(await db.questions.get(multiple.id)).toMatchObject({ wrongCount: 1, wrongStatus: 'pending' });
    await expect(overrideWrongAttempt(session.id, itemFor(session, multiple.id).id, 2_000)).rejects.toThrow('只有填空题');

    const single = questions.find((q) => q.type === 'single')!;
    const other = await startPracticeSession({ subjectId, feedback: 'immediate' });
    await expect(submitSessionAnswer(other.id, itemFor(other, single.id).id, [], 3_000)).rejects.toThrow('请先作答');
  });
});

describe('统一交卷与自动保存', () => {
  it('延迟模式先存草稿，交卷时为已答题目生成记录，未答题目跳过且不计错', async () => {
    const { subjectId, questions } = await sampleSetup();
    const cpu = questions.find((q) => q.stem.includes('CPU'))!;
    const stack = questions.find((q) => q.stem.includes('栈（Stack）'))!;
    const session = await startPracticeSession({ subjectId, feedback: 'deferred' });
    await saveSessionResponse(session.id, itemFor(session, cpu.id).id, ['B'], 1_000);
    await saveSessionResponse(session.id, itemFor(session, stack.id).id, ['B'], 1_010);
    const draft = await db.sessions.get(session.id);
    expect(draft?.answers[itemFor(session, cpu.id).id].response).toEqual(['B']);

    const done = await finishDeferredSession(session.id, 2_000);
    expect(done.status).toBe('completed');
    expect(done.completedAt).toBe(2_000);
    expect(Object.values(done.answers).filter((a) => a.submitted)).toHaveLength(2);
    expect(Object.values(done.answers).filter((a) => a.skipped)).toHaveLength(14);
    expect(await db.attempts.count()).toBe(2);
    expect(await db.questions.get(cpu.id)).toMatchObject({ wrongCount: 1, wrongStatus: 'pending' });
    expect(await db.questions.get(stack.id)).toMatchObject({ wrongCount: 0, wrongStatus: 'none' });
  });
});

describe('背题作答、掌握范围与订正回退', () => {
  it('背题是真实作答：答对记会，答错或部分正确记不会；不写 Attempts，不计累计正确率', async () => {
    const { subjectId, questions } = await sampleSetup();
    const cpu = questions.find((q) => q.stem.includes('CPU'))!;
    const multiple = questions.find((q) => q.type === 'multiple')!;
    const judge = questions.find((q) => q.type === 'judge')!;
    const wrongJudgeOption = judge.options.find((option) => !judge.answer.includes(option.id))!;
    const recite = await startReciteSession({ subjectId });

    const right = await submitReciteAnswer(recite.id, itemFor(recite, cpu.id).id, ['A'], 1_000);
    expect(right.result).toBe('correct');
    expect(await db.questions.get(cpu.id)).toMatchObject({
      wrongCount: 0,
      wrongStatus: 'none',
      mastered: false,
    });
    expect(await db.attempts.count()).toBe(0);

    const partial = await submitReciteAnswer(recite.id, itemFor(recite, multiple.id).id, [multiple.answer[0]], 2_000);
    expect(partial.result).toBe('partial');
    expect(await db.questions.get(multiple.id)).toMatchObject({
      wrongCount: 1,
      wrongStatus: 'pending',
      lastWrongAnswer: multiple.answer[0],
    });

    const wrong = await submitReciteAnswer(recite.id, itemFor(recite, judge.id).id, [wrongJudgeOption.id], 2_500);
    expect(wrong.result).toBe('wrong');
    expect(await db.questions.get(judge.id)).toMatchObject({
      wrongCount: 1,
      wrongStatus: 'pending',
      lastWrongAnswer: wrongJudgeOption.id,
    });
    expect(await db.attempts.count()).toBe(0);

    const session = await db.sessions.get(recite.id);
    expect(session?.answers[itemFor(recite, cpu.id).id]).toMatchObject({
      submitted: true,
      response: ['A'],
      result: 'correct',
      rating: 'know',
    });
    expect(session?.answers[itemFor(recite, cpu.id).id].attemptId).toBeUndefined();
    expect(session?.answers[itemFor(recite, multiple.id).id]).toMatchObject({
      submitted: true,
      result: 'partial',
      rating: 'notKnow',
    });

    const events = await db.reciteEvents.where('sessionId').equals(recite.id).toArray();
    expect(events).toHaveLength(3);
    expect(events.find((event) => event.questionId === cpu.id)).toMatchObject({
      rating: 'know',
      result: 'correct',
      autoResult: 'correct',
      response: ['A'],
    });
    expect(events.find((event) => event.questionId === multiple.id)).toMatchObject({
      rating: 'notKnow',
      result: 'partial',
      autoResult: 'partial',
    });
    expect(events.find((event) => event.questionId === judge.id)?.rollback).toBeDefined();

    const overview = computeOverview(
      await db.questions.toArray(),
      await db.attempts.toArray(),
      await db.reciteEvents.toArray(),
    );
    expect(overview.accuracy).toBeNull();
    expect(overview.reviewedQuestions).toBe(3);
  });

  it('背题答对不把待订正改成已订正，答错也不把已订正改回待订正；真实答对才订正', async () => {
    const { subjectId } = await sampleSetup();
    const cpu = (await db.questions.where('subjectId').equals(subjectId).toArray()).find((q) => q.stem.includes('CPU'))!;
    const practice = await startPracticeSession({ subjectId, feedback: 'immediate' });
    await submitSessionAnswer(practice.id, itemFor(practice, cpu.id).id, ['B'], 1_000);
    await completeSession(practice.id, 1_100);
    expect(await db.questions.get(cpu.id)).toMatchObject({ wrongCount: 1, wrongStatus: 'pending' });

    const firstRecite = await startReciteSession({ subjectId });
    await submitReciteAnswer(firstRecite.id, itemFor(firstRecite, cpu.id).id, ['A'], 2_000);
    expect(await db.questions.get(cpu.id)).toMatchObject({ wrongCount: 1, wrongStatus: 'pending' });

    const secondPractice = await startPracticeSession({ subjectId, feedback: 'immediate' });
    await submitSessionAnswer(secondPractice.id, itemFor(secondPractice, cpu.id).id, ['A'], 2_500);
    await completeSession(secondPractice.id, 2_600);
    expect(await db.questions.get(cpu.id)).toMatchObject({ wrongCount: 1, wrongStatus: 'corrected' });

    const secondRecite = await startReciteSession({ subjectId });
    await submitReciteAnswer(secondRecite.id, itemFor(secondRecite, cpu.id).id, ['B'], 3_000);
    expect(await db.questions.get(cpu.id)).toMatchObject({ wrongCount: 2, wrongStatus: 'corrected' });
  });

  it('百分百会：作答前可标记、答对后可升级，仅影响新练习，可取消且答错会取消掌握', async () => {
    const { subjectId, questions } = await sampleSetup();
    const cpu = questions.find((q) => q.stem.includes('CPU'))!;
    const judge = questions.find((q) => q.type === 'judge')!;
    const wrongJudgeOption = judge.options.find((option) => !judge.answer.includes(option.id))!;
    const recite = await startReciteSession({ subjectId });
    const cpuItem = itemFor(recite, cpu.id);

    await submitReciteAnswer(recite.id, cpuItem.id, ['A'], 1_000);
    await markReciteMastered(recite.id, cpuItem.id, 1_100);
    expect(await db.questions.get(cpu.id)).toMatchObject({
      mastered: true,
      wrongCount: 0,
      wrongStatus: 'none',
    });
    let session = await db.sessions.get(recite.id);
    expect(session?.answers[cpuItem.id]).toMatchObject({ rating: 'mastered', result: 'correct', submitted: true });
    let events = await db.reciteEvents.where('questionId').equals(cpu.id).toArray();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ rating: 'mastered', result: 'correct' });
    expect(await db.settings.get('masteredIntroSeen')).toMatchObject({ value: true });

    const judgeItem = itemFor(recite, judge.id);
    await markReciteMastered(recite.id, judgeItem.id, 1_200);
    session = await db.sessions.get(recite.id);
    expect(session?.answers[judgeItem.id]).toMatchObject({ rating: 'mastered' });
    expect(session?.answers[judgeItem.id].result).toBeUndefined();
    events = await db.reciteEvents.where('questionId').equals(judge.id).toArray();
    expect(events[0]).toMatchObject({ rating: 'mastered' });
    expect(events[0].response).toBeUndefined();

    await expect(markReciteMastered(recite.id, cpuItem.id, 1_250)).resolves.toBeDefined();
    expect(await db.reciteEvents.where('questionId').equals(cpu.id).count()).toBe(1);

    const defaultSession = await startPracticeSession({ subjectId, feedback: 'immediate' });
    expect(defaultSession.items.map((item) => item.snapshot.questionId)).not.toContain(cpu.id);
    expect(defaultSession.items.map((item) => item.snapshot.questionId)).not.toContain(judge.id);
    const inclusive = await startPracticeSession({ subjectId, feedback: 'immediate', includeMastered: true });
    expect(inclusive.items.map((item) => item.snapshot.questionId)).toContain(cpu.id);
    expect(inclusive.items.map((item) => item.snapshot.questionId)).toContain(judge.id);

    const defaultRecite = await startReciteSession({ subjectId });
    expect(defaultRecite.items.map((item) => item.snapshot.questionId)).not.toContain(cpu.id);
    const inclusiveRecite = await startReciteSession({ subjectId, includeMastered: true });
    expect(inclusiveRecite.items.map((item) => item.snapshot.questionId)).toContain(cpu.id);

    await setQuestionMastered(cpu.id, false, 2_000);
    const afterCancel = await startPracticeSession({ subjectId, feedback: 'immediate' });
    expect(afterCancel.items.map((item) => item.snapshot.questionId)).toContain(cpu.id);

    await setQuestionMastered(cpu.id, true, 2_500);
    const retryRecite = await startReciteSession({ subjectId, includeMastered: true });
    const wrong = await submitReciteAnswer(retryRecite.id, itemFor(retryRecite, cpu.id).id, ['B'], 3_000);
    expect(wrong.result).toBe('wrong');
    expect(await db.questions.get(cpu.id)).toMatchObject({
      mastered: false,
      wrongCount: 1,
      wrongStatus: 'pending',
    });
  });

  it('背题答错后不能改成百分百会；背题填空题“我答对了”会撤回错误计数并按会记录', async () => {
    const { subjectId, questions } = await sampleSetup();
    const cpu = questions.find((q) => q.stem.includes('CPU'))!;
    const byte = questions.find((q) => q.type === 'blank')!;
    const recite = await startReciteSession({ subjectId });
    const cpuItem = itemFor(recite, cpu.id);
    await submitReciteAnswer(recite.id, cpuItem.id, ['B'], 1_000);
    await expect(markReciteMastered(recite.id, cpuItem.id, 1_100)).rejects.toThrow('不会');

    const byteItem = itemFor(recite, byte.id);
    const submitted = await submitReciteAnswer(recite.id, byteItem.id, ['1024'], 2_000);
    expect(submitted.result).toBe('wrong');
    expect(await db.questions.get(byte.id)).toMatchObject({ wrongCount: 1, wrongStatus: 'pending' });

    const overridden = await overrideReciteAnswer(recite.id, byteItem.id, 2_100);
    expect(overridden.answers[byteItem.id]).toMatchObject({
      result: 'correct',
      rating: 'know',
      overridden: true,
      submitted: true,
    });
    const events = await db.reciteEvents.where('sessionId').equals(recite.id).toArray();
    expect(events.find((event) => event.questionId === byte.id)).toMatchObject({
      rating: 'know',
      result: 'correct',
      autoResult: 'wrong',
      overridden: true,
    });
    expect(events.find((event) => event.questionId === byte.id)?.rollback).toBeDefined();
    expect(await db.questions.get(byte.id)).toMatchObject({
      wrongCount: 0,
      wrongStatus: 'none',
      mastered: false,
    });
    expect((await db.questions.get(byte.id))?.lastWrongAnswer).toBeUndefined();
    expect(await db.attempts.count()).toBe(0);
    await expect(overrideReciteAnswer(recite.id, byteItem.id, 2_200)).rejects.toThrow('已经判为正确');
  });
});

describe('错题重组卷', () => {
  it('生成冻结题面快照，重做回写原题；删除原题后仍可作答并留记录', async () => {
    const { subjectId, questions } = await sampleSetup();
    const cpu = questions.find((q) => q.stem.includes('CPU'))!;
    const stack = questions.find((q) => q.stem.includes('栈（Stack）'))!;
    const first = await startPracticeSession({ subjectId, feedback: 'immediate' });
    await submitSessionAnswer(first.id, itemFor(first, cpu.id).id, ['B'], 1_000);
    const second = await startPracticeSession({ subjectId, feedback: 'immediate' });
    await submitSessionAnswer(second.id, itemFor(second, stack.id).id, ['A'], 1_100);

    const paper = await createPaperFromWrong({
      scope: 'wrong',
      status: 'all',
      questionIds: [cpu.id, stack.id],
      shuffle: false,
      title: '我的错题小卷',
    });
    expect(paper.title).toBe('我的错题小卷');
    expect(paper.items).toHaveLength(2);
    expect(paper.items.map((i) => i.snapshot.questionId)).toEqual([stack.id, cpu.id]);
    expect(paper.items.find((i) => i.snapshot.questionId === cpu.id)?.snapshot.stem).toBe(cpu.stem);
    await renamePaper(paper.id, '期末冲刺小卷');
    expect((await db.papers.get(paper.id))?.title).toBe('期末冲刺小卷');

    await updateQuestion(cpu.id, { stem: '题干已经被修改' });
    const run = await startPaperSession(paper.id);
    expect(run.feedback).toBe('deferred');
    const paperCpuItem = run.items.find((item) => item.snapshot.questionId === cpu.id)!;
    expect(paperCpuItem.snapshot.stem).toBe(cpu.stem);
    await saveSessionResponse(run.id, paperCpuItem.id, ['A'], 2_000);
    const stackItem = run.items.find((item) => item.snapshot.questionId === stack.id)!;
    await saveSessionResponse(run.id, stackItem.id, ['B'], 2_000);
    const finished = await finishDeferredSession(run.id, 2_000);
    expect(finished.status).toBe('completed');
    expect(await db.questions.get(cpu.id)).toMatchObject({ wrongCount: 1, wrongStatus: 'corrected', stem: '题干已经被修改' });
    expect(await db.questions.get(stack.id)).toMatchObject({ wrongCount: 1, wrongStatus: 'corrected' });
    expect((await db.attempts.toArray()).filter((a) => a.paperId === paper.id)).toHaveLength(2);

    await softDeleteQuestion(stack.id, 3_000);
    const redo = await startPaperSession(paper.id);
    const redoItem = redo.items.find((item) => item.snapshot.questionId === stack.id)!;
    await saveSessionResponse(redo.id, redoItem.id, ['B'], 4_000);
    await finishDeferredSession(redo.id, 4_000);
    const stackAttempts = (await db.attempts.toArray()).filter((a) => a.questionId === stack.id);
    expect(stackAttempts).toHaveLength(3);
    const paperStackAttempts = stackAttempts.filter((a) => a.paperId === paper.id);
    expect(paperStackAttempts).toHaveLength(2);
    expect(stackAttempts.filter((a) => !a.paperId)).toHaveLength(1);
  });

  it('仅待订正筛选不包含已订正题；未筛选时默认全部错题且打乱', async () => {
    const { subjectId, questions } = await sampleSetup();
    const cpu = questions.find((q) => q.stem.includes('CPU'))!;
    const stack = questions.find((q) => q.stem.includes('栈（Stack）'))!;
    const session = await startPracticeSession({ subjectId, feedback: 'immediate' });
    await submitSessionAnswer(session.id, itemFor(session, cpu.id).id, ['B'], 1_000);
    await submitSessionAnswer(session.id, itemFor(session, stack.id).id, ['A'], 1_100);
    const retry = await startPracticeSession({ subjectId, feedback: 'immediate' });
    await submitSessionAnswer(retry.id, itemFor(retry, cpu.id).id, ['A'], 1_200);
    const pending = await createPaperFromWrong({ scope: 'wrong', status: 'pending', shuffle: false });
    expect(pending.items.map((i) => i.snapshot.questionId)).toEqual([stack.id]);
    const everything = await createPaperFromWrong({ scope: 'wrong', status: 'all' });
    expect(everything.items.map((i) => i.snapshot.questionId).sort()).toEqual([cpu.id, stack.id].sort());
    expect(everything.source).toBe('wrong');
  });
});

describe('JSON 整库备份', () => {
  it('导出后清空可完整恢复题目、错题次数与作答历史；非法文件被拒绝', async () => {
    const { subjectId, questions } = await sampleSetup();
    const cpu = questions.find((q) => q.stem.includes('CPU'))!;
    const session = await startPracticeSession({ subjectId, feedback: 'immediate' });
    await submitSessionAnswer(session.id, itemFor(session, cpu.id).id, ['B'], 1_000);
    const before = computeOverview(await db.questions.toArray(), await db.attempts.toArray(), await db.reciteEvents.toArray());
    const backup = JSON.parse(JSON.stringify(await exportBackup(5_000)));
    expect(backup).toMatchObject({ app: 'final-sprint', schemaVersion: 1, exportedAt: 5_000 });
    expect(backup.data.questions).toHaveLength(16);

    await clearAllData();
    expect(await db.questions.count()).toBe(0);
    await restoreBackup(backup);
    expect(await db.questions.count()).toBe(16);
    expect((await db.questions.get(cpu.id))?.wrongCount).toBe(1);
    const after = computeOverview(await db.questions.toArray(), await db.attempts.toArray(), await db.reciteEvents.toArray());
    expect(after).toEqual(before);
    expect((await db.sessions.get(session.id))?.answers[itemFor(session, cpu.id).id].result).toBe('wrong');

    await expect(restoreBackup({ app: 'other', schemaVersion: 1, data: {} })).rejects.toThrow('不是');
    await expect(restoreBackup({ ...backup, schemaVersion: 99 })).rejects.toThrow('不支持的备份版本');
  });
});

describe('基础题库管理', () => {
  it('新建科目后可手动添加题目并软删除；无题目约束', async () => {
    const subject = await createSubject('测试科目');
    expect(subject.name).toBe('测试科目');
    const question = await createQuestionForTest(subject.id);
    expect(await db.questions.get(question.id)).toBeDefined();
    await softDeleteQuestion(question.id, 5_000);
    expect((await db.questions.get(question.id))?.deletedAt).toBe(5_000);
  });
});

async function createQuestionForTest(subjectId: string) {
  return createQuestion({
    subjectId,
    chapterId: null,
    type: 'single',
    stem: '测试题干',
    options: [
      { id: 'A', text: '一' },
      { id: 'B', text: '二' },
    ],
    answer: ['A'],
  });
}
