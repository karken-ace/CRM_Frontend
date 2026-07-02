import React, { useState } from 'react';
import { MetaCampaign } from '../types';
import { useAgent } from '../contexts/AgentContext';
import { useDateRange } from '../contexts/DateRangeContext';
import { useCreativeThumbnails } from '../hooks/useCreativeThumbnails';
import AdPreviewModal from '../components/AdPreviewModal';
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

function getResults(m: any): string {
  if (!m) return '—';
  const v = getActionValue(m.actions, ['purchase', 'omni_purchase', 'lead', 'offsite_conversion.fb_pixel_purchase', 'link_click']);
  return v > 0 ? v.toLocaleString() : '—';
}

function getCostPerResult(m: any): string {
  if (!m) return '—';
  const spend = parseFloat(m.spend || '0');
  const results = getActionValue(m.actions, ['purchase', 'omni_purchase', 'lead', 'offsite_conversion.fb_pixel_purchase', 'link_click']);
  if (results === 0 || spend === 0) return '—';
  return `$${(spend / results).toFixed(2)}`;
}

const statusColors: Record<string, string> = {
  ACTIVE: 'bg-[#F0FDF4] text-[#16A34A]',
  PAUSED: 'bg-[#F7F7F5] text-[#6B6A66]',
  ARCHIVED: 'bg-[#FEF2F2] text-[#DC2626]',
};

/* ─── Component ──────────────────────────────────────────────────────────── */

