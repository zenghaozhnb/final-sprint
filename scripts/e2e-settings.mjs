import { launchE2EBrowser } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] || 'http://127.0.0.1:4173';
const out = path.resolve('artifacts/screenshots');
fs.mkdirSync(out, { recursive: true });
const browser = await launchE2EBrowser();
const errors = [];

async function makeContext(viewport = { width: 1440, height: 1000 }, extra = {}) {
  const context = await browser.newContext({ viewport, locale: 'zh-CN', ...extra });
  const page = await context.newPage();
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  return { context, page };
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitText(page, selector, needle, timeout = 5000) {
  await page.waitForFunction(
    ({ selector, needle }) => (document.querySelector(selector)?.textContent ?? '').includes(needle),
    { selector, needle },
    { timeout },
  );
}

const { page } = await makeContext();
await page.goto(`${base}/#/data`, { waitUntil: 'networkidle' });
await page.getByTestId('save-answer-settings').waitFor();
check(await page.getByTestId('save-answer-settings').isDisabled(), '初始设置不应可保存');
await page.screenshot({ path: path.join(out, 'flow-data-settings.png'), fullPage: true });

// 冲突键应保留监听并明确提示占用了哪个动作。
await page.getByTestId('keybinding-option-A').click();
await page.keyboard.press('b');
await waitText(page, '.toast', '已经被「选项 B」使用');
check(await page.getByTestId('keybinding-option-A').evaluate((el) => el.classList.contains('is-listening')), '冲突后应继续等待按键');
console.log('CONFLICT ON A:', (await page.locator('.toast').last().innerText()).replace(/\n/g, ' '));
await page.keyboard.press('q');
check((await page.getByTestId('keybinding-option-A').innerText()).includes('Q'), '选项 A 没有改成 Q');

await page.getByTestId('keybinding-option-B').click();
await page.keyboard.press('q');
await waitText(page, '.toast', '已经被「选项 A」使用');
console.log('CONFLICT ON B:', (await page.locator('.toast').last().innerText()).replace(/\n/g, ' '));
await page.keyboard.press('w');
check((await page.getByTestId('keybinding-option-B').innerText()).includes('W'), '选项 B 没有改成 W');
check((await page.locator('.answer-settings-state').innerText()).includes('有尚未保存的修改'), '修改后应提示未保存');

await page.getByRole('radio', { name: '背题模式', exact: true }).click();
await page.getByRole('radio', { name: '交卷后统一看', exact: true }).click();
await page.locator('.answer-default-switch input[type=checkbox]').check();
await page.getByTestId('save-answer-settings').click();
await waitText(page, '.toast', '答题设置已保存');
console.log('SAVED:', (await page.locator('.toast').last().innerText()).replace(/\n/g, ' '));

// 刷新后设置仍在，并且在全新页面里显示正确。
await page.reload({ waitUntil: 'networkidle' });
await page.getByTestId('keybinding-option-A').waitFor();
check((await page.getByTestId('keybinding-option-A').innerText()).includes('Q'), '刷新后选项 A 键位丢失');
check((await page.getByTestId('keybinding-option-B').innerText()).includes('W'), '刷新后选项 B 键位丢失');
check(await page.getByRole('radio', { name: '背题模式', exact: true }).getAttribute('aria-checked') === 'true', '默认背题未持久化');
check(await page.getByRole('radio', { name: '交卷后统一看', exact: true }).getAttribute('aria-checked') === 'true', '默认后置反馈未持久化');
check(await page.locator('.answer-default-switch input[type=checkbox]').isChecked(), '自动下一题未持久化');
console.log('PERSISTED: Q/W + recite + deferred + autoNext');

// 载入示例，确认设置页默认选中背题模式。
await page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: '先载入示例题库看看' }).click();
await page.waitForTimeout(650);
await page.goto(`${base}/#/practice`, { waitUntil: 'networkidle' });
await page.locator('.mode-choice.is-active').waitFor();
check((await page.locator('.mode-choice.is-active').innerText()).includes('背题模式'), '练习设置页未默认选中背题');
await page.waitForTimeout(450);
await page.screenshot({ path: path.join(out, 'flow-setup-default-recite.png'), fullPage: true });
console.log('DEFAULT SETUP MODE:', (await page.locator('.mode-choice.is-active').innerText()).replace(/\n/g, ' '));

// 临时换回顺序练习，检查默认后置反馈；再看选择即时反馈时自动下一题提示是否出现。
await page.getByRole('radio', { name: /顺序练习/ }).click();
check((await page.locator('.feedback-choice.is-active').innerText()).includes('交卷后统一看'), '未默认选中交卷后统一看');
await page.getByRole('radio', { name: /即时反馈/ }).click();
await page.waitForTimeout(450);
check((await page.locator('.setup-summary').innerText()).includes('答对后自动下一题'), '自动下一题提示未随设置显示');
await page.screenshot({ path: path.join(out, 'flow-setup-autonext.png'), fullPage: true });

// 开启自动下一题后：Q 作答答对（A），约 1 秒自动跳下一题；填空的输入按键不受 Q 影响。
await page.getByTestId('start-session').click();
await page.locator('.question-card').waitFor();
await page.waitForTimeout(450);
await page.keyboard.press('q');
await waitText(page, '.question-card', '答对了');
await page.screenshot({ path: path.join(out, 'flow-answer-settings-correct.png') });
await page.waitForFunction(() => (document.querySelector('.session-progress-row')?.textContent ?? '').includes('02 / 16'), null, { timeout: 5000 });
await page.locator('.blank-answer-input').waitFor();
check(await page.locator('.blank-answer-input').inputValue() === '', '自动进入下一题后不应残留输入');
console.log('AUTO NEXT 1: reached question 02');

