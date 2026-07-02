import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAgent } from '../contexts/AgentContext';
import { useDateRange, DatePreset } from '../contexts/DateRangeContext';
import { apiService } from '../services/api';
import AIChatPanel from './AIChatPanel';
import LayoutModeToggle from './LayoutModeToggle';
import { useCampaignsSyncStatus } from '../hooks/queries';

/* ─── Types ──────────────────────────────────────────────────────────────── */

interface NavGroup {
  label: string;
  items: { icon: string; label: string; path: string; badge?: number }[];
}

interface LayoutProps {
  children: React.ReactNode;
}

/* ─── JWT helper ─────────────────────────────────────────────────────────── */

function parseToken(token: string | null): { email: string; role: string } | null {
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return { email: payload.email ?? payload.sub ?? '', role: payload.role ?? 'USER' };
  } catch { return null; }
}

function getInitials(email: string): string {
  const parts = email.split('@')[0].split(/[._-]/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return email.substring(0, 2).toUpperCase();
}

function getFirstName(email: string): string {
  const name = email.split('@')[0].split(/[._-]/)[0];
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function timeAgo(dateStr?: string): string {
  if (!dateStr) return 'never';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

/* ─── Date range config ──────────────────────────────────────────────────── */

const dateRangeOptions: { label: string; value: DatePreset }[] = [
  { label: 'Today', value: 'today' },
  { label: 'Yesterday', value: 'yesterday' },
  { label: '7 Days', value: 'last_7d' },
  { label: '30 Days', value: 'last_30d' },
  { label: 'This Month', value: 'this_month' },
];

/* ─── Page title map ─────────────────────────────────────────────────────── */

const pageTitles: Record<string, string> = {
  '/action-center': "Today's Overview",
  '/performance': 'Performance',
  '/campaigns': 'Campaigns',
  '/ad-sets': 'Ad Sets',
  '/ads': 'Ads',
  '/audiences': 'Audiences',
  '/top-creatives': 'Top Creatives',
  '/creative-studio': 'Creative Studio',
  '/pixel-events': 'Pixel & Events',
  '/settings': 'Settings',
  '/agents': 'Agents',
  '/users': 'Users',
  '/dashboard': 'Dashboard',
};

/* ─── Nav config ─────────────────────────────────────────────────────────── */

const navGroups: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { icon: '⚡', label: 'Action Center', path: '/action-center' },
      { icon: '📊', label: 'Performance', path: '/performance' },
    ],
  },
  {
    label: 'Campaigns',
    items: [
      { icon: '🗂', label: 'Campaigns', path: '/campaigns' },
      { icon: '📦', label: 'Ad Sets', path: '/ad-sets' },
      { icon: '📢', label: 'Ads', path: '/ads' },
      { icon: '👥', label: 'Audiences', path: '/audiences' },
    ],
  },
  {
    label: 'Creative',
    items: [
      { icon: '🎨', label: 'Top Creatives', path: '/top-creatives' },
      { icon: '✨', label: 'Creative Studio', path: '/creative-studio' },
    ],
  },
  {
    label: 'System',
    items: [
      { icon: '🔌', label: 'Pixel & Events', path: '/pixel-events' },
      { icon: '⚙', label: 'Settings', path: '/settings' },
    ],
  },
];

/* ─── Component ──────────────────────────────────────────────────────────── */

