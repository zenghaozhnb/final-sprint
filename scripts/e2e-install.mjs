import fs from 'node:fs';
import path from 'node:path';
import { launchE2EBrowser } from './browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:4173';
const out = path.resolve('artifacts/screenshots');
fs.mkdirSync(out, { recursive: true });

const UA = {
  desktopEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidWechat:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/122.0.6261.120 Mobile Safari/537.36 MicroMessenger/8.0.50.2701(0x2800323D) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
};

const browser = await launchE2EBrowser();
const checks = [];
const errors = [];

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
  checks.push(message);
}

function watch(page, label) {
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${label}: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`${label}: ${error.message}`));
}

async function mobileContext(userAgent, permissions = []) {
  return browser.newContext({
    userAgent,
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    permissions,
  });
}

async function openGuide(page, testId) {
  await page.getByTestId(testId).click();
  await page.getByTestId('install-guide').waitFor({ state: 'visible' });
  await page.waitForTimeout(200);
}

async function scenarioOf(page) {
  return page.getByTestId('install-guide').getAttribute('data-install-scenario');
}

try {
  // Desktop Edge: sidebar entry + home banner both open the guide.
  const desktop = await browser.newContext({
    userAgent: UA.desktopEdge,
    viewport: { width: 1440, height: 1000 },
    locale: 'zh-CN',
  });
  const desktopPage = await desktop.newPage();
  watch(desktopPage, 'desktop');
  await desktopPage.goto(`${base}/#/`, { waitUntil: 'networkidle' });
  await desktopPage.getByTestId('install-banner').waitFor({ state: 'visible' });
  assert(await desktopPage.getByTestId('install-banner').isVisible(), 'desktop: 首页显示安装提示条');
  assert(await desktopPage.getByTestId('sidebar-install').isVisible(), 'desktop: 侧栏显示安装入口');
  assert((await desktopPage.getByTestId('sidebar-install').innerText()).includes('安装到手机'), 'desktop: 侧栏入口文案清晰');
  await desktopPage.waitForTimeout(400);
  await desktopPage.screenshot({ path: path.join(out, 'install-desktop-home.png'), fullPage: true });
  await openGuide(desktopPage, 'sidebar-install');
  assert((await scenarioOf(desktopPage)) === 'desktop-chromium', 'desktop: 自动识别为桌面 Chromium 指南');
  assert((await desktopPage.locator('.install-steps li').count()) >= 3, 'desktop: 给出分步骤安装说明');
  await desktopPage.screenshot({ path: path.join(out, 'install-guide-desktop.png') });
  await desktopPage.getByTestId('install-guide-close').click();
  await desktop.close();

  // Android Chrome: topbar pill, banner, correct guide, copy fallback, then native prompt.
  const android = await mobileContext(UA.androidChrome, ['clipboard-read', 'clipboard-write']);
  const androidPage = await android.newPage();
  watch(androidPage, 'android-chrome');
  await androidPage.goto(`${base}/#/`, { waitUntil: 'networkidle' });
  await androidPage.getByTestId('mobile-install').waitFor({ state: 'visible' });
  assert(await androidPage.getByTestId('mobile-install').isVisible(), 'Android Chrome: 顶栏出现安装按钮');
  assert((await androidPage.getByTestId('mobile-install').innerText()).includes('安装'), 'Android Chrome: 顶栏按钮文字为「安装」');
  assert(await androidPage.getByTestId('install-banner').isVisible(), 'Android Chrome: 首页显示安装提示条');
  const mobileMetrics = await androidPage.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  assert(mobileMetrics.width === 390 && mobileMetrics.scroll <= 390, `Android Chrome: 首页无横向溢出 ${JSON.stringify(mobileMetrics)}`);
  await androidPage.waitForTimeout(400);
  await androidPage.screenshot({ path: path.join(out, 'install-mobile-home.png') });
  await openGuide(androidPage, 'mobile-install');
  assert((await scenarioOf(androidPage)) === 'android-chrome', 'Android Chrome: 自动识别为 Chrome 指南');
  let guideText = await androidPage.getByTestId('install-guide').innerText();
  assert(guideText.includes('安装应用') && guideText.includes('添加到主屏幕'), 'Android Chrome: 同时说明「安装应用」与「添加到主屏幕」两种叫法');
  assert(guideText.includes('Chrome'), 'Android Chrome: 指引提到当前浏览器');
  await androidPage.screenshot({ path: path.join(out, 'install-guide-android-chrome.png') });
  await androidPage.getByTestId('install-guide-copy').click();
  await androidPage.locator('.toast').filter({ hasText: '网址已复制' }).waitFor({ state: 'visible' });
  assert(true, 'Android Chrome: 「复制网址」给成功的 toast 反馈');
  await androidPage.getByTestId('install-guide-close').click();
  await androidPage.waitForTimeout(250);
  await androidPage.getByTestId('install-banner-button').click();
  await androidPage.getByTestId('install-guide').waitFor({ state: 'visible' });
  assert((await scenarioOf(androidPage)) === 'android-chrome', 'Android Chrome: 首页提示条打开同一场景指南');
  await androidPage.getByTestId('install-guide-close').click();

  const prevented = await androidPage.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    window.__installPromptCalled = false;
    event.prompt = async () => {
      window.__installPromptCalled = true;
    };
    event.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert(prevented === true, 'Android Chrome: 捕获 beforeinstallprompt 并接管安装入口');
  await androidPage.waitForFunction(() => document.querySelector('.install-banner-hint')?.textContent?.includes('当前浏览器支持一键安装'));
  await androidPage.getByTestId('install-banner-button').click();
  await androidPage.getByTestId('install-guide-install-now').waitFor({ state: 'visible' });
  assert(
    await androidPage.getByTestId('install-guide').getByText('当前浏览器支持一键安装', { exact: true }).isVisible(),
    'Android Chrome: 可安装时显示一键安装卡片',
  );
  await androidPage.waitForTimeout(300); // let the dialog's 160ms fade-in finish before the docs screenshot
  await androidPage.screenshot({ path: path.join(out, 'install-guide-one-click.png') });
  await androidPage.getByTestId('install-guide-install-now').click();
  await androidPage.waitForFunction(() => window.__installPromptCalled === true);
  assert(true, 'Android Chrome: 点击「立即安装」会调用浏览器安装提示');
  await androidPage.locator('.toast').filter({ hasText: '正在安装' }).waitFor({ state: 'visible' });
  assert(true, 'Android Chrome: 接受安装后给出继续指引');
  await androidPage.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await androidPage.waitForFunction(() => document.querySelector('[data-testid="install-guide"]')?.getAttribute('data-install-scenario') === 'installed');
  await androidPage.waitForTimeout(250);
  assert((await androidPage.getByTestId('install-banner').count()) === 0, 'Android Chrome: 安装完成后安装提示条消失');
  assert((await androidPage.getByTestId('mobile-install').count()) === 0, 'Android Chrome: 安装完成后顶栏安装入口消失');
  assert((await androidPage.getByTestId('install-guide').innerText()).includes('已经是独立应用'), 'Android Chrome: 安装完成后指南改为已安装状态');
  await androidPage.screenshot({ path: path.join(out, 'install-guide-installed.png') });
  await androidPage.getByTestId('install-guide-close').click();
  await android.close();

  // Android WeChat: make it obvious that the in-app browser has no install button.
  const wechat = await mobileContext(UA.androidWechat);
  const wechatPage = await wechat.newPage();
  watch(wechatPage, 'android-wechat');
  await wechatPage.goto(`${base}/#/`, { waitUntil: 'networkidle' });
  assert(await wechatPage.getByTestId('mobile-install').isVisible(), 'Android 微信: 仍能看到安装入口（进入后给转浏览器指引）');
  await wechatPage.getByTestId('mobile-install').click();
  await wechatPage.getByTestId('install-guide').waitFor({ state: 'visible' });
  assert((await scenarioOf(wechatPage)) === 'in-app-wechat', 'Android 微信: 自动识别为微信内置浏览器');
  guideText = await wechatPage.getByTestId('install-guide').innerText();
  const wechatDialogText = await wechatPage.getByRole('dialog').innerText();
  assert(wechatDialogText.includes('微信里没有「安装应用」按钮'), 'Android 微信: 标题直接解释为什么找不到安装按钮');
  assert(guideText.includes('在浏览器中打开') && guideText.includes('Chrome') && guideText.includes('Edge'), 'Android 微信: 指令为先在浏览器中打开，再换 Chrome / Edge');
  assert((await wechatPage.getByTestId('install-guide-install-now').count()) === 0, 'Android 微信: 不显示不可用的一键安装按钮（未收到可安装事件时）');
  await wechatPage.waitForTimeout(250);
  await wechatPage.screenshot({ path: path.join(out, 'install-guide-wechat.png') });
  await wechat.close();

  // iPhone Safari: share sheet route, not a Chrome menu.
  const iphone = await mobileContext(UA.iphoneSafari);
  const iphonePage = await iphone.newPage();
  watch(iphonePage, 'iphone-safari');
  await iphonePage.goto(`${base}/#/`, { waitUntil: 'networkidle' });
  await iphonePage.getByTestId('mobile-install').click();
  await iphonePage.getByTestId('install-guide').waitFor({ state: 'visible' });
  assert((await scenarioOf(iphonePage)) === 'ios-safari', 'iPhone Safari: 自动识别为 Safari');
  guideText = await iphonePage.getByTestId('install-guide').innerText();
  assert(guideText.includes('分享') && guideText.includes('添加到主屏幕'), 'iPhone Safari: 指引走分享 → 添加到主屏幕');
  await iphonePage.waitForTimeout(250);
  await iphonePage.screenshot({ path: path.join(out, 'install-guide-iphone.png') });
  await iphone.close();
} catch (error) {
  errors.push(String(error instanceof Error ? error.stack || error.message : error));
} finally {
  await browser.close();
}

console.log(`Install checks passed: ${checks.length}`);
for (const check of checks) console.log(`  ✓ ${check}`);
if (errors.length) {
  console.error('ERRORS:', JSON.stringify(errors, null, 2));
  process.exitCode = 1;
}
