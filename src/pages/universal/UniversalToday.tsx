import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiService, type PortfolioPeriod, type PortfolioQueueItem } from '../../services/api';
import { showToast } from '../../components/Toast';
import { useUniversalScope } from '../../components/UniversalLayout';

const PERIODS: { key: PortfolioPeriod; label: string; note: string }[] = [
  { key: 'today',     label: 'Today',        note: 'vs yesterday'    },
  { key: 'yesterday', label: 'Yesterday',    note: 'vs 2 days ago'   },
  { key: 'last_7d',   label: 'Last 7 days',  note: 'vs prior 7 days' },
  { key: 'last_30d',  label: 'Last 30 days', note: 'vs prior 30 days' },
];

function fmtCurrency(n: number): string {
  return '€' + Math.round(n).toLocaleString('en-US');
}
function fmtCurrency2(n: number): string {
  return n > 0 ? '€' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
}
function fmtNumber(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}
function fmtRoas(n: number): string {
  return n > 0 ? `${n.toFixed(2)}×` : '—';
}
function syncedAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
  return `${Math.round(hrs / 24)} days ago`;
}

/** Percent delta between current and previous, with the arrow + up/down class
 *  the design uses. `lowerIsBetter` flips the good/bad colouring for cost
 *  metrics (a falling cost-per-result is an improvement).
 *
 *  Guards against nonsensical percentages: when the previous value is zero,
 *  or the two values straddle zero (e.g. net profit −829 → −12,866 relative
 *  to a near-zero base, or profit crossing from loss to gain), a percentage
 *  is meaningless/explosive — show a direction arrow only. Percentages are
 *  also capped at 999% so a tiny base can't render "▼ 1452.8%". */
function delta(cur: number, prev: number, lowerIsBetter = false): { text: string; cls: 'up' | 'down' | 'flat' } {
  const diff = cur - prev;
  if (Math.abs(diff) < 1e-9) return { text: '± 0.0%', cls: 'flat' };
  const rising = diff > 0;
  const good = lowerIsBetter ? !rising : rising;
  const arrow = rising ? '▲' : '▼';
  const cls = good ? 'up' : 'down';

  // No usable base for a percentage: prev is ~0, or the sign flipped.
  if (Math.abs(prev) < 1e-9 || (prev < 0) !== (cur < 0)) {
    return { text: arrow, cls };
  }
  const pct = (diff / Math.abs(prev)) * 100;
  if (Math.abs(pct) < 0.05) return { text: '± 0.0%', cls: 'flat' };
  const shown = Math.abs(pct) >= 999 ? '>999%' : `${Math.abs(pct).toFixed(1)}%`;
  return { text: `${arrow} ${shown}`, cls };
}

