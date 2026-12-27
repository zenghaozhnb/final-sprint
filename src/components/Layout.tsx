import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BookOpen,
  Database,
  Download,
  House,
  NotebookTabs,
  RotateCcw,
  Settings,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useInstallUi } from './InstallApp';

const NAV_ITEMS = [
  { to: '/', label: '学习首页', icon: House, end: true },
  { to: '/bank', label: '我的题库', icon: BookOpen },
  { to: '/import', label: '导入题目', icon: Upload },
  { to: '/wrong', label: '错题本', icon: NotebookTabs },
  { to: '/papers', label: '重组试卷', icon: RotateCcw },
  { to: '/data', label: '数据与设置', icon: Database },
] as const;

const MOBILE_NAV_ITEMS = NAV_ITEMS.filter((item) => item.to !== '/data');

function Brand() {
  return (
    <NavLink to="/" className="brand" aria-label="大学生期末刷刷计划 · 首页">
      <img src={`${import.meta.env.BASE_URL}pwa-192.png`} alt="" className="brand-mark" />
      <span className="brand-copy">
        <span className="brand-overline">FINAL SPRINT</span>
        <span className="brand-name">刷刷计划</span>
      </span>
    </NavLink>
  );
}

export function Layout() {
  const location = useLocation();
  const { installed, openGuide } = useInstallUi();
  // Answering is a focused, single-task flow. On phones we hand the whole
  // viewport to the session and hide the global navigation (including safe
  // areas), so nothing can cover the submit button or the answer feedback.
  const isSessionFocus = /^\/practice\/session\/[^/]+$/.test(location.pathname);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname]);

  useEffect(() => {
    document.body.classList.toggle('session-focus-mode', isSessionFocus);
    return () => document.body.classList.remove('session-focus-mode');
  }, [isSessionFocus]);

  return (
    <div className={`app-shell${isSessionFocus ? ' is-session-focus' : ''}`}>
      <aside className="sidebar">
        <Brand />
        <div className="sidebar-section-label">学习空间</div>
        <nav className="side-nav" aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={'end' in item ? item.end : false}
                className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`}
              >
                <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="sidebar-spacer" />
        {!installed ? (
          <button type="button" className="sidebar-install" onClick={openGuide} data-testid="sidebar-install">
            <span className="sidebar-install-icon">
              <Download size={18} aria-hidden="true" />
            </span>
            <span className="sidebar-install-copy">
              <strong>安装到手机 / 电脑</strong>
              <small>找不到按钮？点这里看步骤</small>
            </span>
          </button>
        ) : null}
        <div className="sidebar-note">
          <span className="sidebar-note-icon">
            <ShieldCheck size={20} aria-hidden="true" />
          </span>
          <div>
            <strong>你的题库，只属于你</strong>
            <p>本地保存 · 离线可用 · 无需登录</p>
          </div>
        </div>
        <div className="sidebar-meta">
          <span>v0.1.3</span>
          <span>MIT 开源</span>
        </div>
      </aside>

      <div className="mobile-topbar">
        <Brand />
        <div className="mobile-top-actions">
          {!installed ? (
            <button type="button" className="mobile-install" onClick={openGuide} data-testid="mobile-install">
              <Download size={15} aria-hidden="true" />
              <span>安装</span>
            </button>
          ) : null}
          <NavLink to="/data" className="icon-button mobile-settings" aria-label="数据与设置">
            <Settings size={20} aria-hidden="true" />
          </NavLink>
        </div>
      </div>

      <main className="app-main">
        <div className="app-content">
          <Outlet />
        </div>
      </main>

      <nav className="bottom-nav" aria-label="底部导航">
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={'end' in item ? item.end : false}
              className={({ isActive }) => `bottom-link${isActive ? ' is-active' : ''}`}
            >
              <Icon size={21} strokeWidth={1.9} aria-hidden="true" />
              <span>{item.label.replace('我的', '').replace('重组', '')}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
