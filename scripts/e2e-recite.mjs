import { launchE2EBrowser } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';
const base = process.argv[2] || 'http://127.0.0.1:4173';
const out = path.resolve('artifacts/screenshots');
fs.mkdirSync(out, { recursive: true });
const browser = await launchE2EBrowser();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' })).newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
const pause = (ms = 450) => page.waitForTimeout(ms);
const shot = async (name) => { await page.screenshot({ path: path.join(out, name), fullPage: true }); console.log('SHOT', name); };
const visibleButtons = () => page.getByRole('button').evaluateAll((els) => els.filter((el) => el.offsetParent !== null).map((el) => (el.innerText || '').trim().replace(/\n/g, ' ')).filter(Boolean));

await page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: '先载入示例题库看看' }).click();
await pause(700);
await page.goto(`${base}/#/practice`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: '清空' }).click();
await page.getByRole('button', { name: /数据结构\s*4/ }).click();
await page.getByText('背题模式', { exact: true }).click();
await pause(250);
console.log('SETUP BUTTONS:', await visibleButtons());
await page.locator('.setup-summary .btn').last().click();
await pause(650);
console.log('RECITE Q1:\n', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(0, 500));
await shot('flow-recite-before.png');
await page.keyboard.press('Space');
await pause(600);
console.log('AFTER SPACE:\n', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(-800));
await shot('flow-recite-reveal.png');
await page.keyboard.press('3');
await pause(700);
console.log('AFTER 3 URL:', page.url());
console.log('AFTER 3 BODY END:\n', (await page.locator('body').innerText()).slice(-1000));
console.log('AFTER 3 VISIBLE BUTTONS:', await visibleButtons());
await shot('flow-recite-after-mastered.png');
const dismiss = page.getByRole('button', { name: /知道|明白|好|继续|开始/ }).filter({ hasNotText: /下一题|会|不会/ });
const dialogs = await page.locator('[role="dialog"], .modal').count();
if (dialogs > 0) {
  const btn = page.locator('[role="dialog"] button, .modal button').last();
  console.log('DIALOG BUTTON:', (await btn.innerText()).trim());
  await btn.click();
  await pause(500);
}
console.log('NEXT Q:\n', (await page.locator('.question-card').innerText()).replace(/\n{2,}/g, ' | ').slice(0, 430));
// Q2: press Space to reveal, then rate 2 (notKnow) => wrong book + error count
await page.keyboard.press('Space');
await pause(450);
await page.keyboard.press('2');
await pause(550);
console.log('AFTER Q2 RATE URL:', page.url());
if (page.url().includes('/practice/session/')) {
  console.log('Q3 HEAD:', (await page.locator('.question-card').innerText()).split('\n').slice(0, 12).join(' | '));
  await page.keyboard.press('Space'); await pause(350); await page.keyboard.press('1'); await pause(450);
  if (page.url().includes('/practice/session/')) {
    console.log('Q4 HEAD:', (await page.locator('.question-card').innerText()).split('\n').slice(0, 12).join(' | '));
    await page.keyboard.press('Space'); await pause(350); await page.keyboard.press('1'); await pause(800);
  }
}
console.log('AFTER RECITE URL:', page.url());
console.log('RECITE RESULT:\n', (await page.locator('.app-main').innerText()).replace(/\n{2,}/g, '\n').slice(0, 1500));
await shot('flow-recite-result.png');
await page.goto(`${base}/#/practice`, { waitUntil: 'networkidle' });
await pause(500);
console.log('SETUP AFTER MASTERED:\n', (await page.locator('.app-main').innerText()).replace(/\n{2,}/g, '\n').slice(0, 1300));
console.log('SETUP AFTER BUTTONS:', await visibleButtons());
console.log('ERRORS:', JSON.stringify(errors));
await browser.close();
if (errors.length) process.exitCode = 1;
