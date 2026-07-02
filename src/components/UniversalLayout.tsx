import React, { createContext, useContext, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAgent } from '../contexts/AgentContext';
import { apiService } from '../services/api';
import LayoutModeToggle from './LayoutModeToggle';
import '../styles/universal.css';

/** "Synced X min ago" from an ISO timestamp. */
function syncedLabel(iso: string | null | undefined): string {
  if (!iso) return 'Awaiting first sync';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'Synced just now';
  if (mins < 60) return `Synced ${mins} min ago`;
  const hrs = Math.round(mins / 60);
  return `Synced ${hrs} hr${hrs === 1 ? '' : 's'} ago`;
}

interface Props { children: React.ReactNode; }

/* ── Per-shell scope state ──────────────────────────────────
 * `acct` is the universal-shell topbar's account filter. 'all' means the
 * portfolio-wide view; otherwise an Agent.id. Pages read it via
 * useUniversalScope() and pass it through to portfolio API calls.
 * ─────────────────────────────────────────────────────────── */
interface ScopeContextValue {
  acct: string;
  setAcct: (v: string) => void;
}
const UniversalScopeContext = createContext<ScopeContextValue>({ acct: 'all', setAcct: () => {} });
export const useUniversalScope = () => useContext(UniversalScopeContext);

/* ── Nav ───────────────────────────────────────────────────── */
interface NavDef { key: string; path: string; label: string; icon: string; }
const NAV: NavDef[] = [
  { key: 'today',    path: '/u/today',    label: 'Today',    icon: '⚡' },
  { key: 'accounts', path: '/u/accounts', label: 'Accounts', icon: '▦' },
  { key: 'rules',    path: '/u/rules',    label: 'Rules',    icon: '⚙' },
  { key: 'activity', path: '/u/activity', label: 'Activity', icon: '↻' },
];

const TITLES: Record<string, [string, string]> = {
  '/u/today':    ['Needs attention today', 'Ranked across all accounts by money at risk'],
  '/u/accounts': ['All accounts',          'Portfolio health at a glance'],
  '/u/rules':   ['Automation rules',       'Alert first, automate once trusted'],
  '/u/activity': ['Activity log',          'Manual + automated actions across the book'],
};

/* ── Component ─────────────────────────────────────────────── */
const UniversalLayout: React.FC<Props> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { agents } = useAgent();
  const [acct, setAcct] = useState<string>('all');

  const activeKey = NAV.find(n => n.path === location.pathname)?.key ?? 'today';
  const [title, sub] = TITLES[location.pathname] ?? TITLES['/u/today'];

  // Sync freshness pill — shares cache with the Today page's last_7d query.
  const syncQuery = useQuery({
    queryKey: ['portfolio', 'kpis', 'last_7d'],
    queryFn: () => apiService.getPortfolioKpis('last_7d'),
    refetchInterval: 60_000,
  });

  const scopeTxt = useMemo(() => {
    if (location.pathname !== '/u/today') return null;
    if (acct === 'all') return `All accounts (${agents.length}) · all campaigns`;
    const a = agents.find(x => x.id === acct);
    return `${a?.name ?? acct} · all campaigns`;
  }, [acct, agents, location.pathname]);

  const scope = useMemo(() => ({ acct, setAcct }), [acct]);

  return (
    <div className="universal-app" data-shell="universal">
      <aside className="u-side">
        <div className="u-brand">
          <div className="u-logo">A</div>
          <div>
            <b>ACE</b>
            <span>Universal Ad Ops</span>
          </div>
        </div>
        <nav className="u-nav" aria-label="Universal navigation">
          {NAV.map(item => (
            <button
              key={item.key}
              type="button"
              className={activeKey === item.key ? 'active' : ''}
              onClick={() => navigate(item.path)}
              aria-current={activeKey === item.key ? 'page' : undefined}
            >
              <span className="ico">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>
        <div className="u-side-foot">
          <LayoutModeToggle variant="dark" />
          <div>{agents.length} account{agents.length === 1 ? '' : 's'} · Meta</div>
        </div>
      </aside>

      <div className="u-main">
        <header className="u-topbar">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1>{title}</h1>
              {scopeTxt && <span className="u-scope-tag">{scopeTxt}</span>}
            </div>
            <div className="sub">{sub}</div>
          </div>
          <div className="u-spacer" />
          <span className="u-pill"><span className="dot" />{syncedLabel(syncQuery.data?.synced_at)}</span>
          <select
            className="u-acct-filter"
            value={acct}
            onChange={e => setAcct(e.target.value)}
            aria-label="Filter by account"
          >
            <option value="all">All accounts ({agents.length})</option>
            {agents.map(a => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </header>

        <div className="u-content">
          <UniversalScopeContext.Provider value={scope}>
            {children}
          </UniversalScopeContext.Provider>
        </div>
      </div>
    </div>
  );
};

export default UniversalLayout;
