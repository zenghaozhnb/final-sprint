import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BookOpen,
  Database,
  House,
  NotebookTabs,
  RotateCcw,
  Settings,
  ShieldCheck,
  Upload,
} from 'lucide-react';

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

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname]);

  return (
    <div className="app-shell">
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
          <span>v0.1.0</span>
          <span>MIT 开源</span>
        </div>
      </aside>

      <div className="mobile-topbar">
        <Brand />
        <NavLink to="/data" className="icon-button mobile-settings" aria-label="数据与设置">
          <Settings size={20} aria-hidden="true" />
        </NavLink>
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
