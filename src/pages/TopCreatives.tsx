import React, { useState, useEffect, useMemo } from 'react';
import { apiService } from '../services/api';
import { useAgent } from '../contexts/AgentContext';
import { useDateRange } from '../contexts/DateRangeContext';
import CreativeCard, { CreativeData } from '../components/CreativeCard';
import CreativeAnalysisPanel from '../components/CreativeAnalysisPanel';
import CloneWinnerPanel from '../components/CloneWinnerPanel';
import AdPreviewModal from '../components/AdPreviewModal';
import { showToast } from '../components/Toast';
import { useCreativeThumbnails, isVideoCreative } from '../hooks/useCreativeThumbnails';
import { Skeleton, CreativeCardSkeleton, repeat } from '../components/Skeleton';
import { useCampaigns, queryKeys } from '../hooks/queries';
import { useQueryClient } from '@tanstack/react-query';

/* ─── Helpers ────────────────────────────────────────────────────────────── */

function getActionValue(actions: any[], types: string[]): number {
  if (!actions || !Array.isArray(actions)) return 0;
  for (const t of types) {
    const found = actions.find((a: any) => a.action_type === t);
    if (found) return parseFloat(found.value) || 0;
  }
  return 0;
}

function getVideoMetricValue(metric: any): number {
  if (!metric) return 0;
  if (Array.isArray(metric)) return metric.reduce((s: number, i: any) => s + (parseFloat(i.value) || 0), 0);
  return parseFloat(String(metric)) || 0;
}

function getCreativeStatus(roas: number, freq: number, ctr: number, spend: number, daysOld: number): CreativeData['status'] {
  if (daysOld < 3) return 'new';
  if (roas >= 0) {
    if (roas >= 2.5 && freq < 3) return 'top';
    if (roas < 1.5 && freq > 4) return 'kill';
  }
  if (freq > 4) return 'kill';
  if (freq > 3 || (ctr < 1 && spend > 50)) return 'fading';
  if (ctr >= 2 && freq < 3) return 'top';
  return 'active';
}

function getTrend(roas: number, ctr: number, freq: number): 'up' | 'down' | 'flat' {
  if (roas >= 2.5 && ctr >= 2) return 'up';
  if (roas < 1.5 || freq > 4) return 'down';
  return 'flat';
}

function guessFormat(ad: any): CreativeData['format'] {
  const spec = ad.creative?.object_story_spec;
  const asset = ad.creative?.asset_feed_spec;
  if (spec?.video_data || ad.name?.toLowerCase().includes('video') || ad.name?.toLowerCase().includes('ugc') || ad.name?.toLowerCase().includes('reel')) return 'Video';
  if (asset?.bodies || ad.name?.toLowerCase().includes('carousel') || ad.name?.toLowerCase().includes('dpa')) return 'Carousel';
  if (ad.name?.toLowerCase().includes('dynamic') || ad.name?.toLowerCase().includes('dpa')) return 'Dynamic';
  return 'Image';
}

/* ─── Filter config ──────────────────────────────────────────────────────── */

const filters: { key: string; label: string; emoji: string }[] = [
  { key: 'all', label: 'All', emoji: '' },
  { key: 'top', label: 'Top Performer', emoji: '🏆' },
  { key: 'fading', label: 'Fading', emoji: '⚠' },
  { key: 'new', label: 'New', emoji: '✨' },
  { key: 'kill', label: 'Kill', emoji: '🔴' },
];

const sortOptions = [
  { value: 'roas', label: 'Sort: ROAS' },
  { value: 'spend', label: 'Sort: Spend' },
  { value: 'hook', label: 'Sort: Hook Rate' },
  { value: 'ctr', label: 'Sort: CTR' },
];

/* ─── Component ──────────────────────────────────────────────────────────── */

