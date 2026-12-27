// Regression for the phone answering view: no global chrome over the card,
// immediately visible feedback, and sticky submit/next controls.
import fs from 'node:fs';
import path from 'node:path';
import { launchE2EBrowser } from './browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:4173';
const out = path.resolve('artifacts/screenshots');
fs.mkdirSync(out, { recursive: true });
const browser = await launchE2EBrowser();
const errors = [];
const viewports = [
  { name: '360x800', width: 360, height: 800 },
  { name: '320x740', width: 320, height: 740 },
];

for (const viewport of viewports) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
  });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${viewport.name}: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`${viewport.name}: ${error.message}`));

  const check = (condition, message) => {
    if (!condition) errors.push(`${viewport.name}: ${message}`);
  };
  const layoutSnapshot = () =>
    page.evaluate(() => {
      const rect = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height) };
      };
      const css = (selector, property) => {
        const element = document.querySelector(selector);
        return element ? getComputedStyle(element)[property] : null;
      };
      const rects = (selector) =>
        Array.from(document.querySelectorAll(selector)).map((element) => {
          const box = element.getBoundingClientRect();
          return { top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height) };
        });
      const intersects = (a, b) => a && b && a.top < b.bottom && a.bottom > b.top;
      return {
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        viewportHeight: innerHeight,
        topbar: css('.mobile-topbar', 'display'),
        bottomNav: css('.bottom-nav', 'display'),
        sessionHeader: rect('.session-topbar'),
        questionCard: rect('.question-card'),
        feedback: rect('[data-testid="answer-feedback"]'),
        nextRow: rect('.question-next-row'),
        nextButton: rect('[data-testid="next-question"]'),
        submitBar: rect('.question-actions.has-submit'),
        submitBarPosition: css('.question-actions.has-submit', 'position'),
        focusBody: document.body.classList.contains('session-focus-mode'),
        toasts: rects('.toast'),
        toastOverFeedback: rects('.toast').some((toast) =>
          intersects(toast, rect('[data-testid="answer-feedback"]')),
        ),
        toastOverNext: rects('.toast').some((toast) => intersects(toast, rect('[data-testid="next-question"]'))),
        toastOverSubmit: rects('.toast').some((toast) =>
          intersects(toast, rect('.question-actions.has-submit')),
        ),
        feedbackText: document.querySelector('[data-testid="answer-feedback"]')?.textContent ?? '',
        type: document.querySelector('.pill-type')?.textContent ?? '',
        stem: document.querySelector('.question-stem')?.textContent ?? '',
      };
    });

  await page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '先载入示例题库看看' }).click();
  await page.waitForURL(/#\/bank/);
  await page.waitForSelector('.bank-layout');
  await page.goto(`${base}/#/practice`, { waitUntil: 'networkidle' });
  await page.locator('.setup-summary .btn').last().click();
  await page.waitForURL(/#\/practice\/session\//);
  await page.waitForSelector('.answer-option');
  await page.waitForTimeout(250);

  const before = await layoutSnapshot();
  check(before.width === viewport.width, `页面宽度异常 ${JSON.stringify(before)}`);
  check(before.scrollWidth === viewport.width, `横向溢出 ${before.scrollWidth} > ${viewport.width}`);
  check(before.topbar === 'none', `答题时全局顶栏仍显示（${before.topbar}）`);
  check(before.bottomNav === 'none', `答题时底部导航仍显示（${before.bottomNav}）`);
  check(before.focusBody, '答题时 body 未进入专注模式');
  check(before.toastOverSubmit === false, '提示条遮住了多选题提交区');
  check(before.sessionHeader && before.sessionHeader.height <= 56, `会话顶栏不够紧凑（${before.sessionHeader?.height}px）`);
  check(before.questionCard && before.questionCard.top <= 150, `题卡起点过低（${before.questionCard?.top}px）`);
  await page.screenshot({ path: path.join(out, `mobile-focus-${viewport.name}-single.png`) });

  // Simulate a slower low-end phone while clicking the first single-choice option.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const started = Date.now();
  await page.locator('.answer-option').first().tap();
  await page.waitForSelector('[data-testid="answer-feedback"]', { timeout: 1500 });
  const feedbackLatency = Date.now() - started;
  await page.waitForTimeout(120);
  const after = await layoutSnapshot();
  check(feedbackLatency < 350, `作答反馈延迟 ${feedbackLatency}ms（CPU 6×）`);
  check(after.feedback && after.feedback.top >= 0, '反馈出现后没有滚入视口');
  check(after.feedback && after.feedback.top < viewport.height - 140, `反馈仍在屏幕底部（top=${after.feedback?.top}）`);
  check(after.nextButton && after.nextButton.top >= 0 && after.nextButton.bottom <= viewport.height + 1, '「下一题」不在视口内');
  check(Boolean(after.feedback && after.nextRow && after.feedback.bottom <= after.nextRow.top + 1), '「下一题」操作条盖住了答案反馈');
  check(after.toastOverFeedback === false, '提示条遮住了答案反馈');
  check(after.toastOverNext === false, '提示条遮住了「下一题」按钮');
  check(after.feedbackText.includes('正确答案'), '反馈里没有显示正确答案');
  await page.screenshot({ path: path.join(out, `mobile-focus-${viewport.name}-single-feedback.png`) });
  console.log(`${viewport.name} single`, JSON.stringify({ feedbackLatency, before, after }));

  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.locator('[data-testid="next-question"]').click();
  await page.waitForFunction(
    (previous) => (document.querySelector('.question-stem')?.textContent ?? '') !== previous,
    before.stem,
  );
  await page.waitForTimeout(80);
  const answerAndAdvance = async () => {
    const state = await layoutSnapshot();
    if (state.type.includes('填空题')) {
      await page.locator('.blank-answer-input').fill('暂不会');
    } else {
      await page.locator('.answer-option').first().tap();
    }
    if (state.type.includes('多选题') || state.type.includes('填空题')) {
      await page.locator('.question-actions.has-submit .btn-primary').tap();
    }
    await page.waitForSelector('[data-testid="answer-feedback"]', { timeout: 1500 });
    await page.locator('[data-testid="next-question"]').click();
    await page.waitForFunction(
      (previous) => (document.querySelector('.question-stem')?.textContent ?? '') !== previous,
      state.stem,
    );
    await page.waitForTimeout(80);
  };

  // Sample order: single → two blanks → judge → single → multiple.
  for (let step = 0; step < 8; step += 1) {
    const state = await layoutSnapshot();
    if (state.type.includes('多选题')) break;
    await answerAndAdvance();
  }

  const multiple = await layoutSnapshot();
  check(multiple.type.includes('多选题'), '示例题库里没有走到多选题');
  check(multiple.submitBarPosition === 'sticky', `提交条不是粘性的（${multiple.submitBarPosition}）`);
  check(
    Boolean(multiple.submitBar && multiple.submitBar.top >= 0 && multiple.submitBar.bottom <= viewport.height + 1),
    `多选题提交条不在首屏（${JSON.stringify(multiple.submitBar)}）`,
  );
  await page.screenshot({ path: path.join(out, `mobile-focus-${viewport.name}-multiple.png`) });

  // Picking options in a multiple-choice question must not submit, and the
  // submit button must be immediately tappable without scrolling.
  await page.locator('.answer-option').nth(0).tap();
  await page.locator('.answer-option').nth(1).tap();
  await page.waitForTimeout(120);
  check((await page.locator('[data-testid="answer-feedback"]').count()) === 0, '多选题只选项就提前判分了');
  const submitButton = page.locator('.question-actions.has-submit .btn-primary');
  check(await submitButton.isVisible(), '多选题「提交答案」不可见');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const multiStart = Date.now();
  await submitButton.tap();
  await page.waitForSelector('[data-testid="answer-feedback"]', { timeout: 1500 });
  const multiLatency = Date.now() - multiStart;
  await page.waitForTimeout(120);
  const multiAfter = await layoutSnapshot();
  check(multiLatency < 350, `多选题作答反馈延迟 ${multiLatency}ms（CPU 6×）`);
  check(multiAfter.feedback && multiAfter.feedback.top >= 0 && multiAfter.feedback.top < viewport.height - 140, '多选题反馈没有滚入视口');
  check(multiAfter.nextButton && multiAfter.nextButton.top >= 0 && multiAfter.nextButton.bottom <= viewport.height + 1, '多选题「下一题」不在视口内');
  check(Boolean(multiAfter.feedback && multiAfter.nextRow && multiAfter.feedback.bottom <= multiAfter.nextRow.top + 1), '多选题「下一题」操作条盖住了反馈');
  await page.screenshot({ path: path.join(out, `mobile-focus-${viewport.name}-multiple-feedback.png`) });
  console.log(`${viewport.name} multiple`, JSON.stringify({ multiLatency, multiAfter }));

  await context.close();
}

console.log('\nMOBILE FOCUS RESULT:', JSON.stringify({ checks: errors.length === 0 ? 'PASS' : 'FAIL', errors }));
await browser.close();
if (errors.length) process.exitCode = 1;