const Layout: React.FC<LayoutProps> = ({ children }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [actionCount, setActionCount] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { agents, selectedAgent, setSelectedAgent } = useAgent();
  const { datePreset, setDatePreset } = useDateRange();

  // Sync metadata observed from the shared campaigns cache. Updates without
  // re-fetching whenever the cache changes (e.g. after Refresh or after the
  // 5-min stale interval triggers a background re-validation).
  const sync = useCampaignsSyncStatus(selectedAgent?.id, datePreset);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (refreshing || !selectedAgent?.id) return;
    setRefreshing(true);
    try {
      // Step 1: tell the agent to do an immediate Meta sync. Without this,
      // Refresh would only re-read Mongo and could still show stale data.
      // Failure here isn't fatal — we still invalidate the frontend cache
      // so any newer data already in Mongo gets pulled.
      try {
        await apiService.triggerSync(selectedAgent.id);
      } catch {
        // The agent sync may time out on cold caches; the scheduled loop
        // will catch up. Don't block the refresh on this.
      }
      // Step 2: invalidate every dashboard-related query. TanStack Query
      // refetches them on next observer mount; visible pages refetch now.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['campaigns'] }),
        queryClient.invalidateQueries({ queryKey: ['breakdown'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['optimization'] }),
        queryClient.invalidateQueries({ queryKey: ['pixel-quality'] }),
      ]);
    } finally {
      setTimeout(() => setRefreshing(false), 400);
    }
  };

  // Fetch action count for badge
  useEffect(() => {
    if (!selectedAgent) return;
    const fetchActionCount = async () => {
      try {
        // Get campaigns to find ones with data
        const res = await apiService.getHierarchicalCampaigns(selectedAgent.id, 'last_7d');
        const campaigns = res.data?.data?.campaigns || res.data?.campaigns || [];
        const withData = campaigns.filter((c: any) =>
          (c.ad_sets || []).some((as: any) => as.performance_metrics?.spend)
        );
        if (withData.length === 0) return;

        // Run optimization on ALL campaigns with data and merge counts (matches ActionCenter logic)
        const allRecs: any[] = [];
        const results = await Promise.allSettled(
          withData.map((c: any) =>
            apiService.runOptimizationAnalysis(selectedAgent.id, c.id, ['all'], false)
          )
        );
        for (const r of results) {
          if (r.status === 'fulfilled') {
            const recs = r.value.data?.recommendations || r.value.data?.results?.recommendations || [];
            allRecs.push(...recs);
          }
        }
        setActionCount(allRecs.length);
      } catch {
        // silently fail — badge just won't show
      }
    };
    fetchActionCount();
  }, [selectedAgent]);

  const user = useMemo(
    () => parseToken(localStorage.getItem('access_token')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [localStorage.getItem('access_token')]
  );

  const isActive = (path: string) =>
    location.pathname === path || location.pathname.startsWith(path + '/');

  const handleLogout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    navigate('/login');
  };

  const currentTitle =
    pageTitles[location.pathname] ||
    Object.entries(pageTitles).find(([path]) => location.pathname.startsWith(path))?.[1] ||
    'Dashboard';

  /* ── Store tag ── */
  const renderStoreTag = () => (
    <div className="relative mx-3 mb-4">
      <button
        onClick={() => setWsDropdownOpen(!wsDropdownOpen)}
        className="w-full px-3 py-[10px] bg-[#F7F7F5] border border-[#E8E7E3] rounded-[10px] text-left"
      >
        <div className="text-[10px] text-[#AEADA8] font-medium uppercase tracking-[0.08em] mb-[3px]">Store</div>
        <div className="text-[13px] font-semibold text-[#111110]">{selectedAgent?.name || 'Select Store'}</div>
        {selectedAgent?.status === 'ONLINE' && (
          <div className="flex items-center gap-[5px] mt-[3px]">
            <span className="w-[6px] h-[6px] rounded-full bg-[#16A34A] animate-blink" />
            <span className="text-[11.5px] text-[#16A34A] font-medium">Live</span>
          </div>
        )}
      </button>

      {wsDropdownOpen && agents.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white rounded-lg border border-[#E8E7E3] shadow-lg py-1 max-h-48 overflow-y-auto">
          {agents.map((agent) => (
            <button
              key={agent.id}
              onClick={() => { setSelectedAgent(agent); setWsDropdownOpen(false); }}
              className={`w-full flex items-center gap-2 px-3 py-2 text-[13px] hover:bg-[#F7F7F5] transition-colors ${
                selectedAgent?.id === agent.id ? 'bg-[#F7F7F5] font-semibold' : 'text-[#6B6A66]'
              }`}
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${
                agent.status === 'ONLINE' ? 'bg-[#16A34A]' : 'bg-gray-400'
              }`} />
              <span className="truncate">{agent.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  /* ── Sidebar nav ── */
  // Inject action count badge into the Action Center nav item
  const navGroupsWithBadge = navGroups.map(group => ({
    ...group,
    items: group.items.map(item =>
      item.path === '/action-center' && actionCount > 0
        ? { ...item, badge: actionCount }
        : item
    ),
  }));

  const renderNav = (onNavigate?: () => void) => (
    <nav className="flex-1 px-[10px] overflow-y-auto">
      {navGroupsWithBadge.map((group) => (
        <div key={group.label}>
          <div className="text-[10px] uppercase tracking-[0.09em] text-[#AEADA8] font-semibold px-[10px] pt-3 pb-[5px]">
            {group.label}
          </div>
          {group.items.map((item) => {
            const active = isActive(item.path);
            return (
              <button
                key={item.path}
                onClick={() => { navigate(item.path); onNavigate?.(); setWsDropdownOpen(false); }}
                className={[
                  'w-full flex items-center gap-[9px] px-[10px] py-2 rounded-[9px] text-[13.5px] transition-all mb-[1px]',
                  active
                    ? 'bg-[#F7F7F5] text-[#111110] font-semibold'
                    : 'text-[#6B6A66] hover:text-[#111110] hover:bg-[#F7F7F5]',
                ].join(' ')}
              >
                <span className="w-5 text-center text-[14px]">{item.icon}</span>
                <span className="flex-1 text-left">{item.label}</span>
                {item.badge && item.badge > 0 && (
                  <span className="bg-[#DC2626] text-white text-[10px] font-bold px-[6px] py-[1px] rounded-full">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  /* ── Sidebar shell ── */
  const sidebarShell = (onNavigate?: () => void) => (
    <div className="flex flex-col h-full bg-white border-r border-[#E8E7E3]">
      {/* Logo */}
      <div className="px-5 pt-6 pb-5">
        <span className="font-display font-extrabold text-[20px] text-[#111110] tracking-[-0.02em]">
          ACES
        </span>
      </div>

      {/* Store tag */}
      {renderStoreTag()}

      {/* Nav */}
      {renderNav(onNavigate)}

      {/* Bottom: Ask AI */}
      <div className="px-3 pb-3 pt-3 border-t border-[#E8E7E3]">
        <button
          onClick={() => setAiChatOpen(true)}
          className="w-full px-[14px] py-[10px] bg-[#111110] text-white border-none rounded-[10px] text-[13.5px] font-semibold cursor-pointer flex items-center justify-center gap-2 hover:opacity-[0.85] transition-opacity"
        >
          <span>✦</span> Ask AI
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen bg-[#F7F7F5]">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex flex-col w-[220px] shrink-0 fixed top-0 left-0 bottom-0 z-10">
        {sidebarShell()}
      </aside>

      {/* Mobile sidebar overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <div className="absolute left-0 top-0 bottom-0 w-[220px] z-50">
            {sidebarShell(() => setMobileOpen(false))}
          </div>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden md:ml-[220px]">
        {/* Top bar */}
        <header
          className="h-14 flex items-center justify-between px-4 md:px-8 sticky top-0 z-20 border-b border-[#E8E7E3]"
          style={{ background: 'rgba(247,247,245,0.9)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' }}
        >
          {/* Left: mobile menu + page title */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="md:hidden p-2 -ml-2 rounded-lg hover:bg-[#F7F7F5] transition-colors"
              aria-label="Open menu"
            >
              <svg className="w-5 h-5 text-[#6B6A66]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <h1 className="font-display text-[18px] font-extrabold text-[#111110] tracking-[-0.02em]">
              {currentTitle}
            </h1>
          </div>

          {/* Center: Date range selector */}
          <div className="hidden lg:flex gap-1 bg-white border border-[#E8E7E3] rounded-[10px] p-[3px]">
            {dateRangeOptions.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setDatePreset(opt.value)}
                className={[
                  'px-[14px] py-[5px] rounded-[7px] text-[13px] font-medium cursor-pointer border-none transition-all',
                  datePreset === opt.value
                    ? 'bg-[#111110] text-white'
                    : 'bg-transparent text-[#6B6A66] hover:text-[#111110]',
                ].join(' ')}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Right: sync + layout toggle + user */}
          <div className="flex items-center gap-3">
            <LayoutModeToggle variant="light" />
            <div className="hidden sm:flex items-center gap-2 text-[12px] text-[#AEADA8]">
              {sync.lastSyncedAt ? (
                <>Synced <b className="text-[#16A34A] font-semibold">{timeAgo(sync.lastSyncedAt)}</b>
                  {sync.source === 'live' && <span className="text-[#D97706]" title="Served live; Mongo data was stale">·live</span>}
                </>
              ) : (
                <span>Loading…</span>
              )}
              <button
                onClick={handleRefresh}
                disabled={refreshing}
                title="Refresh all dashboard data"
                className="ml-1 px-[10px] py-[5px] bg-white border border-[#E8E7E3] rounded-full text-[11px] font-semibold text-[#111110] hover:bg-[#F7F7F5] transition-colors disabled:opacity-50"
              >
                <span className={refreshing ? 'inline-block animate-spin' : ''}>↻</span>
                {!refreshing && ' Refresh'}
              </button>
            </div>
            <div
              className="flex items-center gap-2 bg-white border border-[#E8E7E3] rounded-full py-[5px] pl-[5px] pr-3 cursor-pointer"
              onClick={handleLogout}
              title="Logout"
            >
              <div className="w-[26px] h-[26px] rounded-full bg-[#111110] text-white flex items-center justify-center text-[10px] font-bold">
                {user ? getInitials(user.email) : 'A'}
              </div>
              <span className="hidden sm:inline text-[13px] font-medium text-[#111110]">
                {user ? getFirstName(user.email) : 'User'}
              </span>
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto p-4 md:p-7 lg:p-8" style={{ maxWidth: 1400 }}>
          {children}
        </main>
      </div>

      {/* AI Chat Panel */}
      <AIChatPanel
        isOpen={aiChatOpen}
        onClose={() => setAiChatOpen(false)}
        agentId={selectedAgent?.id || ''}
      />
      {/* Chat overlay on mobile */}
      {aiChatOpen && (
        <div
          className="fixed inset-0 bg-black/20 z-[149] md:hidden"
          onClick={() => setAiChatOpen(false)}
        />
      )}
    </div>
  );
};

export default Layout;
