export type InstallScenario =
  | 'installed'
  | 'in-app-wechat'
  | 'in-app-qq'
  | 'in-app-other'
  | 'ios-safari'
  | 'ios-other'
  | 'android-chrome'
  | 'android-edge'
  | 'android-other'
  | 'desktop-chromium'
  | 'desktop-other';

export interface InstallContext {
  scenario: InstallScenario;
  label: string;
  /** Present when the page is opened in a known app's embedded browser. */
  inAppName?: string;
}

export interface InstallGuide {
  title: string;
  summary: string;
  steps: string[];
  tip: string;
}

interface KnownInApp {
  pattern: RegExp;
  name: string;
  scenario: 'in-app-wechat' | 'in-app-qq' | 'in-app-other';
}

const KNOWN_IN_APPS: KnownInApp[] = [
  { pattern: /MicroMessenger/i, name: '微信', scenario: 'in-app-wechat' },
  { pattern: /(?:^|\s)QQ\/\d/i, name: 'QQ', scenario: 'in-app-qq' },
  { pattern: /Weibo/i, name: '微博', scenario: 'in-app-other' },
  { pattern: /DingTalk/i, name: '钉钉', scenario: 'in-app-other' },
  { pattern: /AlipayClient/i, name: '支付宝', scenario: 'in-app-other' },
  { pattern: /aweme|BytedanceWebview/i, name: '抖音', scenario: 'in-app-other' },
  { pattern: /XiaoHongShu/i, name: '小红书', scenario: 'in-app-other' },
  { pattern: /Lark|Feishu/i, name: '飞书', scenario: 'in-app-other' },
  { pattern: /baiduboxapp/i, name: '百度 App', scenario: 'in-app-other' },
  { pattern: /QQBrowser.*QQ\//i, name: 'QQ', scenario: 'in-app-qq' },
];

function isAndroidOtherBrowser(userAgent: string): boolean {
  return /SamsungBrowser|HuaweiBrowser|HMSCore|MiuiBrowser|XiaoMi|VivoBrowser|HeyTapBrowser|UCBrowser|Quark|MQQBrowser|360 Aphone Browser|DuckDuckGo|Firefox\/|FxiOS|OPR\/|Opera/i.test(
    userAgent,
  );
}

/**
 * Classify the browser shell the visitor is using so the install dialog can show
 * the route that actually exists there. A Chrome/Edge menu only exposes an
 * install item on supported browsers; WeChat/QQ WebViews have no such item.
 */
export function detectInstallContext(userAgent: string, standalone = false, maxTouchPoints = 0): InstallContext {
  if (standalone) return { scenario: 'installed', label: '已安装' };

  const inApp = KNOWN_IN_APPS.find((item) => item.pattern.test(userAgent));
  if (inApp) {
    const label = inApp.scenario === 'in-app-wechat' ? '微信内置浏览器' : inApp.scenario === 'in-app-qq' ? 'QQ 内置浏览器' : `${inApp.name}内置浏览器`;
    return { scenario: inApp.scenario, label, inAppName: inApp.name };
  }
  if (/;\s*wv\)/i.test(userAgent)) {
    return { scenario: 'in-app-other', label: '当前 App 内置浏览器' };
  }

  const ios = /iPad|iPhone|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
  if (ios) {
    const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|YaBrowser|Brave/i.test(userAgent);
    if (/Safari\//i.test(userAgent) && !otherBrowser) {
      return { scenario: 'ios-safari', label: 'iPhone / iPad · Safari' };
    }
    return { scenario: 'ios-other', label: 'iPhone / iPad · 其他浏览器' };
  }

  if (/Android/i.test(userAgent)) {
    if (/EdgA\//i.test(userAgent)) return { scenario: 'android-edge', label: 'Android · Edge' };
    if (/Chrome\/\d/i.test(userAgent) && !isAndroidOtherBrowser(userAgent)) {
      return { scenario: 'android-chrome', label: 'Android · Chrome' };
    }
    return { scenario: 'android-other', label: 'Android · 其他浏览器' };
  }

  const desktopChromium =
    /Edg\/|Chrome\/|Chromium\//i.test(userAgent) && !/OPR\/|Opera|Firefox\//i.test(userAgent);
  if (desktopChromium) return { scenario: 'desktop-chromium', label: '桌面浏览器 · Chromium' };
  return { scenario: 'desktop-other', label: '桌面 · 其他浏览器' };
}

export function getInstallGuide(context: InstallContext): InstallGuide {
  switch (context.scenario) {
    case 'installed':
      return {
        title: '已经装好了',
        summary: '你正以独立应用的方式打开刷刷计划，不需要再安装。',
        steps: [],
        tip: '从主屏幕图标打开时不会显示浏览器地址栏，体验更完整。',
      };

    case 'in-app-wechat':
      return {
        title: '微信里没有「安装应用」按钮',
        summary: '你现在是在微信内置浏览器中打开页面，它不能把网页安装成手机应用。先换到 Chrome 或 Edge，再安装。',
        steps: [
          '点右上角「···」；',
          '选择「在浏览器中打开」；如果弹出浏览器列表，优先选 Chrome 或 Edge；',
          '在新打开的浏览器里回到本页，点页面顶部的「安装」按钮，按提示完成。',
        ],
        tip: '如果右上角没有「在浏览器中打开」，先点本页的「复制网址」，再打开 Chrome 或 Edge，把网址粘贴到顶部地址栏。',
      };

    case 'in-app-qq':
      return {
        title: 'QQ 里没有「安装应用」按钮',
        summary: '你现在是在 QQ 内置浏览器中打开页面，它不能把网页安装成手机应用。先换到 Chrome 或 Edge，再安装。',
        steps: [
          '点右上角「···」；',
          '选择「在浏览器打开」或「用其他应用打开」；如果没有这两个选项，选「复制链接」；',
          '用 Chrome 或 Edge 打开这个网址，回到本页点顶部的「安装」按钮。',
        ],
        tip: 'QQ 的「用其他应用打开」不一定直接给浏览器；点本页「复制网址」后粘贴到 Chrome 或 Edge 最稳妥。',
      };

    case 'in-app-other': {
      const appName = context.inAppName ?? '当前 App';
      return {
        title: `${appName}里没有「安装应用」按钮`,
        summary: `你现在是在${appName}的内置浏览器中打开页面，它通常不能把网页安装成手机应用。先换到 Chrome 或 Edge，再安装。`,
        steps: [
          '点右上角菜单（「···」或「⋮」），找「在浏览器中打开」；如果没有，选择「复制链接」；',
          '打开手机上的 Chrome 或 Edge，把网址粘贴到顶部地址栏并访问；',
          '回到本页，点页面顶部的「安装」按钮，按提示完成。',
        ],
        tip: '内置浏览器不是手机浏览器，里面找不到「安装应用」是正常的；换到 Chrome 或 Edge 后再试。',
      };
    }

    case 'ios-safari':
      return {
        title: '用 Safari 添加到主屏幕',
        summary: 'iPhone / iPad 上的 Safari 可以把网页装到主屏幕，而且会像 App 一样独立打开。',
        steps: [
          '确认当前是 Safari（不是微信、QQ 或其他浏览器）；',
          '点屏幕底部中间的「分享」按钮（方框带向上箭头）；',
          '往下滑，点「添加到主屏幕」；',
          '确认名称后点右上角「添加」。',
        ],
        tip: '如果页面底部没有工具栏，轻点一下屏幕底部让工具栏出现，再点中间的分享按钮。',
      };

    case 'ios-other':
      return {
        title: 'iPhone 上请用 Safari 安装',
        summary: 'Chrome、Edge、QQ、微信等 iPhone 浏览器不能直接添加独立应用到主屏幕，需要先换到 Safari。',
        steps: [
          '点当前浏览器的菜单或分享按钮，选择「复制链接」或「拷贝」；',
          '打开手机上的 Safari；',
          '把网址粘贴到顶部地址栏并访问；',
          '点底部「分享」→「添加到主屏幕」→「添加」。',
        ],
        tip: '主屏幕上的图标要从 Safari 添加，不是从当前浏览器添加。',
      };

    case 'android-chrome':
      return {
        title: '在 Chrome 里把它装成 App',
        summary: '你已经在 Chrome 里。打开 Chrome 菜单，就能看到安装或添加到主屏幕的入口（不同版本叫法略有不同）。',
        steps: [
          '点页面右上角的「⋮」（三个竖点）；',
          '在菜单里找「安装应用」，或「添加到主屏幕」→「安装」；有些版本会在顶部地址栏右侧显示「安装」小图标；',
          '点击「安装」并确认。回到桌面，找到「刷刷计划」图标。',
        ],
        tip: '如果菜单里没有这两项：先点本页的「复制网址」，用 Edge 再试；或检查是否在无痕模式打开（无痕模式不支持安装）。',
      };

    case 'android-edge':
      return {
        title: '在 Edge 里把它装成 App',
        summary: '你已经在 Edge 里。安装入口在浏览器菜单中，不同版本可能叫「安装应用」或「添加到主屏幕」。',
        steps: [
          '点浏览器菜单按钮（通常是右下角三条横线「≡」，或右上角「⋮」）；',
          '找「安装应用」或「添加到主屏幕」→「安装」；',
          '确认安装。回到桌面，找到「刷刷计划」图标。',
        ],
        tip: '如果菜单里没有：点本页的「复制网址」，换 Chrome 再试；并确认不是无痕模式。',
      };

    case 'android-other':
      return {
        title: '当前 Android 浏览器可能不支持安装应用',
        summary: '你现在的浏览器可能只能收藏网页，不一定能把它装成独立 App。最稳的方式是换到 Chrome 或 Edge。',
        steps: [
          '点本页的「复制网址」；',
          '打开手机上的 Chrome 或 Edge，把网址粘贴到顶部地址栏并访问；',
          '点页面顶部的「安装」，按本页提示完成；',
          '如果想先试当前浏览器：菜单通常在右上角或右下角，选项可能叫「添加到桌面 / 添加到主屏幕」；只生成网页快捷方式也能打开，但可能仍有地址栏。',
        ],
        tip: '桌面图标打开后仍有地址栏，多半只是网页快捷方式；想获得独立 App 体验，请用 Chrome 或 Edge 的「安装应用」。',
      };

    case 'desktop-chromium':
      return {
        title: '在电脑上把刷刷计划装成桌面应用',
        summary: 'Chrome / Edge 可以把网页安装到桌面，用独立窗口打开。手机安装则用手机上的 Chrome 或 Edge 打开本页。',
        steps: [
          '看地址栏右侧是否有「安装」图标（像一台显示器带向下箭头）；有的话点它并确认；',
          '也可以点浏览器右上角菜单：Chrome 找「投放、保存和分享」→「安装页面为应用」（或菜单里的「安装大学生期末刷刷计划」）；Edge 找「应用」→「安装此站点为应用」；',
          '确认安装后，可以从桌面或开始菜单启动。',
        ],
        tip: '手机安装不能用这台电脑代替；请在手机上打开本页，再点页面上的「安装」按钮。',
      };

    case 'desktop-other':
      return {
        title: '用 Chrome 或 Edge 打开本页再安装',
        summary: '当前电脑浏览器不一定支持把网页安装成桌面应用，手机安装同样需要在手机浏览器里完成。',
        steps: [
          '点本页的「复制网址」；',
          '在电脑上用 Chrome 或 Edge 打开这个地址（手机上则用手机 Chrome / Edge 打开）；',
          '在 Chrome 或 Edge 里打开本页后，页面顶部会出现「安装」按钮，点它并按提示操作。',
        ],
        tip: '如果你只是想在手机上使用，把网址发到手机后用手机 Chrome 或 Edge 打开；在微信/QQ 里打开是不会出现安装按钮的。',
      };
  }
}