await page.locator('.blank-answer-input').click();
await page.locator('.blank-answer-input').fill('8');
await page.keyboard.press('q');
check((await page.locator('.blank-answer-input').inputValue()).startsWith('8'), '填空输入时 Q 不应触发作答或清空输入');
check(!(await page.locator('.answer-feedback').count()), '填空输入时 Q 不应触发提交');
await page.locator('.blank-answer-input').fill('8');
await page.keyboard.press('Enter');
await waitText(page, '.question-card', '答对了');
await page.waitForFunction(() => (document.querySelector('.session-progress-row')?.textContent ?? '').includes('03 / 16'), null, { timeout: 5000 });
await page.locator('.blank-answer-input').fill('10');
await page.keyboard.press('Enter');
await waitText(page, '.question-card', '答对了');
await page.waitForFunction(() => (document.querySelector('.session-progress-row')?.textContent ?? '').includes('04 / 16'), null, { timeout: 5000 });
console.log('AUTO NEXT 2–3: reached question 04');

// 判断题显示自定义键位 Q/W；答对后同样自动进入下一题。
check((await page.locator('.question-card .answer-option-shortcut').allInnerTexts()).join(',').includes('Q'), '判断题未显示自定义选项快捷键');
await page.keyboard.press('q');
await waitText(page, '.question-card', '答对了');
await page.waitForFunction(() => (document.querySelector('.session-progress-row')?.textContent ?? '').includes('05 / 16'), null, { timeout: 5000 });
console.log('AUTO NEXT 4: reached question 05');

// 恢复默认：键位、默认方式、反馈节奏、自动下一题全部回到初始值。
await page.goto(`${base}/#/data`, { waitUntil: 'networkidle' });
await page.getByTestId('restore-answer-defaults').click();
await waitText(page, '.toast', '答题设置已恢复默认');
check((await page.getByTestId('keybinding-option-A').innerText()).includes('A'), '恢复默认后选项 A 不是 A');
check((await page.getByTestId('keybinding-option-B').innerText()).includes('B'), '恢复默认后选项 B 不是 B');
check((await page.getByTestId('keybinding-submit-next').innerText()).includes('Enter'), '恢复默认后提交键不是 Enter');
check(await page.getByRole('radio', { name: '顺序练习', exact: true }).getAttribute('aria-checked') === 'true', '恢复默认后方式不是顺序练习');
check(await page.getByRole('radio', { name: '即时反馈', exact: true }).getAttribute('aria-checked') === 'true', '恢复默认后反馈不是即时');
check(!(await page.locator('.answer-default-switch input[type=checkbox]').isChecked()), '恢复默认后自动下一题仍开启');
console.log('RESTORE DEFAULTS: OK');

// 单独验证「提交 / 下一题」也能换键，并且在按钮刚好持有焦点时照样生效。
const alt = await makeContext();
await alt.page.goto(`${base}/#/data`, { waitUntil: 'networkidle' });
await alt.page.getByTestId('keybinding-submit-next').click();
await alt.page.keyboard.press('j');
check((await alt.page.getByTestId('keybinding-submit-next').innerText()).includes('J'), '提交 / 下一题没有改成 J');
await alt.page.getByTestId('save-answer-settings').click();
await waitText(alt.page, '.toast', '答题设置已保存');
await alt.page.reload({ waitUntil: 'networkidle' });
check((await alt.page.getByTestId('keybinding-submit-next').innerText()).includes('J'), '刷新后提交键丢失');
await alt.page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
await alt.page.getByRole('button', { name: '先载入示例题库看看' }).click();
await alt.page.waitForTimeout(650);
await alt.page.goto(`${base}/#/practice`, { waitUntil: 'networkidle' });
await alt.page.getByTestId('start-session').click();
await alt.page.locator('.question-card').waitFor();
await alt.page.waitForTimeout(450);
await alt.page.keyboard.press('a');
await waitText(alt.page, '.question-card', '答对了');
await alt.page.waitForTimeout(1350);
check((await alt.page.locator('.session-progress-row').innerText()).includes('01 / 16'), '未开启自动下一题时不应自己跳题');
await alt.page.locator('.question-card button').filter({ hasText: /标记不确定/ }).first().click();
await alt.page.waitForTimeout(350);
check((await alt.page.locator('.session-progress-row').innerText()).includes('01 / 16'), '点不确定不应让题目前进');
await alt.page.keyboard.press('j');
await waitText(alt.page, '.session-progress-row', '02 / 16');
console.log('CUSTOM SUBMIT/NEXT WITH FOCUSED BUTTON: OK');
await alt.context.close();

// 手机宽度下检查答题设置卡布局与横向溢出。
const mobile = await makeContext({ width: 390, height: 844 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
await mobile.page.goto(`${base}/#/data`, { waitUntil: 'networkidle' });
await mobile.page.locator('.answer-settings-card').scrollIntoViewIfNeeded();
const metrics = await mobile.page.evaluate(() => ({ width: window.innerWidth, scroll: document.documentElement.scrollWidth }));
check(metrics.scroll <= metrics.width, `手机端数据页出现横向溢出：${JSON.stringify(metrics)}`);
await mobile.page.locator('.answer-settings-card').screenshot({ path: path.join(out, 'mobile-data-settings.png') });
await mobile.page.locator('.answer-settings-card').scrollIntoViewIfNeeded();
await mobile.context.close();
console.log('MOBILE:', JSON.stringify(metrics));

console.log('ERRORS:', JSON.stringify(errors));
await browser.close();
if (errors.length) process.exitCode = 1;
