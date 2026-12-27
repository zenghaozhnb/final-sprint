import { launchE2EBrowser } from './browser.mjs';
import path from 'node:path';
import fs from 'node:fs';

const base = process.argv[2] || 'http://127.0.0.1:4173';
const out = path.resolve('artifacts/screenshots');
fs.mkdirSync(out, { recursive: true });
const browser = await launchE2EBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
const shot = async (name, fullPage = true) => { await page.screenshot({ path: path.join(out, name), fullPage }); console.log('SCREENSHOT', name); };
const mainText = async () => (await page.locator('.app-main').innerText()).replace(/\n{2,}/g, '\n').trim();
const pause = (ms = 450) => page.waitForTimeout(ms);

await page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: '先载入示例题库看看' }).click();
await pause(700);
await page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
await pause(500);
const subjectCard = await page.locator('.subject-card').first().boundingBox();
console.log('HOME SUBJECT CARD WIDTH:', subjectCard?.width ?? 0);
if (!subjectCard || subjectCard.width < 280) throw new Error('首页科目卡在桌面端被压窄');
await shot('flow-home-with-subject.png');
await page.goto(`${base}/#/practice`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: '清空' }).click();
await page.getByRole('button', { name: /计算机基础\s*4/ }).click();
await pause(150);
const startLabel = (await page.locator('.setup-summary .btn').last().innerText()).trim();
console.log('START', startLabel);
await page.locator('.setup-summary .btn').last().click();
await pause(600);
await shot('flow-session-start.png');

console.log('Q1:', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(0, 420));
await page.keyboard.press('b');
await pause(650);
console.log('Q1 FEEDBACK:', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(0, 700));
await shot('flow-session-wrong-feedback.png');
await page.keyboard.press('Enter');
await pause(500);

console.log('Q2:', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(0, 420));
await page.locator('.blank-answer-input').fill('8');
await page.keyboard.press('Enter');
await pause(650);
console.log('Q2 FEEDBACK:', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(0, 650));
await shot('flow-session-correct-feedback.png');
await page.keyboard.press('Enter');
await pause(500);

console.log('Q3:', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(0, 300));
await page.locator('.blank-answer-input').fill('10');
await page.keyboard.press('Enter');
await pause(600);
await page.keyboard.press('Enter');
await pause(500);

console.log('Q4:', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(0, 300));
const q4 = page.locator('.question-card button').filter({ hasText: /正确|错误/ }).first();
console.log('Q4 first option:', (await q4.innerText()).replace(/\n/g, ' '));
await page.keyboard.press('a');
await pause(650);
console.log('Q4 FEEDBACK:', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(0, 500));
await page.keyboard.press('Enter');
await pause(900);
console.log('AFTER FINISH URL:', page.url());
console.log('RESULT TEXT:\n', (await mainText()).slice(0, 3200));
await shot('flow-result.png');

await page.goto(`${base}/#/wrong`, { waitUntil: 'networkidle' });
await pause(500);
console.log('WRONG PAGE:\n', (await mainText()).slice(0, 3600));
await shot('flow-wrong-after.png');
console.log('WRONG BUTTONS:', await page.locator('.app-main button').evaluateAll((els) => els.map((el) => (el.innerText || '').trim().replace(/\n/g, ' ')).filter(Boolean)));
// 从错题本生成重组卷
await page.getByRole('button', { name: '重组一份错题卷' }).click();
await pause(400);
await page.getByRole('button', { name: /生成 1 道题的试卷/ }).click();
await pause(800);
console.log('PAPER DETAIL URL:', page.url());
console.log('PAPER DETAIL TEXT:\n', (await mainText()).slice(0, 2200));
await shot('flow-paper-detail.png');
await page.getByRole('button', { name: '重做这张卷' }).click();
await pause(400);
console.log('VISIBLE BUTTONS:', await page.getByRole('button').evaluateAll((els) => els.filter((el) => el.offsetParent !== null).map((el) => (el.innerText || '').trim().replace(/\n/g, ' ')).filter(Boolean)));
await shot('flow-paper-start-dialog.png');

// 在重组卷里答对，检查是否只订正、不清空错误次数
await page.locator('.question-card button').filter({ hasText: '中央处理器' }).click();
await pause(300);
await page.getByRole('button', { name: '交卷并查看结果' }).click();
await pause(950);
console.log('AFTER PAPER URL:', page.url());
console.log('PAPER RESULT FIRST:\n', (await mainText()).slice(0, 500));
await page.goto(`${base}/#/wrong`, { waitUntil: 'networkidle' });
await pause(500);
const correctedText = await mainText();
console.log('WRONG AFTER CORRECTION:\n', correctedText.slice(0, 520));
console.log('HAS CORRECTED:', correctedText.includes('其中 0 道待订正，1 道已经订正'), '| HAS COUNT 1:', correctedText.includes('1\n次错误') || correctedText.includes('1 次错误'));
await shot('flow-wrong-corrected.png');

console.log('ERRORS:', JSON.stringify(errors));
await browser.close();
if (errors.length) process.exitCode = 1;