const TopCreatives: React.FC = () => {
  const { selectedAgent } = useAgent();
  const { datePreset } = useDateRange();
  const queryClient = useQueryClient();

  // Shared cache — same hook as Action Center / Campaigns / AdSets / Ads.
  // Navigating between those pages and Top Creatives triggers no new fetch
  // within the staleTime window.
  const campaignsQuery = useCampaigns(selectedAgent?.id, datePreset);
  const rawCampaigns = (campaignsQuery.data || []) as any[];
  const loading = campaignsQuery.isLoading;
  const currency = (campaignsQuery.data as any)?.__currency || null;

  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [sortField, setSortField] = useState('roas');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedCreative, setSelectedCreative] = useState<CreativeData | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [cloneCreative, setCloneCreative] = useState<CreativeData | null>(null);
  const [clonePanelOpen, setClonePanelOpen] = useState(false);
  const [previewAd, setPreviewAd] = useState<{ id: string; name: string } | null>(null);

  // Video URL state — populated by the useQueries below once mergedCreatives
  // is computed. Defined here so we can reference it in the handler.
  // (Initialised empty; useQueries is set up after format detection runs.)

  // Fetch thumbnails separately (hierarchical API doesn't include them).
  // The hook returns is_video / object_type / video_id signals used to flip
  // `format: 'Video'` on creatives whose ad name doesn't hint at the format.
  const thumbnails = useCreativeThumbnails(selectedAgent?.id, rawCampaigns);

  // Compute creative list from cached campaigns. Pure derivation — re-runs
  // automatically when the shared cache updates (e.g. after a mutation
  // patches the cache or after a refetch).
  const allCreatives: CreativeData[] = useMemo(() => {
    if (!rawCampaigns || rawCampaigns.length === 0) return [];
    const ads: CreativeData[] = [];
    const purchaseTypes = ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'];

        for (const campaign of rawCampaigns) {
          for (const adSet of (campaign.ad_sets || [])) {
            // Use ad set metrics as the base — Meta returns metrics at ad_set level, not per-ad
            const adSetMetrics = adSet.performance_metrics || {};
            const adSetHasMetrics = !!adSetMetrics.spend;
            const adCount = (adSet.ads || []).length || 1;

            for (const ad of (adSet.ads || [])) {
              // Use ad's own metrics if available, otherwise use ad set metrics
              const adOwnMetrics = ad.performance_metrics || {};
              const hasOwnMetrics = !!adOwnMetrics.spend;
              const m = hasOwnMetrics ? adOwnMetrics : adSetMetrics;

              const spend = parseFloat(m.spend || '0');
              const impressions = parseInt(m.impressions || '0');
              if (spend <= 0 && impressions <= 0) continue;

              const revenue = getActionValue(m.action_values, purchaseTypes);
              const roas = spend > 0 && revenue > 0 ? revenue / spend : 0;
              const ctr = parseFloat(m.ctr || '0');
              const freq = parseFloat(m.frequency || '0');
              const purchases = getActionValue(m.actions, purchaseTypes);

              // Hook rate = 3-second video views / impressions
              // Meta's "video_view" action = a 3+ second view
              const video3s = getActionValue(m.actions, ['video_view'])
                || getVideoMetricValue(m.video_30_sec_watched_actions);
              const hookRate = impressions > 0 && video3s > 0 ? (video3s / impressions) * 100 : null;

              const daysOld = ad.created_time ? (Date.now() - new Date(ad.created_time).getTime()) / 86400000 : 999;
              const status = getCreativeStatus(roas > 0 ? roas : -1, freq, ctr, spend, daysOld);
              const trend = getTrend(roas, ctr, freq);
              const format = guessFormat(ad);

              // When using ad set metrics shared across multiple ads, divide spend/purchases proportionally
              const spendPerAd = hasOwnMetrics ? spend : spend / adCount;
              const purchasesPerAd = hasOwnMetrics ? purchases : Math.round(purchases / adCount);

              ads.push({
                id: ad.id,
                rank: 0,
                name: ad.name || 'Unnamed Ad',
                campaignName: campaign.name || 'Unknown Campaign',
                adSetName: adSet.name || 'Unknown Ad Set',
                format,
                status,
                roas,
                hookRate,
                ctr,
                spend: spendPerAd,
                purchases: purchasesPerAd,
                frequency: freq,
                impressions: hasOwnMetrics ? impressions : Math.round(impressions / adCount),
                createdTime: ad.created_time,
                creativeId: ad.creative?.id,
                thumbnailUrl: ad.creative?.thumbnail_url || ad.creative?.image_url || undefined,
                trend,
                effectiveStatus: ad.effective_status || ad.status,
              });
            }

            // If ad set has metrics but no ads, create a card for the ad set itself
            if (adSetHasMetrics && (adSet.ads || []).length === 0) {
              const spend = parseFloat(adSetMetrics.spend || '0');
              const impressions = parseInt(adSetMetrics.impressions || '0');
              const revenue = getActionValue(adSetMetrics.action_values, purchaseTypes);
              const roas = spend > 0 && revenue > 0 ? revenue / spend : 0;
              const ctr = parseFloat(adSetMetrics.ctr || '0');
              const freq = parseFloat(adSetMetrics.frequency || '0');
              const purchases = getActionValue(adSetMetrics.actions, purchaseTypes);

              ads.push({
                id: adSet.id,
                rank: 0,
                name: adSet.name || 'Unnamed Ad Set',
                campaignName: campaign.name || 'Unknown Campaign',
                adSetName: adSet.name || '',
                format: 'Image',
                status: getCreativeStatus(roas > 0 ? roas : -1, freq, ctr, spend, 999),
                roas, hookRate: null, ctr, spend, purchases, frequency: freq, impressions,
                createdTime: adSet.created_time, thumbnailUrl: undefined, trend: getTrend(roas, ctr, freq),
              });
            }
          }
        }

    // Sort by ROAS desc and assign ranks
    ads.sort((a, b) => b.roas - a.roas || b.spend - a.spend);
    ads.forEach((ad, i) => { ad.rank = i + 1; });

    return ads;
  }, [rawCampaigns]);

  // Merge thumbnail + video detection from the separate creative API call.
  // Video detection uses the server-computed is_video signal which checks
  // video_id, object_story_spec.video_data, and asset_feed_spec.videos.
  const mergedCreatives = useMemo(() => {
    return allCreatives.map(c => {
      const info = c.creativeId ? thumbnails[c.creativeId] : undefined;
      const mergedUrl = c.thumbnailUrl || info?.thumbnail_url;
      let format = c.format;
      if (info) {
        if (isVideoCreative(info)) format = 'Video';
        else if (info.object_type === 'PHOTO') format = 'Image';
        else format = 'Image';
      }
      return { ...c, thumbnailUrl: mergedUrl, format };
    });
  }, [allCreatives, thumbnails]);

  // Filter, search, sort
  const filteredCreatives = useMemo(() => {
    let result = [...mergedCreatives];

    // Filter
    if (activeFilter !== 'all') {
      result = result.filter(c => c.status === activeFilter);
    }

    // Search
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(c =>
        c.name.toLowerCase().includes(q) || c.campaignName.toLowerCase().includes(q) || c.adSetName.toLowerCase().includes(q)
      );
    }

    // Sort
    result.sort((a, b) => {
      switch (sortField) {
        case 'roas': return b.roas - a.roas;
        case 'spend': return b.spend - a.spend;
        case 'hook': return (b.hookRate || 0) - (a.hookRate || 0);
        case 'ctr': return b.ctr - a.ctr;
        default: return 0;
      }
    });

    return result;
  }, [mergedCreatives, activeFilter, searchQuery, sortField]);

  // #1 by ROAS restricted to video creatives, since Clone Winner only supports video
  const winner = useMemo(
    () => mergedCreatives.find(c => c.format === 'Video'),
    [mergedCreatives],
  );

  const handleAnalyze = (creative: CreativeData) => {
    setSelectedCreative(creative);
    setPanelOpen(true);
  };

  const handleClone = (creative: CreativeData) => {
    if (creative.format !== 'Video' && creative.id !== 'demo_local') {
      showToast('Clone Winner only works on video ads', 'info');
      return;
    }
    setCloneCreative(creative);
    setClonePanelOpen(true);
  };

  // Patch the shared campaigns cache when an ad mutates. The page's
  // `allCreatives` is derived from the cache via useMemo, so this single
  // write is enough — every other page reading `useCampaigns` also gets
  // the new effective_status without a refetch.
  const setCreativeField = (adId: string, patch: Partial<CreativeData>) => {
    if (!selectedAgent?.id) return;
    queryClient.setQueryData(queryKeys.campaigns(selectedAgent.id, datePreset), (prev: any) => {
      const arr = Array.isArray(prev) ? prev : [];
      return arr.map((c: any) => ({
        ...c,
        ad_sets: (c.ad_sets || []).map((as: any) => ({
          ...as,
          ads: (as.ads || []).map((ad: any) => ad.id === adId ? {
            ...ad,
            effective_status: patch.effectiveStatus ?? ad.effective_status,
            status: patch.effectiveStatus ?? ad.status,
          } : ad),
        })),
      }));
    });
  };

  // Optimistic ad-level pause/resume. Flips the card's effectiveStatus
  // immediately, reverts on API failure. Meta accepts POST /{ad-id} with
  // status=ACTIVE|PAUSED — so the same handler covers both directions.
  const handleToggleStatus = async (creative: CreativeData, nextStatus: 'ACTIVE' | 'PAUSED') => {
    if (!selectedAgent) return;
    const prevStatus = creative.effectiveStatus;
    const verb = nextStatus === 'PAUSED' ? 'pause' : 'resume';

    setCreativeField(creative.id, { effectiveStatus: nextStatus, isMutating: true });
    try {
      const res = await apiService.updateAdStatus(selectedAgent.id, creative.id, nextStatus);
      const data = res.data;
      if (data?.status === 'error') {
        throw new Error(data.message || `Failed to ${verb}`);
      }
      setCreativeField(creative.id, { isMutating: false });
      showToast(`${creative.name} ${verb}d`, 'success');
    } catch (err: any) {
      setCreativeField(creative.id, { effectiveStatus: prevStatus, isMutating: false });
      const detail = err?.response?.data?.detail || err?.message || `Failed to ${verb}`;
      showToast(detail, 'error');
    }
  };

  const handleAction = (action: string, creative: CreativeData) => {
    if (action === 'clone') {
      handleClone(creative);
    } else if (action === 'pause' || action === 'kill') {
      handleToggleStatus(creative, 'PAUSED');
    } else if (action === 'resume') {
      handleToggleStatus(creative, 'ACTIVE');
    } else if (action === 'duplicate') {
      showToast('Duplicate — coming soon', 'info');
    } else if (action === 'preview') {
      setPreviewAd({ id: creative.id, name: creative.name });
    }
  };

  if (loading) {
    return (
      <div>
        <div className="flex items-center gap-3 mb-5">
          <Skeleton width={260} height={38} rounded="10px" />
          <Skeleton width={140} height={38} rounded="10px" />
          <Skeleton width={140} height={38} rounded="10px" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {repeat(8, i => <CreativeCardSkeleton key={i} />)}
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Winner Banner */}
      {winner && winner.roas > 0 && (
        <div className="rounded-[14px] p-[20px_24px] mb-6 flex items-center gap-5 border border-[#2a2a28]" style={{ background: 'linear-gradient(135deg, #111110 0%, #1a1a18 100%)' }}>
          <div className="text-[28px] shrink-0">🏆</div>
          <div className="flex-1 min-w-0">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#6EE7B7] mb-1">This period's #1 creative</div>
            <div className="font-display text-[17px] font-extrabold text-white mb-[2px] truncate">{winner.name}</div>
            <div className="text-[13px] text-[rgba(255,255,255,0.45)] truncate">{winner.format} · {winner.campaignName}</div>
          </div>
          <div className="flex gap-6 shrink-0">
            <div className="text-right">
              <div className="font-display text-[22px] font-bold text-[#6EE7B7] leading-none">{winner.roas.toFixed(1)}×</div>
              <div className="text-[10.5px] text-[rgba(255,255,255,0.35)] uppercase tracking-[0.08em] mt-[3px]">ROAS</div>
            </div>
            <div className="text-right">
              <div className="font-display text-[22px] font-bold text-[#6EE7B7] leading-none">{winner.hookRate !== null ? `${winner.hookRate.toFixed(0)}%` : '—'}</div>
              <div className="text-[10.5px] text-[rgba(255,255,255,0.35)] uppercase tracking-[0.08em] mt-[3px]">Hook rate</div>
            </div>
            <div className="text-right">
              <div className="font-display text-[22px] font-bold text-[#6EE7B7] leading-none">{winner.ctr.toFixed(1)}%</div>
              <div className="text-[10.5px] text-[rgba(255,255,255,0.35)] uppercase tracking-[0.08em] mt-[3px]">CTR</div>
            </div>
          </div>
          <button
            onClick={() => handleClone(winner)}
            className="flex items-center gap-2 py-[11px] px-5 rounded-[10px] text-white text-[13.5px] font-bold cursor-pointer border-none shrink-0 whitespace-nowrap transition-all hover:-translate-y-[1px]"
            style={{ background: 'linear-gradient(135deg, #7C3AED, #6D28D9)', boxShadow: '0 4px 16px rgba(124,58,237,0.35)' }}
          >
            ✦ Clone this winner
          </button>
        </div>
      )}

      {/* Demo Clone Winner Banner */}
      <div className="rounded-[14px] p-[16px_20px] mb-4 flex items-center gap-4 border border-[#DDD6FE]" style={{ background: 'linear-gradient(135deg, #F5F3FF, #EFF6FF)' }}>
        <div className="text-[24px] shrink-0">🎬</div>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-bold text-[#7C3AED]">Try Clone Winner with a demo video</div>
          <div className="text-[12px] text-[#6B6A66] mt-[2px]">See how AI analyzes a video ad and generates 5 new creative concepts</div>
        </div>
        <button
          onClick={() => {
            setCloneCreative({
              id: 'demo_local', rank: 0, name: 'Demo Video Ad', campaignName: 'Demo Campaign',
              adSetName: 'Demo Ad Set', format: 'Video', status: 'top', roas: 3.2, hookRate: 48,
              ctr: 2.8, spend: 1200, purchases: 38, frequency: 1.8, impressions: 85000,
              thumbnailUrl: undefined, trend: 'up',
            } as any);
            setClonePanelOpen(true);
          }}
          className="flex items-center gap-2 py-[9px] px-4 rounded-[10px] text-white text-[13px] font-bold cursor-pointer border-none shrink-0 whitespace-nowrap transition-all hover:-translate-y-[1px]"
          style={{ background: 'linear-gradient(135deg, #7C3AED, #6D28D9)', boxShadow: '0 4px 12px rgba(124,58,237,0.3)' }}
        >
          ✦ Try Demo
        </button>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-[10px] mb-5 flex-wrap">
        {/* Search */}
        <div className="flex items-center gap-2 py-[9px] px-[14px] bg-white border border-[#E8E7E3] rounded-[10px] flex-1 max-w-[280px]">
          <span className="text-[#AEADA8]">🔍</span>
          <input
            type="text"
            placeholder="Search creatives…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="border-none outline-none text-[13.5px] text-[#111110] bg-transparent w-full placeholder:text-[#AEADA8]"
          />
        </div>

        {/* Filter pills */}
        {filters.map(f => (
          <button
            key={f.key}
            onClick={() => setActiveFilter(f.key)}
            className={`py-[7px] px-[14px] rounded-[9px] text-[13px] font-medium cursor-pointer border transition-all ${
              activeFilter === f.key
                ? 'bg-[#111110] text-white border-[#111110]'
                : 'bg-white text-[#6B6A66] border-[#E8E7E3] hover:border-[#D4D3CE] hover:text-[#111110]'
            }`}
          >
            {f.emoji ? `${f.emoji} ` : ''}{f.label}
          </button>
        ))}

        {/* Sort */}
        <select
          value={sortField}
          onChange={(e) => setSortField(e.target.value)}
          className="py-[7px] px-[14px] bg-white border border-[#E8E7E3] rounded-[9px] text-[13px] text-[#6B6A66] cursor-pointer outline-none"
        >
          {sortOptions.map(opt => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>

        {/* View toggle */}
        <div className="ml-auto flex bg-white border border-[#E8E7E3] rounded-[9px] overflow-hidden">
          <button
            onClick={() => setViewMode('grid')}
            className={`py-[7px] px-3 text-[14px] cursor-pointer bg-transparent border-none transition-all ${viewMode === 'grid' ? 'bg-[#F7F7F5] text-[#111110]' : 'text-[#AEADA8]'}`}
          >⊞</button>
          <button
            onClick={() => setViewMode('list')}
            className={`py-[7px] px-3 text-[14px] cursor-pointer bg-transparent border-none transition-all ${viewMode === 'list' ? 'bg-[#F7F7F5] text-[#111110]' : 'text-[#AEADA8]'}`}
          >≡</button>
        </div>
      </div>

      {/* Creative Grid */}
      {filteredCreatives.length > 0 ? (
        <div className={`grid gap-4 ${viewMode === 'grid' ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'grid-cols-1 md:grid-cols-2'}`}>
          {filteredCreatives.map((creative, idx) => (
            <div key={creative.id} style={{ animationDelay: `${idx * 0.05}s` }}>
              <CreativeCard
                creative={creative}
                onAnalyze={handleAnalyze}
                onAction={handleAction}
                currency={currency}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="card p-12 text-center text-[#AEADA8]">
          {allCreatives.length === 0 ? 'No ad data available' : 'No creatives match your filters'}
        </div>
      )}

      {/* Analysis Panel */}
      {/* AI Analysis Panel (quick analysis) */}
      <CreativeAnalysisPanel
        creative={selectedCreative}
        isOpen={panelOpen}
        onClose={() => setPanelOpen(false)}
        agentId={selectedAgent?.id}
        currency={currency}
        campaignContext={selectedCreative ? {
          objective: selectedCreative.campaignName,
          totalSpend: allCreatives.reduce((s, c) => s + c.spend, 0),
          roas: (() => { const s = allCreatives.reduce((a, c) => a + c.spend, 0); const r = allCreatives.reduce((a, c) => a + c.roas * c.spend, 0); return s > 0 ? r / s : 0; })(),
          adCount: allCreatives.length,
        } : undefined}
      />

      {/* Clone Winner Panel (deep video analysis + concept generation) */}
      <CloneWinnerPanel
        isOpen={clonePanelOpen}
        onClose={() => setClonePanelOpen(false)}
        agentId={selectedAgent?.id}
        adId={cloneCreative?.id}
        creativeId={cloneCreative?.creativeId}
        adName={cloneCreative?.name}
        thumbnailUrl={cloneCreative?.thumbnailUrl}
        demoVideoPath={cloneCreative?.id === 'demo_local' ? 'demo_ad.mp4' : undefined}
        performance={cloneCreative ? {
          roas: cloneCreative.roas,
          hook_rate: cloneCreative.hookRate || 0,
          hold_rate: 0,
          top_audience: cloneCreative.adSetName,
        } : undefined}
      />

      {/* On-demand Ad Preview — one iframe at a time, only after user clicks Preview */}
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

export default TopCreatives;