const UniversalToday: React.FC = () => {
  const { acct } = useUniversalScope();
  const queryClient = useQueryClient();
  // Default to last_30d: it's the widest window and the only one guaranteed to
  // carry conversions/ROAS for accounts with sporadic or paused recent
  // activity (today/last_7d can be all-zero). Users can switch to shorter
  // periods for live accounts.
  const [period, setPeriod] = useState<PortfolioPeriod>('last_30d');
  const [actingId, setActingId] = useState<string | null>(null);
  // Session-local dismissals (Snooze / Keep watching). Not persisted — a
  // refresh brings snoozed items back until snooze persistence is added.
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  // Both queries are keyed by `acct` so switching the topbar account refetches
  // scoped data. 'all' → whole portfolio; an agent id → that account only.
  const kpisQuery = useQuery({
    queryKey: ['portfolio', 'kpis', period, acct],
    queryFn: () => apiService.getPortfolioKpis(period, acct),
  });

  const queueQuery = useQuery({
    queryKey: ['portfolio', 'action-queue', acct],
    queryFn: () => apiService.getPortfolioActionQueue(acct),
  });

  const items = (queueQuery.data?.items ?? []).filter(q => !dismissed.has(q.id));

  const dismiss = (q: PortfolioQueueItem, label: string) => {
    setDismissed(prev => new Set(prev).add(q.id));
    showToast(`${label}: ${q.unit}`, 'success');
  };
  const periodNote = PERIODS.find(p => p.key === period)?.note ?? '';

  const act = async (q: PortfolioQueueItem, label: string, actionType: 'pause' | 'activate' | 'archive') => {
    setActingId(q.id);
    try {
      await apiService.executeRecommendationAction(q.acct, actionType, q.entity_id, undefined, q.entity_type);
      showToast(`${label}: ${q.unit}`, 'success');
      queryClient.invalidateQueries({ queryKey: ['portfolio', 'action-queue'] });
      queryClient.invalidateQueries({ queryKey: ['portfolio', 'activity'] });
    } catch (err: any) {
      showToast(err?.response?.data?.detail || err?.message || 'Action failed', 'error');
    } finally {
      setActingId(null);
    }
  };

  return (
    <>
      <div className="u-period-bar">
        <span className="flabel">Period</span>
        <div className="u-seg" role="group" aria-label="Period">
          {PERIODS.map(p => (
            <button
              key={p.key}
              type="button"
              className={period === p.key ? 'on' : ''}
              onClick={() => setPeriod(p.key)}
            >{p.label}</button>
          ))}
        </div>
        <span className="u-period-note">{periodNote}</span>
      </div>

      {kpisQuery.data && kpisQuery.data.disconnected.length > 0 && (() => {
        const d = kpisQuery.data;
        const names = d.disconnected.map(x => x.name).join(', ');
        const allDisconnected = d.disconnected.length >= d.accounts_total;
        return (
          <div className="u-banner" style={{ borderLeftColor: 'var(--u-red, #ff5d6c)' }}>
            <b>⚠ Meta disconnected</b> for {names || 'this account'}.
            {allDisconnected
              ? <> Live figures can't be fetched, so the metrics below are unavailable</>
              : <> Figures below cover the connected account(s) only and exclude {names}</>}
            {d.synced_at ? <> — last synced {syncedAgo(d.synced_at)}</> : null}.
            {' '}Check the account's Meta app access.
          </div>
        );
      })()}

      <div className="u-kpis">
        {kpisQuery.isLoading || !kpisQuery.data ? (
          Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className={`u-kpi${i === 0 ? ' hero' : ''}`}>
              <div className="label">Loading…</div>
              <div className="val">—</div>
            </div>
          ))
        ) : (() => {
          const k = kpisQuery.data.kpis;
          const p = kpisQuery.data.previous;
          // Blank the figures only when the ENTIRE scope is disconnected (a
          // single disconnected account, or every account down) — otherwise the
          // aggregate reflects the still-connected accounts and is worth showing.
          const allDisconnected = kpisQuery.data.disconnected.length >= kpisQuery.data.accounts_total;
          if (allDisconnected) {
            return ['Net profit','Revenue','Results','Cost per result','Registrations completed','Cost per registration','Results ROAS']
              .map((label, i) => <Kpi key={label} hero={i === 0} label={label} v="—" />);
          }
          return (
            <>
              <Kpi hero label="Net profit"              v={fmtCurrency(k.net_profit)}          d={delta(k.net_profit, p.net_profit)} />
              <Kpi      label="Revenue"                 v={fmtCurrency(k.revenue)}             d={delta(k.revenue, p.revenue)} />
              <Kpi      label="Results"                 v={fmtNumber(k.results)}               d={delta(k.results, p.results)} />
              <Kpi      label="Cost per result"         v={fmtCurrency2(k.cost_per_result)}    d={delta(k.cost_per_result, p.cost_per_result, true)} />
              <Kpi      label="Registrations completed" v={fmtNumber(k.registrations)}         d={delta(k.registrations, p.registrations)} />
              <Kpi      label="Cost per registration"   v={fmtCurrency2(k.cost_per_registration)} d={delta(k.cost_per_registration, p.cost_per_registration, true)} />
              <Kpi      label="Results ROAS"            v={fmtRoas(k.roas)}                    d={delta(k.roas, p.roas)} />
            </>
          );
        })()}
      </div>

      <div className="u-banner">
        <b>How this works:</b> every row is something a human should look at,
        ranked by spend at risk. Actions here are manual. Anything your{' '}
        <b>Rules</b> would auto-handle is labelled. Pausing sets ads to{' '}
        <i>paused</i> in Meta — nothing is deleted.
      </div>

      <div className="u-section-head">
        <h2>Action queue</h2>
        <span className="count">{items.length}</span>
        <span className="hint">Sorted by money at risk · ROAS target derived from campaign configs</span>
      </div>

      <div className="u-queue">
        {queueQuery.isLoading ? (
          <div className="u-empty">Analyzing campaigns across all accounts…</div>
        ) : queueQuery.isError ? (
          <div className="u-empty">Couldn't load the action queue. Check that the agent is online.</div>
        ) : items.length === 0 ? (
          <div className="u-empty">All clear — nothing needs attention for this filter.</div>
        ) : items.map(q => (
          <div key={q.id} className={`u-card${actingId === q.id ? ' removing' : ''}`}>
            <div className={`u-sev ${q.sev}`} />
            <div className="body">
              <div className="meta">
                <span className="u-acct-tag">{q.acct}</span>
                {q.acct_name}
                <span>·</span>
                <span>{q.unit}</span>
                {q.roas !== null && (
                  <span className={`u-roas-chip u-roas-${q.roas >= 2.5 ? 'good' : q.roas >= 1.8 ? 'warn' : 'bad'}`}>
                    {q.roas.toFixed(2)}× ROAS
                  </span>
                )}
              </div>
              <div className="desc">{q.issue}</div>
            </div>
            <div className="u-stake">
              <div className="n">{fmtCurrency(q.stake)}</div>
              <div className="l">at risk / wk</div>
            </div>
            <div className="u-actions">{renderActions(q, act, dismiss)}</div>
          </div>
        ))}
      </div>
    </>
  );
};

