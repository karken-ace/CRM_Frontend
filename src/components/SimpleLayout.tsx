import React, { useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAgent } from '../contexts/AgentContext';
import { apiService } from '../services/api';
import { showToast } from './Toast';
import LayoutModeToggle from './LayoutModeToggle';
import '../styles/simple.css';

interface Props { children: React.ReactNode; }

function parseTokenInitials(token: string | null): string {
  if (!token) return 'AC';
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    const email: string = payload.email ?? payload.sub ?? '';
    const parts = email.split('@')[0].split(/[._-]/);
    if (parts.length >= 2 && parts[0] && parts[1]) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return (email.slice(0, 2) || 'AC').toUpperCase();
  } catch {
    return 'AC';
  }
}

interface NavDef {
  key: string;
  path: string;
  label: string;
  tip: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavDef[] = [
  {
    key: 'today', path: '/today', label: 'Today', tip: 'Today',
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <rect x="2.5" y="2.5" width="6.5" height="6.5" rx="1.75" fill="white"/>
        <rect x="11" y="2.5" width="6.5" height="6.5" rx="1.75" fill="white" fillOpacity="0.35"/>
        <rect x="2.5" y="11" width="6.5" height="6.5" rx="1.75" fill="white" fillOpacity="0.35"/>
        <rect x="11" y="11" width="6.5" height="6.5" rx="1.75" fill="white" fillOpacity="0.35"/>
      </svg>
    ),
  },
  {
    key: 'ads', path: '/your-ads', label: 'Your Ads', tip: 'Your Ads',
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <rect x="2.5" y="5" width="15" height="10.5" rx="2.5" stroke="white" strokeWidth="1.4"/>
        <rect x="5" y="7.5" width="4" height="4" rx="1" fill="white" fillOpacity="0.65"/>
        <line x1="11" y1="9" x2="14.5" y2="9" stroke="white" strokeWidth="1.3" strokeLinecap="round"/>
        <line x1="11" y1="11.5" x2="13" y2="11.5" stroke="white" strokeWidth="1.3" strokeLinecap="round" opacity="0.45"/>
      </svg>
    ),
  },
  {
    key: 'makemore', path: '/make-more', label: 'Clone', tip: 'Make More',
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <path d="M10 2.5L12.1 8.1L18 8.9L13.8 13L15 18.5L10 15.6L5 18.5L6.2 13L2 8.9L7.9 8.1L10 2.5Z" stroke="white" strokeWidth="1.4" strokeLinejoin="round"/>
      </svg>
    ),
  },
  {
    key: 'creatives', path: '/creatives', label: 'Creatives', tip: 'Top Creatives',
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <rect x="2" y="8" width="4.5" height="9.5" rx="1.5" fill="white" fillOpacity="0.35"/>
        <rect x="7.75" y="4.5" width="4.5" height="13" rx="1.5" fill="white" fillOpacity="0.6"/>
        <rect x="13.5" y="2" width="4.5" height="15.5" rx="1.5" fill="white"/>
      </svg>
    ),
  },
];

const SimpleLayout: React.FC<Props> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const initials = useMemo(() => parseTokenInitials(localStorage.getItem('access_token')), []);
  const queryClient = useQueryClient();
  const { selectedAgent } = useAgent();
  const [refreshing, setRefreshing] = useState(false);

  const activeKey = NAV_ITEMS.find(n => n.path === location.pathname)?.key;

  const handleRefresh = async () => {
    if (!selectedAgent || refreshing) return;
    setRefreshing(true);
    try {
      await apiService.triggerSync(selectedAgent.id);
      // Invalidate cached queries so all simple pages refetch with the new data.
      await queryClient.invalidateQueries();
      showToast('Synced — refreshing data', 'success');
    } catch (err: any) {
      showToast(err?.response?.data?.detail || err?.message || 'Sync failed', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="simple-app">
      <nav className="sidebar" aria-label="Primary navigation">
        <div className="logo-mark"><span>A</span></div>
        <div className="nav">
          {NAV_ITEMS.map(item => (
            <button
              key={item.key}
              type="button"
              className={`nav-btn${activeKey === item.key ? ' active' : ''}`}
              data-tip={item.tip}
              onClick={() => navigate(item.path)}
              aria-current={activeKey === item.key ? 'page' : undefined}
            >
              {item.icon}
              <span className="nav-lbl">{item.label}</span>
            </button>
          ))}
        </div>
        <div className="sidebar-footer">
          <button
            type="button"
            className="nav-btn"
            data-tip={refreshing ? 'Syncing…' : 'Refresh Meta data'}
            onClick={handleRefresh}
            disabled={refreshing || !selectedAgent}
            aria-label="Refresh Meta data"
            style={{ width: 40, height: 40, marginBottom: 4, opacity: refreshing ? 0.6 : 1 }}
          >
            <svg
              width="16" height="16" viewBox="0 0 16 16" fill="none"
              style={refreshing ? { animation: 'simple-spin 1s linear infinite' } : undefined}
            >
              <path d="M14 8a6 6 0 1 1-1.76-4.24M14 3v3.5h-3.5" stroke="white" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
          <LayoutModeToggle variant="dark" />
          <div className="avatar" title="Account">{initials}</div>
        </div>
      </nav>

      <main className="main">
        {children}
      </main>
    </div>
  );
};

export default SimpleLayout;
