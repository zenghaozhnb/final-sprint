import path from 'node:path';
import { launchE2EBrowser } from './browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:4173';
const out = path.resolve('docs/screenshots');
const browser = await launchE2EBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: '先载入示例题库看看' }).click();
await page.waitForTimeout(5200);
await page.goto(`${base}/#/`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(out, 'desktop-home.png'), fullPage: true });
await page.goto(`${base}/#/bank`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(out, 'desktop-bank.png'), fullPage: true });
await page.goto(`${base}/#/practice`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(out, 'desktop-setup.png'), fullPage: true });
console.log('captured home, bank, setup; errors:', errors.length);
await browser.close();
if (errors.length) {
  console.error(errors);
  process.exitCode = 1;
}
