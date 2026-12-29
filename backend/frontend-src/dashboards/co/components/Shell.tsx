/**
 * Shell — header, sidebar, tab bar and lazy-loaded tabs of the Communications dashboard.
 * Every tab is a native view loaded as its own chunk; there are no iframes.
 */
import type { ComponentChildren, ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { initials } from '../lib/format';
import BrandMark from './BrandMark';
import EmptyState from './EmptyState';
import EnejiLoader from './EnejiLoader';
import ThemeToggle from './ThemeToggle';

export interface TabDef { id: string; label: string; icon: string; load: () => Promise<{ default: ComponentType<any> }>; }

function LazyTab({ tab, active }: { tab: TabDef; active: boolean }) {
  const [state, setState] = useState<{ Component: ComponentType<any> | null; error: boolean }>({ Component: null, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ Component: null, error: false });
    tab.load()
      .then((module) => { if (live) setState({ Component: module.default, error: false }); })
      .catch(() => { if (live) setState({ Component: null, error: true }); });
    return () => { live = false; };
  }, [tab, attempt]);
  if (state.error) {
    return <div class="card"><EmptyState tone="error" title={`${tab.label} could not be loaded`} hint="Check your connection and try again." onRetry={() => setAttempt((n) => n + 1)} /></div>;
  }
  if (!state.Component) return <EnejiLoader label={`Loading ${tab.label}…`} />;
  const Component = state.Component;
  return <Component active={active} />;
}

export interface ShellProps {
  title: string;
  roleLabel: string;
  roleIcon: string;
  name: string;
  photo?: string;
  idLine: string;
  tabs: TabDef[];
  active: string;
  visited: string[];
  badges?: Record<string, number>;
  unread?: number;
  notificationsTab?: string;
  onTab: (tab: string, view?: string) => void;
  onLogout: () => void;
  headerExtra?: ComponentChildren;
  sidebarExtra?: ComponentChildren;
  children?: ComponentChildren;
}

export default function Shell({ title, roleLabel, roleIcon, name, photo, idLine, tabs, active, visited, badges = {}, unread = 0, notificationsTab, onTab, onLogout, headerExtra, sidebarExtra, children }: ShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [brokenPhoto, setBrokenPhoto] = useState('');
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setSidebarOpen(false); menuButton.current?.focus(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  const current = tabs.find((tab) => tab.id === active) ?? tabs[0];
  useEffect(() => {
    document.title = `${unread ? `(${unread}) ` : ''}${current.label} — ${title} | EnejiStats`;
  }, [current.label, unread, title]);

  const go = (tab: string, view?: string) => { setSidebarOpen(false); onTab(tab, view); };

  return (
    <>
      <div class="co-core co-chrome">
        <a class="skip-link" href="#co-content">Skip to content</a>
        <header class="dashboard-header">
          <button type="button" class="nav-toggle" ref={menuButton} aria-label="Open menu" aria-expanded={sidebarOpen} aria-controls="co-sidebar" onClick={() => setSidebarOpen((open) => !open)}><i class="fas fa-bars" aria-hidden="true"></i></button>
          <div class="header-logo"><BrandMark /> <span class="header-label">{title}</span></div>
          <div class="header-right">
            {headerExtra}
            {notificationsTab ? (
              <button type="button" class="co-bell" onClick={() => go(notificationsTab)} aria-label={unread ? `${unread} unread notifications` : 'Notifications'}>
                <i class="fas fa-bell" aria-hidden="true"></i>{unread ? <span class="co-bell__count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span> : null}
              </button>
            ) : null}
            <ThemeToggle />
            <button type="button" class="header-logout" onClick={onLogout}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> <span class="co-hide-sm">Logout</span></button>
          </div>
        </header>

        <div class={`nav-overlay ${sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(false)}></div>

        <nav id="co-sidebar" class={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Dashboard menu">
          <div class="sidebar-header">
            <div class="sidebar-brand"><BrandMark /></div>
            <div class="sidebar-tagline">Africa's Football Intelligence Platform</div>
          </div>
          <div class="sidebar-club">
            {photo && brokenPhoto !== photo
              ? <img class="sidebar-club-badge co-avatar" src={photo} alt={`${name} photo`} decoding="async" onError={() => setBrokenPhoto(photo)} />
              : <div class="sidebar-club-badge co-avatar co-avatar--initials" aria-hidden="true">{initials(name)}</div>}
            <div class="sidebar-club-name">{name}</div>
            <div class="sidebar-club-cat">{idLine}</div>
            <span class="sidebar-verified"><i class={`fas ${roleIcon}`} aria-hidden="true"></i> {roleLabel}</span>
          </div>
          {sidebarExtra}
          <div class="sidebar-nav">
            {tabs.map((tab) => (
              <button key={tab.id} type="button" class={`sidebar-nav-item ${active === tab.id ? 'active' : ''}`} aria-current={active === tab.id ? 'page' : undefined} onClick={() => go(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i>
                <span>{tab.label}</span>
                {badges[tab.id] ? <span class="notif-badge" aria-label={`${badges[tab.id]} waiting`}>{badges[tab.id]}</span> : null}
              </button>
            ))}
            <button type="button" class="sidebar-nav-item" onClick={onLogout}>
              <i class="fas fa-sign-out-alt" aria-hidden="true"></i><span>Logout</span>
            </button>
          </div>
          <div class="sidebar-footer">© {new Date().getFullYear()} EnejiStats</div>
        </nav>
      </div>

      <main class="co-main">
        <div class="co-core co-chrome">
          <div class="tab-bar" role="tablist" aria-label="Dashboard sections">
            {tabs.map((tab) => (
              <button key={tab.id} type="button" role="tab" id={`co-tab-${tab.id}`} aria-selected={active === tab.id} aria-controls="co-content" class={`tab-btn ${active === tab.id ? 'active' : ''}`} onClick={() => go(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i> {tab.label}
                {badges[tab.id] ? <span class="tab-count">{badges[tab.id]}</span> : null}
              </button>
            ))}
          </div>
        </div>
        <div class="co-page" id="co-content" role="tabpanel" aria-labelledby={`co-tab-${current.id}`} tabIndex={-1}>
          {tabs.filter((tab) => tab.id === active || visited.includes(tab.id)).map((tab) => (
            <section key={tab.id} class="co-tab co-core" hidden={tab.id !== active} data-tab={tab.id}>
              <LazyTab tab={tab} active={tab.id === active} />
            </section>
          ))}
        </div>
      </main>
      {children}
    </>
  );
}

/** Full-page message shown when the session or the profile cannot be loaded. */
export function BlockingError({ message, onRetry, onLogout }: { message?: string; onRetry: () => void; onLogout: () => void }) {
  return (
    <div class="co-core co-blocking">
      <div class="card co-blocking__card">
        <BrandMark />
        <EmptyState tone="error" icon="fa-cloud-bolt" title="Your dashboard could not be loaded"
          hint={message || 'Your account could not be retrieved. Nothing is shown until live data is available.'} onRetry={onRetry} />
        <button type="button" class="btn btn-outline btn-sm" onClick={onLogout}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out</button>
      </div>
    </div>
  );
}
