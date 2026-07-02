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
  return '€' + n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}
function fmtNumber(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}
function fmtRoas(n: number): string {
  return n > 0 ? `${n.toFixed(2)}×` : '—';
}

const UniversalToday: React.FC = () => {
  const { acct } = useUniversalScope();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<PortfolioPeriod>('today');
  const [actingId, setActingId] = useState<string | null>(null);

  const kpisQuery = useQuery({
    queryKey: ['portfolio', 'kpis', period],
    queryFn: () => apiService.getPortfolioKpis(period),
  });

  const queueQuery = useQuery({
    queryKey: ['portfolio', 'action-queue'],
    queryFn: () => apiService.getPortfolioActionQueue(),
  });

  const items = (queueQuery.data?.items ?? []).filter(q => acct === 'all' || q.acct === acct);
  const periodNote = PERIODS.find(p => p.key === period)?.note ?? '';

  const act = async (q: PortfolioQueueItem, label: string, actionType: 'pause' | 'activate') => {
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

      <div className="u-kpis">
        {kpisQuery.isLoading || !kpisQuery.data ? (
          Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className={`u-kpi${i === 0 ? ' hero' : ''}`}>
              <div className="label">Loading…</div>
              <div className="val">—</div>
            </div>
          ))
        ) : (
          <>
            <Kpi hero label="Spend"        v={fmtCurrency(kpisQuery.data.kpis.spend)} />
            <Kpi      label="Revenue"      v={fmtCurrency(kpisQuery.data.kpis.revenue)} />
            <Kpi      label="Conversions"  v={fmtNumber(kpisQuery.data.kpis.conversions)} />
            <Kpi      label="CPA"          v={fmtCurrency(kpisQuery.data.kpis.cpa)} />
            <Kpi      label="Link clicks"  v={fmtNumber(kpisQuery.data.kpis.link_clicks)} />
            <Kpi      label="CPC"          v={kpisQuery.data.kpis.cpc > 0 ? '€' + kpisQuery.data.kpis.cpc.toFixed(2) : '—'} />
            <Kpi      label="ROAS"         v={fmtRoas(kpisQuery.data.kpis.roas)} />
          </>
        )}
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
            <div className="u-actions">{renderActions(q, act)}</div>
          </div>
        ))}
      </div>
    </>
  );
};

function renderActions(q: PortfolioQueueItem, act: (q: PortfolioQueueItem, label: string, t: 'pause' | 'activate') => void) {
  if (q.type === 'kill') {
    return (
      <>
        <button type="button" className="u-btn danger" onClick={() => act(q, 'Paused', 'pause')}>Pause</button>
        <button type="button" className="u-btn ghost" onClick={() => showToast('Snoozed (local only — snooze persistence not wired yet)', 'success')}>Snooze</button>
      </>
    );
  }
  if (q.type === 'budget') {
    return (
      <>
        <button type="button" className="u-btn primary" onClick={() => showToast('Open Adjust budget dialog (not wired in v1)', 'success')}>Adjust budget</button>
        <button type="button" className="u-btn danger" onClick={() => act(q, 'Paused', 'pause')}>Pause</button>
      </>
    );
  }
  return (
    <>
      <button type="button" className="u-btn" onClick={() => showToast('Marked as watching (local only)', 'success')}>Keep watching</button>
      <button type="button" className="u-btn danger" onClick={() => act(q, 'Paused', 'pause')}>Pause</button>
    </>
  );
}

interface KpiProps { hero?: boolean; label: string; v: string; }
const Kpi: React.FC<KpiProps> = ({ hero, label, v }) => (
  <div className={`u-kpi${hero ? ' hero' : ''}`}>
    <div className="label">{label}</div>
    <div className="val">{v}</div>
  </div>
);

export default UniversalToday;
