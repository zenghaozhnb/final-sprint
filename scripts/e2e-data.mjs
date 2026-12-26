import { launchE2EBrowser } from './browser.mjs';
import XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';
const base = process.argv[2] || 'http://127.0.0.1:4173';
const out = path.resolve('artifacts');
fs.mkdirSync(out, { recursive: true });
const browser = await launchE2EBrowser();
const errors = [];
const makePage = async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', acceptDownloads: true });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page };
};
const pause = (page, ms = 450) => page.waitForTimeout(ms);
const mainText = async (page) => (await page.locator('.app-main').innerText()).replace(/\n{2,}/g, '\n').trim();

const { page } = await makePage();
await page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: '先载入示例题库看看' }).click();
await pause(page, 700);
await page.goto(`${base}/#/practice`, { waitUntil: 'networkidle' });
await page.locator('.setup-summary .btn').last().click();
await pause(page, 650);
await page.keyboard.press('b');
await pause(page, 650);
await page.goto(`${base}/#/data`, { waitUntil: 'networkidle' });
await pause(page, 500);
console.log('DATA BEFORE:', (await mainText(page)).slice(0, 650));
let [download] = await Promise.all([
  page.waitForEvent('download'),
  page.getByRole('button', { name: '导出完整备份 (.json)' }).click(),
]);
const jsonPath = path.join(out, 'test-backup.json');
await download.saveAs(jsonPath);
console.log('JSON DOWNLOAD:', download.suggestedFilename(), fs.statSync(jsonPath).size);
const backup = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
console.log('BACKUP KEYS:', Object.keys(backup), 'questions', backup.questions?.length, 'attempts', backup.attempts?.length, 'sessions', backup.sessions?.length);
await pause(page, 400);

await page.goto(`${base}/#/wrong`, { waitUntil: 'networkidle' });
await pause(page, 450);
[download] = await Promise.all([
  page.waitForEvent('download'),
  page.getByRole('button', { name: '导出 Excel' }).click(),
]);
const xlsxPath = path.join(out, 'test-wrongbook.xlsx');
await download.saveAs(xlsxPath);
console.log('XLSX DOWNLOAD:', download.suggestedFilename(), fs.statSync(xlsxPath).size);
// The ESM build of SheetJS 0.20 does not bind Node's fs automatically.
const wb = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
console.log('XLSX SHEETS:', wb.SheetNames);
for (const name of wb.SheetNames) {
  console.log('SHEET', name, XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1 }).slice(0, 3));
}
await pause(page, 400);

// 在全新的浏览器上下文中恢复备份
const { page: page2 } = await makePage();
await page2.goto(`${base}/#/data`, { waitUntil: 'networkidle' });
await page2.locator('input[type=file][accept*="json"]').setInputFiles(jsonPath);
await pause(page2, 500);
console.log('RESTORE DIALOG VISIBLE:', await page2.getByRole('button', { name: '替换并恢复' }).isVisible().catch(() => false));
await page2.getByRole('button', { name: '替换并恢复' }).click();
await pause(page2, 1100);
console.log('AFTER RESTORE DATA:', (await mainText(page2)).slice(0, 620));
await page2.screenshot({ path: path.join(out, 'screenshots', 'flow-restored-data.png'), fullPage: true });
await page2.goto(`${base}/#/wrong`, { waitUntil: 'networkidle' });
await pause(page2, 450);
console.log('AFTER RESTORE WRONG:', (await mainText(page2)).slice(0, 230).replace(/\n/g, ' | '));

// 模板下载
const { page: page3 } = await makePage();
await page3.goto(`${base}/#/import`, { waitUntil: 'networkidle' });
const [tplDownload] = await Promise.all([
  page3.waitForEvent('download'),
  page3.getByRole('button', { name: /下载 Excel 模板/ }).click(),
]);
const tplPath = path.join(out, 'test-template.xlsx');
await tplDownload.saveAs(tplPath);
console.log('TEMPLATE DOWNLOAD:', tplDownload.suggestedFilename(), fs.statSync(tplPath).size);
const tplWb = XLSX.read(fs.readFileSync(tplPath), { type: 'buffer' });
console.log('TEMPLATE SHEETS:', tplWb.SheetNames);
for (const name of tplWb.SheetNames) {
  console.log('TEMPLATE SHEET', name, XLSX.utils.sheet_to_json(tplWb.Sheets[name], { header: 1 }).slice(0, 2));
}
console.log('ERRORS:', JSON.stringify(errors));
await browser.close();
if (errors.length) process.exitCode = 1;
