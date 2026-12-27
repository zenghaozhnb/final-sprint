import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  CheckCircle2,
  CircleAlert,
  Copy,
  Download,
  Info,
  LoaderCircle,
  Smartphone,
} from 'lucide-react';
import { detectInstallContext, getInstallGuide, type InstallContext } from '../lib/installGuide';
import { Modal } from './ui';
import { useToast } from './Toast';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface InstallUiValue {
  installed: boolean;
  canPrompt: boolean;
  openGuide: () => void;
}

const InstallUiContext = createContext<InstallUiValue | null>(null);

function isStandaloneNow(): boolean {
  try {
    const displayMode = window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    return displayMode || iosStandalone;
  } catch {
    return false;
  }
}

/** Origin + path, without the hash route. Used for the copy-link fallback. */
function siteUrl(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

async function copySiteLink(): Promise<boolean> {
  const url = siteUrl();
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // Clipboard API can be blocked in an in-app browser; fall through to the selection fallback.
  }
  try {
    const area = document.createElement('textarea');
    area.value = url;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function InstallGuideDialog({
  open,
  onClose,
  environment,
  guide,
  canPrompt,
  installing,
  onPrompt,
  onCopy,
}: {
  open: boolean;
  onClose: () => void;
  environment: InstallContext;
  guide: ReturnType<typeof getInstallGuide>;
  canPrompt: boolean;
  installing: boolean;
  onPrompt: () => void;
  onCopy: () => void;
}) {
  const isInstalled = environment.scenario === 'installed';
  const isInApp = environment.scenario.startsWith('in-app-');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={guide.title}
      description={
        <span className="install-guide-label">
          <Smartphone size={14} aria-hidden="true" />
          {environment.label}
        </span>
      }
      size="md"
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose} data-testid="install-guide-close">
          我知道了
        </button>
      }
    >
      <div className="install-guide" data-install-scenario={environment.scenario} data-testid="install-guide">
        {isInstalled ? (
          <div className="install-installed-note">
            <span className="install-installed-icon">
              <CheckCircle2 size={22} aria-hidden="true" />
            </span>
            <div>
              <strong>已经是独立应用</strong>
              <p>从主屏幕的「刷刷计划」图标打开时，这个页面不会出现浏览器地址栏。</p>
            </div>
          </div>
        ) : (
          <p className={`install-guide-summary${isInApp ? ' is-warning' : ''}`}>
            {isInApp ? <CircleAlert size={19} aria-hidden="true" /> : null}
            <span>{guide.summary}</span>
          </p>
        )}

        {canPrompt && !isInstalled ? (
          <div className="install-ready">
            <span className="install-ready-icon">
              <Download size={22} aria-hidden="true" />
            </span>
            <div className="install-ready-copy">
              <strong>当前浏览器支持一键安装</strong>
              <p>点「立即安装」，然后在浏览器弹出的确认框里点「安装」。</p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={installing}
              onClick={onPrompt}
              data-testid="install-guide-install-now"
            >
              {installing ? (
                <LoaderCircle size={17} className="spin" aria-hidden="true" />
              ) : (
                <Download size={17} aria-hidden="true" />
              )}
              {installing ? '正在准备…' : '立即安装'}
            </button>
          </div>
        ) : null}

        {guide.steps.length > 0 ? (
          <div className="install-steps-block">
            <div className="install-steps-title">
              {canPrompt && !isInstalled
                ? '也可以按下面的步骤手动安装'
                : isInApp
                  ? '请按这个路线换到手机浏览器'
                  : '按这几步操作'}
            </div>
            <ol className="install-steps">
              {guide.steps.map((step, index) => (
                <li key={index}>
                  <span className="install-step-number">{index + 1}</span>
                  <p>{step}</p>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {guide.tip ? (
          <div className="install-tip">
            <Info size={17} aria-hidden="true" />
            <p>{guide.tip}</p>
          </div>
        ) : null}

        {!isInstalled ? (
          <div className="install-link-row">
            <div className="install-link-copy">
              <span>本页网址</span>
              <code>{siteUrl()}</code>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onCopy} data-testid="install-guide-copy">
              <Copy size={15} aria-hidden="true" />
              复制网址
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

export function InstallProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState(isStandaloneNow);
  const [justInstalled, setJustInstalled] = useState(false);
  const [open, setOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      // Keep Chrome's native mini-infobar from interrupting; our visible
      // "安装" entry and guide own the flow instead.
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setJustInstalled(true);
      toast('安装完成。请回到主屏幕，点「刷刷计划」图标打开。', 'success');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    let media: MediaQueryList | null = null;
    const onDisplayModeChange = () => {
      const nowStandalone = isStandaloneNow();
      setStandalone(nowStandalone);
      if (nowStandalone) setDeferredPrompt(null);
    };
    try {
      media = window.matchMedia('(display-mode: standalone)');
      media.addEventListener?.('change', onDisplayModeChange);
    } catch {
      // Older browsers still get the manual guide.
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      media?.removeEventListener?.('change', onDisplayModeChange);
    };
  }, [toast]);

  const installed = standalone || justInstalled;
  const canPrompt = Boolean(deferredPrompt) && !installed;

  const environment = useMemo<InstallContext>(
    () => detectInstallContext(navigator.userAgent, installed, navigator.maxTouchPoints || 0),
    [installed],
  );
  const guide = useMemo(() => getInstallGuide(environment), [environment]);

  const openGuide = useCallback(() => setOpen(true), []);
  const closeGuide = useCallback(() => setOpen(false), []);

  async function promptInstall() {
    if (!deferredPrompt) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        toast('正在安装。完成后回到主屏幕，点「刷刷计划」图标打开。', 'success');
      } else {
        toast('已取消一键安装。也可以按下面的步骤手动添加。', 'info');
      }
      setDeferredPrompt(null);
    } catch {
      toast('没有成功调起安装窗口，请按下面的步骤手动添加。', 'error');
    } finally {
      setInstalling(false);
    }
  }

  async function handleCopy() {
    const copied = await copySiteLink();
    if (copied) {
      toast('网址已复制。打开 Chrome 或 Edge，把网址粘贴到地址栏打开。', 'success');
    } else {
      toast(`复制失败，请手动输入本页网址：${siteUrl()}`, 'error');
    }
  }

  const value = useMemo<InstallUiValue>(
    () => ({ installed, canPrompt, openGuide }),
    [installed, canPrompt, openGuide],
  );

  return (
    <InstallUiContext.Provider value={value}>
      {children}
      <InstallGuideDialog
        open={open}
        onClose={closeGuide}
        environment={environment}
        guide={guide}
        canPrompt={canPrompt}
        installing={installing}
        onPrompt={promptInstall}
        onCopy={handleCopy}
      />
    </InstallUiContext.Provider>
  );
}

export function useInstallUi(): InstallUiValue {
  const value = useContext(InstallUiContext);
  if (!value) throw new Error('useInstallUi must be used inside InstallProvider');
  return value;
}

export function InstallBanner() {
  const { installed, canPrompt, openGuide } = useInstallUi();
  if (installed) return null;

  return (
    <section className="install-banner" aria-label="安装到手机或电脑" data-testid="install-banner">
      <span className="install-banner-icon">
        <Smartphone size={21} aria-hidden="true" />
      </span>
      <div className="install-banner-copy">
        <strong>找不到「安装应用」按钮？</strong>
        <p>装到手机主屏幕或电脑桌面，像 App 一样独立打开。点这里，按你当前的微信、QQ、Chrome 或 Edge 看对应步骤。</p>
      </div>
      <div className="install-banner-side">
        <span className="install-banner-hint">
          <Download size={14} aria-hidden="true" />
          {canPrompt ? '当前浏览器支持一键安装' : '分浏览器步骤指引'}
        </span>
        <button type="button" className="btn btn-primary btn-sm" onClick={openGuide} data-testid="install-banner-button">
          <Download size={16} aria-hidden="true" />
          查看安装步骤
        </button>
      </div>
    </section>
  );
}
