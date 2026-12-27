import { describe, expect, it } from 'vitest';
import { detectInstallContext, getInstallGuide } from '../src/lib/installGuide';

const ua = {
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidEdge:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
  wechatAndroid:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.50.2701(0x28003253) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN',
  wechatIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50(0x18003237) NetType/WIFI Language/zh_CN',
  qqInApp:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 QQ/9.0.70.25750',
  qqBrowser:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 MQQBrowser/14.6',
  androidWebView:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1',
  samsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  firefoxAndroid:
    'Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0',
  desktopChromium:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  desktopFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0',
  androidOtherInApp:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 DingTalk/7.6.0',
};

describe('install guide environment detection', () => {
  it('recognises Android Chrome and Edge as installable browser scenarios', () => {
    expect(detectInstallContext(ua.androidChrome, false)).toMatchObject({ scenario: 'android-chrome', label: 'Android · Chrome' });
    expect(detectInstallContext(ua.androidEdge, false)).toMatchObject({ scenario: 'android-edge', label: 'Android · Edge' });
  });

  it('puts in-app browsers before the phone operating system, including iPhone WeChat', () => {
    expect(detectInstallContext(ua.wechatAndroid, false)).toMatchObject({ scenario: 'in-app-wechat', label: '微信内置浏览器' });
    expect(detectInstallContext(ua.wechatIphone, false)).toMatchObject({ scenario: 'in-app-wechat', label: '微信内置浏览器' });
    expect(detectInstallContext(ua.qqInApp, false)).toMatchObject({ scenario: 'in-app-qq', label: 'QQ 内置浏览器' });
    expect(detectInstallContext(ua.androidOtherInApp, false)).toMatchObject({
      scenario: 'in-app-other',
      label: '钉钉内置浏览器',
      inAppName: '钉钉',
    });
  });

  it('does not mistake vendor browsers or WebViews for Chrome', () => {
    expect(detectInstallContext(ua.androidWebView, false)).toMatchObject({ scenario: 'in-app-other', label: '当前 App 内置浏览器' });
    expect(detectInstallContext(ua.qqBrowser, false).scenario).toBe('android-other');
    expect(detectInstallContext(ua.samsung, false).scenario).toBe('android-other');
    expect(detectInstallContext(ua.firefoxAndroid, false).scenario).toBe('android-other');
  });

  it('separates Safari from other iPhone browsers and handles desktop scenarios', () => {
    expect(detectInstallContext(ua.iphoneSafari, false).scenario).toBe('ios-safari');
    expect(detectInstallContext(ua.iphoneChrome, false).scenario).toBe('ios-other');
    expect(detectInstallContext(ua.desktopChromium, false).scenario).toBe('desktop-chromium');
    expect(detectInstallContext(ua.desktopFirefox, false).scenario).toBe('desktop-other');
  });

  it('treats standalone display or iPad desktop-mode touch as relevant platform facts', () => {
    expect(detectInstallContext(ua.androidChrome, true)).toMatchObject({ scenario: 'installed', label: '已安装' });
    const ipadDesktopMode = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
    expect(detectInstallContext(ipadDesktopMode, false, 5).scenario).toBe('ios-safari');
    expect(detectInstallContext(ipadDesktopMode, false, 0).scenario).toBe('desktop-other');
  });
});

describe('install guide copy', () => {
  it('explains the WeChat/QQ built-in browser detour and offers copying the link', () => {
    const wechat = getInstallGuide({ scenario: 'in-app-wechat', label: '微信内置浏览器' });
    expect(wechat.title).toContain('微信');
    expect(wechat.title).toContain('安装应用');
    expect(wechat.steps.join('')).toContain('在浏览器中打开');
    expect(wechat.steps.join('')).toContain('Chrome');
    expect(wechat.steps.join('')).toContain('Edge');
    expect(wechat.tip).toContain('复制网址');

    const qq = getInstallGuide({ scenario: 'in-app-qq', label: 'QQ 内置浏览器' });
    expect(qq.title).toContain('QQ');
    expect(qq.steps.join('')).toMatch(/浏览器打开|用其他应用打开|复制/);

    const dingtalk = getInstallGuide({ scenario: 'in-app-other', label: '钉钉内置浏览器', inAppName: '钉钉' });
    expect(dingtalk.title).toContain('钉钉');
    expect(dingtalk.summary).toContain('钉钉');
  });

  it('gives the real Chrome/Edge menu names instead of pretending there is a download button', () => {
    const chrome = getInstallGuide({ scenario: 'android-chrome', label: 'Android · Chrome' });
    expect(chrome.steps.join('')).toContain('安装应用');
    expect(chrome.steps.join('')).toContain('添加到主屏幕');
    expect(chrome.tip).toContain('复制网址');
    expect(chrome.tip).toContain('Edge');

    const edge = getInstallGuide({ scenario: 'android-edge', label: 'Android · Edge' });
    expect(edge.steps.join('')).toContain('安装应用');
    expect(edge.steps.join('')).toContain('添加到主屏幕');
    expect(edge.tip).toContain('Chrome');

    const other = getInstallGuide({ scenario: 'android-other', label: 'Android · 其他浏览器' });
    expect(other.summary).toContain('Chrome');
    expect(other.summary).toContain('Edge');
    expect(other.steps.join('')).toContain('复制网址');
  });

  it('covers iPhone Safari, other iPhone browsers and desktop install routes', () => {
    const iosSafari = getInstallGuide({ scenario: 'ios-safari', label: 'iPhone / iPad · Safari' });
    expect(iosSafari.steps.join('')).toContain('分享');
    expect(iosSafari.steps.join('')).toContain('添加到主屏幕');

    const iosOther = getInstallGuide({ scenario: 'ios-other', label: 'iPhone / iPad · 其他浏览器' });
    expect(iosOther.steps.join('')).toContain('复制链接');
    expect(iosOther.steps.join('')).toContain('Safari');
    expect(iosOther.steps.join('')).toContain('添加到主屏幕');

    const desktop = getInstallGuide({ scenario: 'desktop-chromium', label: '桌面浏览器 · Chromium' });
    expect(desktop.steps.join('')).toContain('地址栏');
    expect(desktop.steps.join('')).toContain('安装');
    expect(desktop.tip).toContain('手机');
  });

  it('reports the installed state without steps and always returns actionable guidance', () => {
    const installed = getInstallGuide({ scenario: 'installed', label: '已安装' });
    expect(installed.steps).toEqual([]);
    expect(installed.summary).toContain('独立应用');

    const guideScenarios = [
      'in-app-wechat',
      'in-app-qq',
      'in-app-other',
      'android-chrome',
      'android-edge',
      'android-other',
      'ios-safari',
      'ios-other',
      'desktop-chromium',
      'desktop-other',
    ] as const;
    for (const scenario of guideScenarios) {
      const current = getInstallGuide({ scenario, label: scenario });
      expect(current.title.length, scenario).toBeGreaterThan(4);
      expect(current.steps.length, scenario).toBeGreaterThanOrEqual(3);
      expect(current.tip.length, scenario).toBeGreaterThan(10);
    }
  });
});
