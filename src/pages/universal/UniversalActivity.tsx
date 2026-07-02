import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAgent } from '../../contexts/AgentContext';
import { showToast } from '../../components/Toast';
import { apiService, type PortfolioActivityEntry } from '../../services/api';

type DateFilter = 'all' | '0' | '1' | '7';
type TypeFilter = 'all' | 'auto' | 'manual';

function dayBucket(createdAt: string): { day: number; when: string } {
  const d = new Date(createdAt);
  const today = new Date();
  const dayMs = 86_400_000;
  const day = Math.floor((today.getTime() - d.getTime()) / dayMs);
  const when = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
  return { day: Math.max(0, day), when };
}

function dayLabel(d: number): string {
  if (d === 0) return 'Today';
  if (d === 1) return 'Yesterday';
  return `${d} days ago`;
}

function whenLabel(d: number, when: string): string {
  if (d === 0) return when;
  if (d === 1) return `Yest · ${when}`;
  return when;
}

const UniversalActivity: React.FC = () => {
  const { agents } = useAgent();
  const [fDate, setFDate] = useState<DateFilter>('all');
  const [fAcct, setFAcct] = useState<string>('all');
  const [fType, setFType] = useState<TypeFilter>('all');

  const sinceDays = fDate === '0' ? 0 : fDate === '1' ? 1 : fDate === '7' ? 7 : undefined;
  const { data, isLoading, isError } = useQuery({
    queryKey: ['portfolio', 'activity', fDate, fAcct, fType],
    queryFn: () => apiService.getPortfolioActivity({
      agent_id: fAcct === 'all' ? undefined : fAcct,
      source_type: fType === 'all' ? undefined : fType,
      since: sinceDays,
      limit: 200,
    }),
  });

  const entries: PortfolioActivityEntry[] = data?.entries ?? [];

  // Date='0' filter narrows further client-side because the API's `since`
  // returns "last N days" which for since=0 means "last 0 days" — same as today.
  const filtered = useMemo(() => entries.filter(e => {
    if (fDate === '0' || fDate === '1') {
      const { day } = dayBucket(e.created_at);
      if (fDate === '0' && day !== 0) return false;
      if (fDate === '1' && day !== 1) return false;
    }
    return true;
  }), [entries, fDate]);

  const clear = () => {
    setFDate('all'); setFAcct('all'); setFType('all');
    showToast('Filters cleared', 'success');
  };

  return (
    <>
      <div className="u-section-head">
        <h2>Activity log</h2>
        <span className="hint">{filtered.length} action{filtered.length !== 1 ? 's' : ''}</span>
      </div>
      <div className="u-filter-bar">
        <span className="flabel">Date</span>
        <select className="u-acct-filter" value={fDate} onChange={e => setFDate(e.target.value as DateFilter)}>
          <option value="all">Any time</option>
          <option value="0">Today</option>
          <option value="1">Yesterday</option>
          <option value="7">Last 7 days</option>
        </select>
        <span className="flabel">Account</span>
        <select className="u-acct-filter" value={fAcct} onChange={e => setFAcct(e.target.value)}>
          <option value="all">All accounts</option>
          {agents.map(a => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        <span className="flabel">Type</span>
        <select className="u-acct-filter" value={fType} onChange={e => setFType(e.target.value as TypeFilter)}>
          <option value="all">All actions</option>
          <option value="auto">Automated only</option>
          <option value="manual">Manual only</option>
        </select>
        <button type="button" className="u-btn ghost" style={{ marginLeft: 'auto' }} onClick={clear}>Clear</button>
      </div>

      {isLoading ? (
        <div className="u-empty">Loading activity…</div>
      ) : isError ? (
        <div className="u-empty">Couldn't load activity.</div>
      ) : filtered.length === 0 ? (
        <div className="u-empty">No activity matches these filters yet — rule runs and manual pauses will appear here.</div>
      ) : (
        <div className="u-feed">{renderGroups(filtered)}</div>
      )}
    </>
  );
};

function renderGroups(entries: PortfolioActivityEntry[]): React.ReactNode {
  const out: React.ReactNode[] = [];
  let lastDay: number | null = null;
  entries.forEach((e) => {
    const { day, when } = dayBucket(e.created_at);
    if (day !== lastDay) {
      out.push(<div key={`g-${e.id}`} className="date-group">{dayLabel(day)}</div>);
      lastDay = day;
    }
    const who = e.actor === 'auto' ? `Auto · ${e.source.startsWith('rule:') ? 'R' + e.source.slice(5).slice(-4) : 'rule'}` : 'You';
    const tag = e.actor === 'auto' ? 'auto' : 'manual';
    out.push(
      <div key={e.id} className="u-ev">
        <span className="when">{whenLabel(day, when)}</span>
        <span className="who">{who}</span>
        <span className="what" dangerouslySetInnerHTML={{ __html: e.description }} />
        <span className={`u-tag ${tag}`}>{tag === 'auto' ? 'AUTO' : 'MANUAL'}</span>
      </div>
    );
  });
  return out;
}

export default UniversalActivity;
