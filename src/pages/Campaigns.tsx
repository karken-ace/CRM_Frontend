import React, { useState } from 'react';
import { MetaCampaign } from '../types';
import { useAgent } from '../contexts/AgentContext';
import { useDateRange } from '../contexts/DateRangeContext';
import { Skeleton, ListRowSkeleton, repeat } from '../components/Skeleton';
import ErrorBanner from '../components/ErrorBanner';
import { useCampaigns } from '../hooks/queries';

/* ─── Helpers ────────────────────────────────────────────────────────────── */

function getActionValue(actions: any[], types: string[]): number {
  if (!actions || !Array.isArray(actions)) return 0;
  for (const t of types) {
    const found = actions.find((a: any) => a.action_type === t);
    if (found) return parseFloat(found.value) || 0;
  }
  return 0;
}

function getCheckoutRate(metrics: Record<string, any> | undefined): string {
  if (!metrics) return '—';
  const actions: any[] = metrics.actions || [];
  const lpv = metrics.landing_page_views ? parseInt(metrics.landing_page_views) : getActionValue(actions, ['landing_page_view']);
  const ic = getActionValue(actions, ['initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout']);
  if (lpv === 0) return '—';
  return `${((ic / lpv) * 100).toFixed(2)}%`;
}

function getResults(metrics: Record<string, any> | undefined): string {
  if (!metrics) return '—';
  const v = getActionValue(metrics.actions, ['purchase', 'omni_purchase', 'lead', 'offsite_conversion.fb_pixel_purchase', 'link_click']);
  return v > 0 ? v.toLocaleString() : '—';
}

function getCostPerResult(metrics: Record<string, any> | undefined): string {
  if (!metrics) return '—';
  const spend = parseFloat(metrics.spend || '0');
  const results = getActionValue(metrics.actions, ['purchase', 'omni_purchase', 'lead', 'offsite_conversion.fb_pixel_purchase', 'link_click']);
  if (results === 0 || spend === 0) return '—';
  return `$${(spend / results).toFixed(2)}`;
}

/** Aggregate metrics from ad sets when campaign-level metrics are empty */
function aggregateCampaignMetrics(campaign: any): Record<string, any> | undefined {
  // If campaign has its own metrics, use those
  if (campaign.performance_metrics?.spend) return campaign.performance_metrics;
  // Otherwise aggregate from ad sets
  const adSets = (campaign.ad_sets || []).map((as: any) => as.performance_metrics).filter((m: any) => m && m.spend);
  if (adSets.length === 0) return undefined;
  const aggregated: Record<string, any> = {
    spend: String(adSets.reduce((s: number, m: any) => s + parseFloat(m.spend || '0'), 0)),
    impressions: String(adSets.reduce((s: number, m: any) => s + parseInt(m.impressions || '0'), 0)),
    clicks: String(adSets.reduce((s: number, m: any) => s + parseInt(m.clicks || '0'), 0)),
    reach: String(adSets.reduce((s: number, m: any) => s + parseInt(m.reach || '0'), 0)),
    actions: adSets.flatMap((m: any) => m.actions || []),
    action_values: adSets.flatMap((m: any) => m.action_values || []),
    landing_page_views: String(adSets.reduce((s: number, m: any) => s + parseInt(m.landing_page_views || '0'), 0)),
  };
  const imp = parseInt(aggregated.impressions);
  const clk = parseInt(aggregated.clicks);
  aggregated.ctr = imp > 0 ? String((clk / imp) * 100) : '0';
  return aggregated;
}

const statusColors: Record<string, string> = {
  ACTIVE: 'bg-[#F0FDF4] text-[#16A34A]',
  PAUSED: 'bg-[#F7F7F5] text-[#6B6A66]',
  ARCHIVED: 'bg-[#FEF2F2] text-[#DC2626]',
};

/* ─── Component ──────────────────────────────────────────────────────────── */