const Ads: React.FC = () => {
  const { selectedAgent } = useAgent();
  const { datePreset } = useDateRange();

  // Shared cache — fetch is shared with Action Center / Campaigns / AdSets /
  // Top Creatives. Identical (agent, datePreset) keys = no duplicate network.
  const campaignsQuery = useCampaigns(selectedAgent?.id, datePreset);
  const campaigns = (campaignsQuery.data || []) as MetaCampaign[];
  const loading = campaignsQuery.isLoading;

  const [previewAd, setPreviewAd] = useState<{ id: string; name: string } | null>(null);
  const [campaignFilter, setCampaignFilter] = useState<string>('all');
  const [adSetFilter, setAdSetFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Fetch creative thumbnails separately (hierarchical API doesn't include them)
  const thumbnails = useCreativeThumbnails(selectedAgent?.id, campaigns);

  // Flatten all ads — attach ad set metrics since Meta doesn't return per-ad metrics in nested calls
  const allAds = campaigns.flatMap(c =>
    (c.ad_sets || []).flatMap((as: any) =>
      (as.ads || []).map((ad: any) => ({
        ...ad,
        campaignName: c.name,
        campaignId: c.id,
        adSetName: as.name,
        adSetId: as.id,
        // Use ad's own metrics if available, otherwise inherit ad set metrics
        performance_metrics: (ad.performance_metrics && ad.performance_metrics.spend) ? ad.performance_metrics : as.performance_metrics,
        adSetAdCount: (as.ads || []).length,
      }))
    )
  );

  // Get unique ad sets for filter
  const adSetsForFilter = campaignFilter === 'all'
    ? campaigns.flatMap(c => (c.ad_sets || []))
    : campaigns.filter(c => c.id === campaignFilter).flatMap(c => (c.ad_sets || []));

  const filtered = allAds.filter(ad => {
    if (campaignFilter !== 'all' && ad.campaignId !== campaignFilter) return false;
    if (adSetFilter !== 'all' && ad.adSetId !== adSetFilter) return false;
    if (search && !ad.name.toLowerCase().includes(search.toLowerCase()) && !ad.campaignName.toLowerCase().includes(search.toLowerCase())) return false;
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
          {repeat(6, i => <ListRowSkeleton key={i} thumbnail />)}
        </div>
      </div>
    );
  }

  return (
    <div>
      {campaignsQuery.isError && (
        <ErrorBanner
          message="Couldn't load ads. Check that the agent is online or try Refresh."
          onRetry={() => campaignsQuery.refetch()}
        />
      )}
      {/* Toolbar */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="flex items-center gap-2 py-[9px] px-[14px] bg-white border border-[#E8E7E3] rounded-[10px] flex-1 max-w-[280px]">
          <span className="text-[#AEADA8]">🔍</span>
          <input type="text" placeholder="Search ads…" value={search} onChange={e => setSearch(e.target.value)}
            className="border-none outline-none text-[13.5px] text-[#111110] bg-transparent w-full placeholder:text-[#AEADA8]" />
        </div>
        <select value={campaignFilter} onChange={e => { setCampaignFilter(e.target.value); setAdSetFilter('all'); }}
          className="py-[7px] px-[14px] bg-white border border-[#E8E7E3] rounded-[9px] text-[13px] text-[#6B6A66] cursor-pointer outline-none max-w-[200px]">
          <option value="all">All Campaigns</option>
          {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={adSetFilter} onChange={e => setAdSetFilter(e.target.value)}
          className="py-[7px] px-[14px] bg-white border border-[#E8E7E3] rounded-[9px] text-[13px] text-[#6B6A66] cursor-pointer outline-none max-w-[200px]">
          <option value="all">All Ad Sets</option>
          {adSetsForFilter.map((as: any) => <option key={as.id} value={as.id}>{as.name}</option>)}
        </select>
        <div className="ml-auto text-[13px] text-[#AEADA8]">{filtered.length} ad{filtered.length !== 1 ? 's' : ''}</div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[#E8E7E3]">
                {['Ad', 'Campaign', 'Ad Set', 'Status', 'Results', 'Impressions', 'Cost/Result', 'Amount Spent'].map(h => (
                  <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.07em] text-[#AEADA8] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={8} className="px-5 py-12 text-center text-[#AEADA8] text-[13px]">No ads found</td></tr>
              ) : filtered.map(ad => {
                const m = ad.performance_metrics;
                const status = ad.effective_status || ad.status || 'UNKNOWN';
                return (
                  <tr key={ad.id} className="border-b border-[#E8E7E3] hover:bg-[#FAFAF9] transition-colors">
                    <td className="px-5 py-[14px]">
                      <div className="flex items-center gap-3">
                        <button
                          onClick={(e) => { e.stopPropagation(); setPreviewAd({ id: ad.id, name: ad.name || 'Ad' }); }}
                          title="Click to preview"
                          className="w-9 h-9 rounded-lg bg-[#F7F7F5] border border-[#E8E7E3] overflow-hidden shrink-0 relative cursor-pointer hover:ring-2 hover:ring-[#7C3AED] transition-all p-0"
                        >
                          {(() => {
                            const info = thumbnails[ad.creative?.id];
                            const url = info?.thumbnail_url || ad.creative?.thumbnail_url || ad.creative?.image_url;
                            const isVideo = !!info?.video_id || info?.object_type === 'VIDEO';
                            if (url) {
                              return (
                                <>
                                  <img src={url} alt="" className="w-full h-full object-cover" />
                                  {isVideo && (
                                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                                      <span className="text-white text-[12px]">▶</span>
                                    </div>
                                  )}
                                </>
                              );
                            }
                            return <div className="w-full h-full flex items-center justify-center text-[10px] font-bold text-[#AEADA8]">AD</div>;
                          })()}
                        </button>
                        <div className="text-[13.5px] font-semibold text-[#111110] truncate max-w-[200px]">{ad.name}</div>
                      </div>
                    </td>
                    <td className="px-5 py-[14px] text-[12px] text-[#6B6A66] max-w-[120px] truncate">{ad.campaignName}</td>
                    <td className="px-5 py-[14px] text-[12px] text-[#6B6A66] max-w-[120px] truncate">{ad.adSetName}</td>
                    <td className="px-5 py-[14px]">
                      <span className={`text-[11px] font-bold px-2 py-[3px] rounded-[5px] uppercase ${statusColors[status] || statusColors.PAUSED}`}>{status}</span>
                    </td>
                    <td className="px-5 py-[14px] text-[13.5px] font-semibold">{getResults(m)}</td>
                    <td className="px-5 py-[14px] text-[13px] text-[#6B6A66]">{m?.impressions ? parseInt(m.impressions).toLocaleString() : '—'}</td>
                    <td className="px-5 py-[14px] text-[13.5px] font-semibold">{getCostPerResult(m)}</td>
                    <td className="px-5 py-[14px] text-[13.5px] font-semibold">{m?.spend ? `$${parseFloat(m.spend).toFixed(2)}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ad Preview Modal */}
      <AdPreviewModal
        isOpen={!!previewAd}
        onClose={() => setPreviewAd(null)}
        agentId={selectedAgent?.id}
        adId={previewAd?.id}
        adName={previewAd?.name}
      />
    </div>
  );
};

export default Ads;