function renderActions(
  q: PortfolioQueueItem,
  act: (q: PortfolioQueueItem, label: string, t: 'pause' | 'activate' | 'archive') => void,
  dismiss: (q: PortfolioQueueItem, label: string) => void,
) {
  if (q.type === 'kill') {
    // Bleeding / fatigued ad set: pause (reversible) or archive (permanent),
    // both real Meta mutations; snooze dismisses it from the queue.
    return (
      <>
        <button type="button" className="u-btn danger" onClick={() => act(q, 'Paused', 'pause')}>Pause</button>
        <button type="button" className="u-btn" onClick={() => act(q, 'Archived', 'archive')}>Archive</button>
        <button type="button" className="u-btn ghost" onClick={() => dismiss(q, 'Snoozed')}>Snooze</button>
      </>
    );
  }
  if (q.type === 'budget') {
    return (
      <>
        <button type="button" className="u-btn primary" onClick={() => showToast('Budget editing opens in the account workspace (portfolio edit coming)', 'success')}>Adjust budget</button>
        <button type="button" className="u-btn danger" onClick={() => act(q, 'Paused', 'pause')}>Pause</button>
        <button type="button" className="u-btn ghost" onClick={() => dismiss(q, 'Snoozed')}>Snooze</button>
      </>
    );
  }
  return (
    <>
      <button type="button" className="u-btn" onClick={() => dismiss(q, 'Marked watched')}>Keep watching</button>
      <button type="button" className="u-btn danger" onClick={() => act(q, 'Paused', 'pause')}>Pause</button>
    </>
  );
}

interface KpiProps { hero?: boolean; label: string; v: string; d?: { text: string; cls: 'up' | 'down' | 'flat' }; }
const Kpi: React.FC<KpiProps> = ({ hero, label, v, d }) => (
  <div className={`u-kpi${hero ? ' hero' : ''}`}>
    <div className="label">{label}</div>
    <div className="val">{v}</div>
    {d && <div className={`delta ${d.cls}`}>{d.text}</div>}
  </div>
);

export default UniversalToday;