const Campaigns: React.FC = () => {
  const { selectedAgent } = useAgent();
  const { datePreset } = useDateRange();
  // Shared TanStack Query hook — same key as Action Center / Ads /
  // AdSets / Top Creatives, so navigating between them is instant.
  const campaignsQuery = useCampaigns(selectedAgent?.id, datePreset);
  const campaigns = (campaignsQuery.data || []) as MetaCampaign[];
  const loading = campaignsQuery.isLoading;
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const filtered = campaigns.filter(c => {
    if (statusFilter !== 'all' && c.effective_status !== statusFilter && c.status !== statusFilter) return false;
    if (search && !c.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  if (loading) {
    return (
      <div>
        <div className="flex items-center gap-3 mb-5">
          <Skeleton width={280} height={38} rounded="10px" />
          <Skeleton width={180} height={38} rounded="10px" />
          <Skeleton width={120} height={38} rounded="10px" />
        </div>
        <div className="flex flex-col gap-[10px]">
          {repeat(6, i => <ListRowSkeleton key={i} />)}
        </div>
      </div>
    );
  }

  return (
    <div>
      {campaignsQuery.isError && (
        <ErrorBanner
          message="Couldn't load campaigns. Check that the agent is online or try Refresh."
          onRetry={() => campaignsQuery.refetch()}
        />
      )}
      {/* Toolbar */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="flex items-center gap-2 py-[9px] px-[14px] bg-white border border-[#E8E7E3] rounded-[10px] flex-1 max-w-[280px]">
          <span className="text-[#AEADA8]">🔍</span>
          <input type="text" placeholder="Search campaigns…" value={search} onChange={e => setSearch(e.target.value)}
            className="border-none outline-none text-[13.5px] text-[#111110] bg-transparent w-full placeholder:text-[#AEADA8]" />
        </div>
        {['all', 'ACTIVE', 'PAUSED'].map(f => (
          <button key={f} onClick={() => setStatusFilter(f)}
            className={`py-[7px] px-[14px] rounded-[9px] text-[13px] font-medium cursor-pointer border transition-all ${
              statusFilter === f ? 'bg-[#111110] text-white border-[#111110]' : 'bg-white text-[#6B6A66] border-[#E8E7E3] hover:border-[#D4D3CE]'
            }`}>
            {f === 'all' ? 'All' : f === 'ACTIVE' ? 'Active' : 'Paused'}
          </button>
        ))}
        <div className="ml-auto text-[13px] text-[#AEADA8]">{filtered.length} campaign{filtered.length !== 1 ? 's' : ''}</div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[#E8E7E3]">
                {['Campaign', 'Status', 'Delivery', 'Results', 'Impressions', 'Cost/Result', 'Amount Spent', 'Checkout Rate'].map(h => (
                  <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.07em] text-[#AEADA8] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={8} className="px-5 py-12 text-center text-[#AEADA8] text-[13px]">No campaigns found</td></tr>
              ) : filtered.map(c => {
                // Aggregate metrics from ad sets (Meta returns metrics at ad_set level, not campaign level)
                const m = aggregateCampaignMetrics(c);
                return (
                  <tr key={c.id} className="border-b border-[#E8E7E3] hover:bg-[#FAFAF9] transition-colors cursor-pointer">
                    <td className="px-5 py-[14px]">
                      <div className="text-[13.5px] font-semibold text-[#111110]">{c.name}</div>
                      <div className="text-[11.5px] text-[#AEADA8] mt-[2px]">{c.objective || '—'}</div>
                    </td>
                    <td className="px-5 py-[14px]">
                      <span className={`text-[11px] font-bold px-2 py-[3px] rounded-[5px] uppercase ${statusColors[c.status] || statusColors.PAUSED}`}>
                        {c.status}
                      </span>
                    </td>
                    <td className="px-5 py-[14px] text-[13px] text-[#6B6A66]">{c.effective_status || '—'}</td>
                    <td className="px-5 py-[14px] text-[13.5px] font-semibold">{getResults(m)}</td>
                    <td className="px-5 py-[14px] text-[13px] text-[#6B6A66]">{m?.impressions ? parseInt(m.impressions).toLocaleString() : '—'}</td>
                    <td className="px-5 py-[14px] text-[13.5px] font-semibold">{getCostPerResult(m)}</td>
                    <td className="px-5 py-[14px] text-[13.5px] font-semibold">{m?.spend ? `$${parseFloat(m.spend).toFixed(2)}` : '—'}</td>
                    <td className="px-5 py-[14px] text-[13px] text-[#6B6A66]">{getCheckoutRate(m)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default Campaigns;
