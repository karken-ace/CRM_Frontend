import React, { useState, useEffect } from 'react';
import { useQueries } from '@tanstack/react-query';
import { apiService } from '../services/api';
import { Notification } from '../types';
import { useAgent } from '../contexts/AgentContext';
import { useDateRange } from '../contexts/DateRangeContext';
import ConfirmDialog from '../components/ConfirmDialog';
import { showToast } from '../components/Toast';
import { useCreativeThumbnails } from '../hooks/useCreativeThumbnails';
import { Skeleton, MetricCardSkeleton, StatusCardSkeleton, FunnelSkeleton, ActionCardSkeleton, CreativeCardSkeleton, repeat } from '../components/Skeleton';
import {
  useCampaigns,
  useNotifications,
  useDailyBreakdown,
  useAgeGenderBreakdown,
  usePixelQuality,
} from '../hooks/queries';

/* ─── Sparkline Component ────────────────────────────────────────────────── */

const Sparkline: React.FC<{ data: number[]; color?: string; fill?: string; width?: number; height?: number }> = ({
  data, color = '#16A34A', fill, width = 120, height = 26,
}) => {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - ((v - min) / range) * (height - 4) - 2;
    return `${x},${y}`;
  }).join(' ');

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="overflow-visible">
      {fill && (
        <path d={`M${points.split(' ').map(p => p).join(' L')} L${width},${height} L0,${height}Z`} fill={fill} />
      )}
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

/* ─── Badge / Style maps ─────────────────────────────────────────────────── */

const sevMap: Record<string, { border: string; badge: string; badgeLabel: string; impactClass: string }> = {
  critical: { border: 'border-l-4 border-l-[#DC2626]', badge: 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]', badgeLabel: 'Critical', impactClass: 'bg-[#FEF2F2] text-[#DC2626]' },
  opportunity: { border: 'border-l-4 border-l-[#16A34A]', badge: 'bg-[#F0FDF4] text-[#16A34A] border border-[#BBF7D0]', badgeLabel: 'Opportunity', impactClass: 'bg-[#F0FDF4] text-[#16A34A]' },
  warning: { border: 'border-l-4 border-l-[#D97706]', badge: 'bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]', badgeLabel: 'Warning', impactClass: 'bg-[#FFFBEB] text-[#D97706]' },
  info: { border: 'border-l-4 border-l-[#2563EB]', badge: 'bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]', badgeLabel: 'Heads up', impactClass: 'bg-[#EFF6FF] text-[#2563EB]' },
};

function getSeverity(rec: any): string {
  if (rec.priority === 'CRITICAL') return 'critical';
  if (rec.type === 'scaling_opportunity' || rec.priority === 'OPPORTUNITY') return 'opportunity';
  if (rec.priority === 'HIGH') return 'warning';
  return 'info';
}

function getImpactLabel(rec: any): string {
  if (rec.estimated_savings && rec.estimated_savings > 0) return `-$${Math.round(rec.estimated_savings)}/day`;
  if (rec.estimated_revenue_increase && rec.estimated_revenue_increase > 0) return `+$${Math.round(rec.estimated_revenue_increase)}/day`;
  if (rec.type === 'creative_alert') return 'Declining';
  return 'Review';
}

/* ─── Helpers ────────────────────────────────────────────────────────────── */

function getActionValue(actions: any[], actionTypes: string[]): number {
  if (!actions || !Array.isArray(actions)) return 0;
  for (const t of actionTypes) {
    const found = actions.find((a: any) => a.action_type === t);
    if (found) return parseFloat(found.value) || 0;
  }
  return 0;
}

/** Extract value from Meta video metric arrays like video_3_sec_watched_actions.
 *  These are arrays of [{action_type: "video_view", value: "123"}] or just a string. */
function getVideoMetricValue(metric: any): number {
  if (!metric) return 0;
  if (Array.isArray(metric)) {
    // Sum all entries (there may be multiple action types)
    return metric.reduce((sum: number, item: any) => sum + (parseFloat(item.value) || 0), 0);
  }
  if (typeof metric === 'string' || typeof metric === 'number') return parseFloat(String(metric)) || 0;
  return 0;
}

function formatNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

function getCreativeStatus(ad: any, metricsOverride?: any): { status: string; statusClass: string; fatigue: number } {
  const metrics = metricsOverride || ad.performance_metrics || {};
  const spend = parseFloat(metrics.spend || '0');
  const freq = parseFloat(metrics.frequency || '0');
  const ctr = parseFloat(metrics.ctr || '0');
  const revenue = getActionValue(metrics.action_values, ['purchase', 'omni_purchase']);
  const roas = spend > 0 && revenue > 0 ? revenue / spend : -1; // -1 means no revenue data
  const createdDaysAgo = ad.created_time ? (Date.now() - new Date(ad.created_time).getTime()) / 86400000 : 999;

  let fatigue = freq > 0 ? Math.min(5, Math.max(1, Math.round(freq))) : 1;

  if (createdDaysAgo < 3) return { status: 'New', statusClass: 'bg-[#EFF6FF] text-[#2563EB]', fatigue };

  // If we have ROAS data, use it for status
  if (roas >= 0) {
    if (roas >= 2.5 && freq < 3) return { status: 'Strong', statusClass: 'bg-[#F0FDF4] text-[#16A34A]', fatigue };
    if (roas < 1.5 && freq > 4) return { status: 'Kill it', statusClass: 'bg-[#FEF2F2] text-[#DC2626]', fatigue };
  }

  // Fallback to CTR + frequency based status when no revenue data
  if (freq > 4) return { status: 'Kill it', statusClass: 'bg-[#FEF2F2] text-[#DC2626]', fatigue };
  if (freq > 3 || (ctr < 1 && spend > 50)) return { status: 'Fading', statusClass: 'bg-[#FFFBEB] text-[#D97706]', fatigue };
  if (ctr >= 2 && freq < 3) return { status: 'Strong', statusClass: 'bg-[#F0FDF4] text-[#16A34A]', fatigue };

  return { status: 'Active', statusClass: 'bg-[#F7F7F5] text-[#6B6A66]', fatigue };
}

function colorByValue(value: number, good: number, mid: number): string {
  if (value >= good) return '#16A34A';
  if (value >= mid) return '#D97706';
  return '#DC2626';
}

/* ─── Action Center Page ─────────────────────────────────────────────────── */

const ActionCenter: React.FC = () => {
  const { selectedAgent } = useAgent();
  const { datePreset } = useDateRange();

  // ── Shared TanStack Query hooks ────────────────────────────────────────
  // Same hooks used by every page; identical (agentId, datePreset) keys
  // mean navigating to other pages doesn't re-fetch — they hit cache.
  const campaignsQuery = useCampaigns(selectedAgent?.id, datePreset);
  const campaigns = (campaignsQuery.data || []) as any[];
  const loading = campaignsQuery.isLoading;
  const error = campaignsQuery.error ? 'Failed to fetch data' : '';

  const notificationsQuery = useNotifications(selectedAgent?.id);
  const notifications: Notification[] = (notificationsQuery.data as any) || [];

  // Pick the primary campaign for breakdowns: first one with spend, else first.
  const campaignsWithData = campaigns.filter((c: any) =>
    (c.ad_sets || []).some((as: any) => as.performance_metrics?.spend)
  );
  const primaryCampaign = campaignsWithData[0] || campaigns[0];

  const dailyQuery = useDailyBreakdown(selectedAgent?.id, primaryCampaign?.id, datePreset);
  const dailyData = (dailyQuery.data || []) as any[];

  const ageGenderQuery = useAgeGenderBreakdown(selectedAgent?.id, primaryCampaign?.id, datePreset);
  const ageGenderData = (ageGenderQuery.data || []) as any[];

  const pixelQuery = usePixelQuality(selectedAgent?.id);
  const pixelData = pixelQuery.data;

  // Optimization: one query per campaign with spend, results merged client-side.
  // useQueries lets us spawn N parallel queries with shared cache keys, so
  // navigating away and back doesn't re-run them inside the staleTime window.
  const optimizationQueries = useQueries({
    queries: campaignsWithData.map((c: any) => ({
      queryKey: ['optimization', selectedAgent?.id, c.id, 'all'],
      enabled: !!selectedAgent?.id,
      queryFn: async () => {
        const res = await apiService.runOptimizationAnalysis(selectedAgent!.id, c.id, ['all'], false);
        return res.data;
      },
    })),
  });
  const optimizationLoading = optimizationQueries.some(q => q.isLoading || q.isFetching);
  const optimization = (() => {
    const all: any[] = [];
    let merged: any = {};
    for (const q of optimizationQueries) {
      const data = q.data as any;
      if (!data) continue;
      const recs = data?.recommendations || data?.results?.recommendations || [];
      all.push(...recs);
      if (data?.summary) {
        merged = {
          ...merged,
          total_estimated_savings: (merged.total_estimated_savings || 0) + (data.summary.total_estimated_savings || 0),
          total_estimated_revenue_increase: (merged.total_estimated_revenue_increase || 0) + (data.summary.total_estimated_revenue_increase || 0),
          critical_issues: (merged.critical_issues || 0) + (data.summary.critical_issues || 0),
          opportunities: (merged.opportunities || 0) + (data.summary.opportunities || 0),
        };
      }
    }
    return all.length > 0 ? { recommendations: all, summary: merged } : null;
  })();

  // ── Local UI state (kept across page refreshes) ────────────────────────
  const [selectedCampaignId, setSelectedCampaignIdState] = useState<string>(() => {
    try { return localStorage.getItem('aces_ac_campaign') || 'all'; } catch { return 'all'; }
  });
  const setSelectedCampaignId = (id: string) => {
    setSelectedCampaignIdState(id);
    try { localStorage.setItem('aces_ac_campaign', id); } catch {}
  };
  const [expandedAction, setExpandedAction] = useState<string | null>(null);
  const [confirmedActions, setConfirmedActions] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('aces_ac_confirmed') || '{}'); } catch { return {}; }
  });
  const [dismissedActions, setDismissedActions] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('aces_ac_dismissed') || '[]')); } catch { return new Set(); }
  });

  // Fetch creative thumbnails separately
  const thumbnails = useCreativeThumbnails(selectedAgent?.id, campaigns);

  // Sync persisted state to localStorage
  useEffect(() => {
    try { localStorage.setItem('aces_ac_confirmed', JSON.stringify(confirmedActions)); } catch {}
  }, [confirmedActions]);
  useEffect(() => {
    try { localStorage.setItem('aces_ac_dismissed', JSON.stringify([...dismissedActions])); } catch {}
  }, [dismissedActions]);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string; message: string; detail?: string;
    variant: 'critical' | 'warning' | 'scale' | 'accent';
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Data fetching is now handled by the TanStack Query hooks declared above.
  // Layer 3: each hook has a stable cache key (e.g. ['campaigns', agentId,
  // datePreset]). Other pages (Campaigns, AdSets, Ads, Top Creatives) using
  // the same hooks share the cache, so navigation never re-fetches within
  // the 5-min staleTime window.

  // ── Derived stats ──────────────────────────────────────────────
  // Filter campaigns by dropdown selection
  const activeCampaigns = selectedCampaignId === 'all'
    ? campaigns
    : campaigns.filter(c => c.id === selectedCampaignId);

  // Meta returns performance_metrics at the ad_set level — aggregate from ad sets
  const getCampaignOrAdSetMetrics = (c: any): any[] => {
    const campaignM = c.performance_metrics;
    if (campaignM && campaignM.spend) return [campaignM];
    return (c.ad_sets || []).map((as: any) => as.performance_metrics).filter((m: any) => m && m.spend);
  };

  const allMetrics = activeCampaigns.flatMap(getCampaignOrAdSetMetrics);

  const totalSpend = allMetrics.reduce((sum, m) => sum + parseFloat(m.spend || '0'), 0);
  const totalRevenue = allMetrics.reduce((sum, m) => sum + getActionValue(m.action_values, ['purchase', 'omni_purchase']), 0);
  const totalImpressions = allMetrics.reduce((sum, m) => sum + parseInt(m.impressions || '0'), 0);
  const totalClicks = allMetrics.reduce((sum, m) => sum + parseInt(m.clicks || '0'), 0);
  // Meta returns daily_budget in cents — convert to dollars
  const totalDailyBudget = activeCampaigns.reduce((sum, c) => {
    if (c.daily_budget) {
      const budget = parseFloat(String(c.daily_budget));
      return sum + (budget > 1000 ? budget / 100 : budget);
    }
    return sum + (c.ad_sets || []).reduce((s: number, as: any) => {
      const b = as.daily_budget ? parseFloat(String(as.daily_budget)) : 0;
      return s + (b > 1000 ? b / 100 : b);
    }, 0);
  }, 0);
  const totalInlineClicks = allMetrics.reduce((sum, m) => sum + (m.inline_link_clicks ? parseInt(m.inline_link_clicks) : 0), 0);
  const totalLandingViews = allMetrics.reduce((sum, m) => sum + (m.landing_page_views ? parseInt(m.landing_page_views) : 0), 0);

  // Funnel metrics - search both standard and offsite_conversion action types
  const purchaseTypes = ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'];
  const checkoutTypes = ['initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout', 'omni_initiated_checkout'];
  const addToCartTypes = ['add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart', 'omni_add_to_cart'];
  const viewContentTypes = ['view_content', 'offsite_conversion.fb_pixel_view_content', 'landing_page_view', 'omni_landing_page_view'];

  const totalPurchases = allMetrics.reduce((sum, m) => sum + getActionValue(m.actions, purchaseTypes), 0);
  const totalInitCheckout = allMetrics.reduce((sum, m) => sum + getActionValue(m.actions, checkoutTypes), 0);
  const totalAddToCart = allMetrics.reduce((sum, m) => sum + getActionValue(m.actions, addToCartTypes), 0);
  const totalViewContent = allMetrics.reduce((sum, m) => {
    const fromActions = getActionValue(m.actions, viewContentTypes);
    if (fromActions > 0) return sum + fromActions;
    return sum + (m.landing_page_views ? parseInt(m.landing_page_views) : 0);
  }, 0);

  const roas = totalSpend > 0 ? totalRevenue / totalSpend : 0;
  const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
  const trueProfit = totalRevenue - totalSpend;
  const cpa = totalPurchases > 0 ? totalSpend / totalPurchases : 0;

  const recommendations = optimization?.recommendations || [];
  const totalEstImpact = recommendations.reduce((sum: number, r: any) => sum + (r.estimated_savings || 0) + (r.estimated_revenue_increase || 0), 0);

  // ── Sparkline data from daily breakdown ────────────────────────
  const sparkSpend = dailyData.map((d: any) => parseFloat(d.spend || '0'));
  const sparkClicks = dailyData.map((d: any) => parseInt(d.clicks || '0'));
  const sparkImpressions = dailyData.map((d: any) => parseInt(d.impressions || '0'));
  const sparkCtr = dailyData.map((d: any) => parseFloat(d.ctr || '0'));

  // Derive daily ROAS and CPA arrays
  const sparkRoas = dailyData.map((d: any) => {
    const s = parseFloat(d.spend || '0');
    const r = getActionValue(d.action_values, ['purchase', 'omni_purchase']);
    return s > 0 ? r / s : 0;
  });
  const sparkCpa = dailyData.map((d: any) => {
    const s = parseFloat(d.spend || '0');
    const p = getActionValue(d.actions, ['purchase', 'omni_purchase']);
    return p > 0 ? s / p : 0;
  });

  // ── Funnel data from campaign metrics ──────────────────────────
  const funnelSteps = [
    { label: 'Saw your\nads', value: totalImpressions, drop: null as number | null, dropColor: '#AEADA8', color: '#DBEAFE' },
    { label: 'Clicked\nyour ad', value: totalClicks, drop: totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : null, dropColor: '#16A34A', color: '#BBF7D0' },
    { label: 'Viewed\nproduct', value: totalViewContent || totalLandingViews, drop: totalClicks > 0 && (totalViewContent || totalLandingViews) > 0 ? ((totalViewContent || totalLandingViews) / totalClicks) * 100 : null, dropColor: '#D97706', color: '#BBF7D0' },
    { label: 'Added to\ncart', value: totalAddToCart, drop: (totalViewContent || totalLandingViews) > 0 && totalAddToCart > 0 ? (totalAddToCart / (totalViewContent || totalLandingViews)) * 100 : null, dropColor: '#D97706', color: '#FDE68A' },
    { label: 'Started\ncheckout', value: totalInitCheckout, drop: totalAddToCart > 0 && totalInitCheckout > 0 ? (totalInitCheckout / totalAddToCart) * 100 : null, dropColor: '#DC2626', color: '#FECACA' },
    { label: 'Completed\npurchase', value: totalPurchases, drop: totalInitCheckout > 0 && totalPurchases > 0 ? (totalPurchases / totalInitCheckout) * 100 : null, dropColor: '#DC2626', color: '#FCA5A5' },
  ];

  const maxFunnelValue = Math.max(...funnelSteps.map(s => s.value), 1);
  const checkoutDropOff = totalInitCheckout > 0 && totalPurchases > 0 ? Math.round((1 - totalPurchases / totalInitCheckout) * 100) : 0;

  // ── Creative performance from ads ──────────────────────────────
  // Meta returns metrics at ad_set level — use ad set metrics when ad has none
  const allAds: any[] = [];
  for (const c of activeCampaigns) {
    for (const adSet of (c.ad_sets || [])) {
      const adSetM = adSet.performance_metrics || {};
      const adSetHasMetrics = !!adSetM.spend;
      const adCount = (adSet.ads || []).length || 1;

      for (const ad of (adSet.ads || [])) {
        const adOwnM = ad.performance_metrics || {};
        const hasOwn = !!adOwnM.spend;
        const m = hasOwn ? adOwnM : adSetM;

        const spend = parseFloat(m.spend || '0');
        const impressions = parseInt(m.impressions || '0');
        if (spend <= 0 && impressions <= 0) continue;

        const revenue = getActionValue(m.action_values, ['purchase', 'omni_purchase']);
        const adRoas = spend > 0 ? revenue / spend : 0;

        // Hook rate = 3-second video views / impressions.
        // Meta's "video_view" action = a 3+ second view (same as old video_3_sec_watched_actions).
        // Ref: https://developers.facebook.com/docs/marketing-api/reference/ads-insights/
        const video3s = getActionValue(m.actions, ['video_view'])
          || getVideoMetricValue(m.video_30_sec_watched_actions);
        const hookRate = impressions > 0 && video3s > 0 ? (video3s / impressions) * 100 : null;

        const freq = parseFloat(m.frequency || '0');
        const { status, statusClass, fatigue } = getCreativeStatus(ad, m);

        allAds.push({
          id: ad.id, name: ad.name || 'Unnamed Ad', spend, roas: adRoas,
          hookRate, freq, status, statusClass, fatigue,
          creative: ad.creative, createdTime: ad.created_time,
          impressions,
        });
      }
    }
  }
  // Sort by spend desc, but also include ads with impressions but no spend yet
  const topAds = allAds.sort((a, b) => b.spend - a.spend || b.impressions - a.impressions).slice(0, 4);

  // ── Health cards (dynamic where possible) ──────────────────────
  const allAdSets = activeCampaigns.flatMap(c => c.ad_sets || []);
  const learningCount = allAdSets.filter((as: any) => (as.effective_status || '').includes('LEARNING')).length;
  const anyDisapproved = campaigns.some(c => (c.effective_status || '').includes('DISAPPROVED'));
  const allDelivering = campaigns.every(c => c.effective_status === 'ACTIVE' || c.status === 'ACTIVE' || c.effective_status === 'PAUSED');

  const pixelInfo = pixelData?.pixel;
  const pixelEvents = pixelData?.events || [];
  const pixelActive = pixelInfo ? !pixelInfo.is_unavailable : null;

  const healthCards = [
    { icon: '🔌', label: 'Tracking pixel', value: pixelActive === null ? '—' : pixelActive ? 'Working' : 'Issues', status: pixelActive === null ? 'ok' : pixelActive ? 'ok' : 'bad' as string },
    { icon: '🎯', label: 'Data quality', value: pixelInfo?.enable_automatic_matching ? 'Auto match ON' : 'Check setup', status: pixelInfo?.enable_automatic_matching ? 'ok' : 'warn' as string },
    { icon: '⚖️', label: 'Policy', value: anyDisapproved ? 'Issues found' : 'No issues', status: anyDisapproved ? 'bad' : 'ok' as string },
    { icon: '💳', label: 'Billing', value: campaigns.length > 0 ? 'Active' : '—', status: 'ok' as string },
    { icon: '🧪', label: 'Learning phase', value: learningCount > 0 ? `${learningCount} ad set${learningCount > 1 ? 's' : ''}` : 'None', status: learningCount > 0 ? 'warn' : 'ok' as string, sub: learningCount > 0 ? "Don't edit yet" : undefined },
    { icon: '📡', label: 'Ad delivery', value: allDelivering ? 'Normal' : 'Check status', status: allDelivering ? 'ok' : 'warn' as string },
  ];

  // ── Audiences from ad sets ─────────────────────────────────────
  const audiences = allAdSets
    .map((adSet: any) => {
      const m = adSet.performance_metrics || {};
      const spend = parseFloat(m.spend || '0');
      const revenue = getActionValue(m.action_values, purchaseTypes);
      const conversions = getActionValue(m.actions, purchaseTypes)
        || getActionValue(m.actions, ['lead', 'offsite_conversion.fb_pixel_lead'])
        || getActionValue(m.actions, ['link_click']);
      const audRoas = spend > 0 && revenue > 0 ? revenue / spend : 0;
      const audCpa = conversions > 0 ? spend / conversions : 0;
      const freq = parseFloat(m.frequency || '0');
      const ctr = parseFloat(m.ctr || '0');
      return { name: adSet.name || 'Unnamed', roas: audRoas, spend, cpa: audCpa, freq, ctr };
    })
    .filter(a => a.spend > 0)
    .sort((a, b) => b.spend - a.spend) // Sort by spend to show most active first
    .slice(0, 4);

  const hasAnyRoas = audiences.some(a => a.roas > 0);
  const maxAudRoas = Math.max(...audiences.map(a => a.roas), 1);
  const maxAudSpend = Math.max(...audiences.map(a => a.spend), 1);

  // ── Age/Gender breakdown ───────────────────────────────────────
  const breakdowns = ageGenderData
    .map((row: any) => {
      const spend = parseFloat(row.spend || '0');
      const revenue = getActionValue(row.action_values, purchaseTypes);
      const rowRoas = spend > 0 && revenue > 0 ? revenue / spend : 0;
      const rowCtr = parseFloat(row.ctr || '0');
      const genderLabel = row.gender === 'male' ? 'Men' : row.gender === 'female' ? 'Women' : row.gender || '—';
      return { label: `${genderLabel} ${row.age || ''}`, roas: rowRoas, spend, ctr: rowCtr };
    })
    .filter(b => b.spend > 0)
    .sort((a, b) => (b.roas || b.ctr) - (a.roas || a.ctr))
    .slice(0, 6);

  const hasBreakdownRoas = breakdowns.some(b => b.roas > 0);
  const maxBkRoas = Math.max(...breakdowns.map(b => b.roas), 1);
  const maxBkCtr = Math.max(...breakdowns.map(b => b.ctr), 1);

  // ── Pixel quality from event stats ─────────────────────────────
  const pixelQualityRows = pixelEvents.length > 0
    ? pixelEvents.map((ev: any) => {
        const count = parseInt(ev.count || ev.value || '0');
        return { event: ev.event || ev.event_name || 'Unknown', count, score: Math.min(10, count > 0 ? Math.round(Math.log10(count + 1) * 3) : 0) };
      }).sort((a: any, b: any) => b.count - a.count).slice(0, 5)
    : null;

  // ── Action items (filtered by selected campaign) ────────────────
  const activeAdSetIds = selectedCampaignId === 'all'
    ? null // show all
    : new Set(activeCampaigns.flatMap(c => (c.ad_sets || []).map((as: any) => as.id)));

  const actionItems = (() => {
    // Merge both sources. The previous logic used an exclusive-OR gate that
    // dropped every detector recommendation as soon as any notification existed,
    // so the page only ever showed one item.
    const priorityRank: Record<string, number> = { CRITICAL: 0, HIGH: 1, OPPORTUNITY: 2, MEDIUM: 3, LOW: 4 };
    const items: any[] = [];
    for (const n of notifications) items.push({ ...n, source: 'notification' as const });
    for (const rec of recommendations) items.push({ ...rec, source: 'recommendation' as const });

    const seen = new Set<string>();
    const unique = items.filter(i => {
      if (!i.id || seen.has(i.id)) return false;
      seen.add(i.id);
      return true;
    });

    unique.sort((a, b) => (priorityRank[a.priority] ?? 99) - (priorityRank[b.priority] ?? 99));

    return unique
      .filter(item => !dismissedActions.has(item.id))
      .filter(item => {
        if (!activeAdSetIds) return true; // "all" selected
        return !item.related_entity_id || activeAdSetIds.has(item.related_entity_id);
      })
      .slice(0, 12);
  })();

  // ── Action handlers ────────────────────────────────────────────
  const handleExecuteAction = (actionType: string, entityId: string, entityName: string, cardId: string, confirmMsg: string) => {
    setConfirmAction({
      title: actionType === 'pause' ? 'Pause Ad Set' : actionType === 'budget' ? 'Adjust Budget' : 'Execute Action',
      message: `Are you sure you want to ${actionType} "${entityName}"?`,
      detail: 'This action will be sent to Meta and take effect immediately.',
      variant: actionType === 'pause' ? 'critical' : 'scale',
      onConfirm: async () => {
        if (!selectedAgent) return;
        await apiService.executeRecommendationAction(selectedAgent.id, actionType as any, entityId);
        setConfirmedActions(prev => ({ ...prev, [cardId]: confirmMsg }));
        showToast(`Action executed successfully`, 'success');
      },
    });
    setConfirmOpen(true);
  };

  const handleConfirm = async () => {
    if (!confirmAction) return;
    setConfirmLoading(true);
    try { await confirmAction.onConfirm(); }
    catch (err: any) { showToast(err.message || 'Action failed', 'error'); }
    finally { setConfirmLoading(false); setConfirmOpen(false); setConfirmAction(null); }
  };

  if (loading) {
    // Skeleton layout mirroring the real page so users see the shape of the
    // dashboard immediately. No spinning indicator, no layout shift when
    // real data lands.
    return (
      <div>
        <div className="flex items-center gap-3 mb-5">
          <Skeleton width={220} height={38} rounded="10px" />
          <Skeleton width={140} height={12} />
        </div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-[14px]">Your Numbers</div>
        <div className="grid grid-cols-5 gap-3 mb-8">
          {repeat(5, i => <MetricCardSkeleton key={i} />)}
        </div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-[14px]">Account Status</div>
        <div className="grid grid-cols-3 gap-3 mb-8">
          {repeat(6, i => <StatusCardSkeleton key={i} />)}
        </div>
        <div className="grid grid-cols-2 gap-5 mb-8">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-[14px]">Funnel</div>
            <FunnelSkeleton />
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-[14px]">Top Creatives</div>
            <div className="flex flex-col gap-3">
              {repeat(3, i => <CreativeCardSkeleton key={i} />)}
            </div>
          </div>
        </div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-[14px]">Actions Needed</div>
        <div className="flex flex-col gap-[10px]">
          {repeat(3, i => <ActionCardSkeleton key={i} />)}
        </div>
      </div>
    );
  }

  if (error && campaigns.length === 0) {
    return <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl text-sm">{error}</div>;
  }

  return (
    <div>
      {/* Campaign selector dropdown */}
      {campaigns.length > 0 && (
        <div className="flex items-center gap-3 mb-5">
          <select
            value={selectedCampaignId}
            onChange={e => setSelectedCampaignId(e.target.value)}
            className="py-[9px] px-[14px] bg-white border border-[#E8E7E3] rounded-[10px] text-[13.5px] text-[#111110] font-medium cursor-pointer outline-none min-w-[220px] appearance-none"
            style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg width=\'10\' height=\'6\' viewBox=\'0 0 10 6\' fill=\'none\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cpath d=\'M1 1l4 4 4-4\' stroke=\'%23AEADA8\' stroke-width=\'1.5\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 14px center', paddingRight: '36px' }}
          >
            <option value="all">All Campaigns</option>
            {campaigns.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <div className="text-[12px] text-[#AEADA8]">
            {activeCampaigns.length} campaign{activeCampaigns.length !== 1 ? 's' : ''} · {allAdSets.length} ad set{allAdSets.length !== 1 ? 's' : ''}
          </div>
        </div>
      )}

      {/* ── Section 1: Your Numbers ───────────────────────────── */}
      <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-3">Your Numbers</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-[10px] mb-[10px] overflow-hidden">
        {/* Hero: True Profit */}
        <div className="sm:col-span-2 lg:col-span-1 bg-[#111110] text-white rounded-[14px] border border-[#111110] p-5 hover:shadow-lg transition-shadow">
          <div className="text-[12px] font-medium text-white/[0.55] mb-[10px]">True Profit this period</div>
          <div className="font-display text-[38px] font-bold leading-none tracking-[-0.02em]">
            {trueProfit !== 0 ? `$${trueProfit.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '—'}
          </div>
          <div className={`text-[12.5px] font-medium mt-[6px] flex items-center gap-1 ${trueProfit >= 0 ? 'text-[#6EE7B7]' : 'text-[#FCA5A5]'}`}>
            {trueProfit >= 0 ? '↑' : '↓'} {trueProfit >= 0 ? 'Profitable' : 'Unprofitable'}
          </div>
          <div className="text-[11.5px] text-white/[0.4] mt-[3px]">
            Revenue ${totalRevenue.toLocaleString(undefined, { maximumFractionDigits: 0 })} · Ad spend ${totalSpend.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </div>
          {roas > 0 && (
            <div className="inline-flex items-center gap-[5px] px-[10px] py-[3px] bg-white/[0.12] rounded-full text-[12px] font-semibold text-[#6EE7B7] mt-[10px]">
              Efficiency ratio: {roas.toFixed(2)}×
            </div>
          )}
          <div className="mt-3">
            <Sparkline data={sparkSpend.length >= 2 ? sparkSpend : [0, 1]} color="rgba(255,255,255,0.5)" fill="rgba(255,255,255,0.08)" width={200} />
          </div>
        </div>

        {/* ROAS */}
        <div className="card p-5 hover:shadow-md transition-shadow">
          <div className="text-[12px] font-medium text-[#6B6A66] mb-[10px]">Return on ad spend</div>
          <div className="font-display text-[30px] font-bold leading-none tracking-[-0.02em]" style={{ color: colorByValue(roas, 2, 1) }}>
            {roas > 0 ? `${roas.toFixed(2)}×` : '—'}
          </div>
          <div className="text-[12.5px] font-medium mt-[6px] flex items-center gap-1" style={{ color: roas >= 2 ? '#16A34A' : '#D97706' }}>
            {roas >= 2 ? '↑ Above target' : roas > 0 ? '→ Monitoring' : ''}
          </div>
          <div className="mt-3"><Sparkline data={sparkRoas.length >= 2 ? sparkRoas : [0, 1]} color={colorByValue(roas, 2, 1)} /></div>
        </div>

        {/* CPA */}
        <div className="card p-5 hover:shadow-md transition-shadow">
          <div className="text-[12px] font-medium text-[#6B6A66] mb-[10px]">Cost per purchase</div>
          <div className="font-display text-[30px] font-bold leading-none tracking-[-0.02em]" style={{ color: cpa > 0 ? (cpa < 35 ? '#16A34A' : cpa < 50 ? '#D97706' : '#DC2626') : '#AEADA8' }}>
            {cpa > 0 ? `$${cpa.toFixed(2)}` : '—'}
          </div>
          <div className="text-[12.5px] font-medium mt-[6px] flex items-center gap-1" style={{ color: cpa > 35 ? '#DC2626' : '#16A34A' }}>
            {cpa > 0 ? (cpa > 35 ? '↑ Above target' : '↓ Below target') : ''}
          </div>
          <div className="mt-3"><Sparkline data={sparkCpa.length >= 2 ? sparkCpa : [0, 1]} color={cpa > 35 ? '#D97706' : '#16A34A'} /></div>
        </div>

        {/* CTR */}
        <div className="card p-5 hover:shadow-md transition-shadow">
          <div className="text-[12px] font-medium text-[#6B6A66] mb-[10px]">Ad click-through rate</div>
          <div className="font-display text-[30px] font-bold leading-none tracking-[-0.02em]" style={{ color: colorByValue(ctr, 2, 1) }}>
            {ctr > 0 ? `${ctr.toFixed(2)}%` : '—'}
          </div>
          <div className="text-[12.5px] font-medium mt-[6px] flex items-center gap-1 text-[#16A34A]">
            {ctr >= 1.5 ? '↑ Well above average' : ctr > 0 ? '→ Monitoring' : ''}
          </div>
          <div className="mt-3"><Sparkline data={sparkCtr.length >= 2 ? sparkCtr : [0, 1]} color={colorByValue(ctr, 2, 1)} /></div>
        </div>

        {/* Pacing */}
        <div className="card p-5 hover:shadow-md transition-shadow">
          <div className="text-[12px] font-medium text-[#6B6A66] mb-[10px]">Total spend</div>
          <div className="font-display text-[30px] font-bold leading-none tracking-[-0.02em]">
            ${totalSpend > 0 ? totalSpend.toLocaleString(undefined, { maximumFractionDigits: 0 }) : '0'}
          </div>
          <div className="text-[12.5px] font-medium mt-[6px] flex items-center gap-1 text-[#AEADA8]">
            of ${totalDailyBudget.toLocaleString(undefined, { maximumFractionDigits: 0 })} daily budget
          </div>
          <div className="mt-3">
            <div className="flex justify-between text-[11px] text-[#AEADA8] mb-[5px]">
              <span>{totalDailyBudget > 0 ? Math.round((totalSpend / totalDailyBudget) * 100) : 0}% used</span>
            </div>
            <div className="h-1 bg-[#E8E7E3] rounded-[3px] overflow-hidden">
              <div className="h-full rounded-[3px] bg-[#16A34A]" style={{ width: `${totalDailyBudget > 0 ? Math.min((totalSpend / totalDailyBudget) * 100, 100) : 0}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* ── Section 2: Account Status ─────────────────────────── */}
      <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-3 mt-8">Account Status</div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2 mb-[10px]">
        {healthCards.map((card, i) => (
          <div key={i} className="bg-white border border-[#E8E7E3] rounded-xl p-[14px] flex items-center gap-3">
            <span className="text-[18px] shrink-0">{card.icon}</span>
            <div>
              <div className="text-[11px] text-[#AEADA8] font-medium mb-[3px]">{card.label}</div>
              <div className={`text-[14px] font-bold ${card.status === 'ok' ? 'text-[#16A34A]' : card.status === 'warn' ? 'text-[#D97706]' : 'text-[#DC2626]'}`}>
                {card.value}
              </div>
              {card.sub && <div className="text-[11px] text-[#AEADA8] mt-[2px]">{card.sub}</div>}
            </div>
          </div>
        ))}
      </div>

      {/* ── Section 3: Funnel + Creatives ─────────────────────── */}
      <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-3 mt-8">Where people drop off</div>
      <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-[10px] mb-[10px]">
        {/* Funnel */}
        <div className="card p-[22px]">
          <div className="flex items-center justify-between mb-4">
            <div className="text-[14px] font-bold">Customer journey this period</div>
          </div>
          <div className="flex items-end gap-0 mb-4">
            {funnelSteps.map((step, i) => {
              // Use log scale so extreme differences (449K vs 32) don't make small bars invisible
              const logVal = step.value > 0 ? Math.log10(step.value + 1) : 0;
              const logMax = Math.log10(maxFunnelValue + 1);
              const barHeight = logMax > 0 ? Math.max(6, (logVal / logMax) * 60) : 4;
              return (
                <div key={i} className="flex-1 flex flex-col items-center px-1">
                  <div className="w-full flex items-end justify-center" style={{ height: 60 }}>
                    <div className="w-[65%] rounded-t-[4px]" style={{ height: barHeight, background: step.color }} />
                  </div>
                  <div className="text-[10px] text-[#AEADA8] text-center mt-[6px] font-medium uppercase tracking-[0.06em] leading-[1.3] whitespace-pre-line">{step.label}</div>
                  <div className="font-display text-[13px] font-bold text-center mt-[3px]">{step.value > 0 ? formatNum(step.value) : '—'}</div>
                  <div className="text-[11px] text-center mt-[1px] font-semibold" style={{ color: step.dropColor }}>
                    {step.drop !== null ? `${step.drop.toFixed(1)}%` : '—'}
                  </div>
                </div>
              );
            })}
          </div>
          {checkoutDropOff > 40 && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-[9px] text-[13px] text-[#6B6A66] leading-[1.5]">
              <b className="text-[#DC2626]">Big drop at checkout.</b> {checkoutDropOff}% of people who start checkout don't buy — check your checkout speed, shipping cost display, and payment options.
            </div>
          )}
        </div>

        {/* Creative Performance */}
        <div className="card p-[22px]">
          <div className="flex items-center justify-between mb-4">
            <div className="text-[14px] font-bold">Your ads</div>
          </div>
          {topAds.length > 0 ? (
            <div className="flex flex-col">
              {topAds.map((ad, i) => (
                <div key={ad.id} className={`flex items-center gap-3 py-[13px] ${i < topAds.length - 1 ? 'border-b border-[#E8E7E3]' : ''}`}>
                  <div className="w-9 h-9 rounded-lg bg-[#F7F7F5] border border-[#E8E7E3] overflow-hidden shrink-0 relative">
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
                      return (
                        <div className="w-full h-full flex items-center justify-center text-[16px]">
                          {ad.hookRate !== null ? '🎥' : '🖼'}
                        </div>
                      );
                    })()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13.5px] font-semibold truncate">{ad.name}</div>
                    <div className="text-[11.5px] text-[#AEADA8] mt-[1px]">${ad.spend.toFixed(0)} spent</div>
                  </div>
                  <div className="flex gap-[14px]">
                    <div className="text-right">
                      <div className="text-[14px] font-bold" style={{ color: colorByValue(ad.roas, 2.5, 1.5) }}>{ad.roas.toFixed(1)}×</div>
                      <div className="text-[10px] text-[#AEADA8] font-medium uppercase tracking-[0.06em]">ROAS</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[14px] font-bold" style={{ color: ad.hookRate !== null ? colorByValue(ad.hookRate, 40, 20) : '#AEADA8' }}>
                        {ad.hookRate !== null ? `${ad.hookRate.toFixed(0)}%` : '—'}
                      </div>
                      <div className="text-[10px] text-[#AEADA8] font-medium uppercase tracking-[0.06em]">Hook</div>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-[5px] shrink-0">
                    <span className={`text-[10.5px] font-bold px-2 py-[2px] rounded-[5px] ${ad.statusClass}`}>{ad.status}</span>
                    <div className="flex gap-[3px]">
                      {[1, 2, 3, 4, 5].map(n => (
                        <div key={n} className={`w-2 h-2 rounded-[2px] ${
                          n <= ad.fatigue
                            ? ad.fatigue >= 4 ? 'bg-[#DC2626]' : ad.fatigue >= 2 ? 'bg-[#D97706]' : 'bg-[#16A34A]'
                            : 'bg-[#E8E7E3]'
                        }`} />
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[13px] text-[#AEADA8] text-center py-8">No ad data available</div>
          )}
        </div>
      </div>

      {/* ── Section 4: Actions Needed ─────────────────────────── */}
      {(actionItems.length > 0 || optimizationLoading) && (
        <>
          <div className="flex items-center justify-between mb-[14px] mt-8">
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8]">Actions Needed</div>
            <div className="text-[12px] font-semibold text-[#6B6A66]">
              {actionItems.length > 0
                ? <>{actionItems.length} items · estimated impact <b className="text-[#111110]">+${Math.round(totalEstImpact)}/day</b>{optimizationLoading && <span className="ml-2 text-[#AEADA8]">· finding more…</span>}</>
                : <span className="text-[#AEADA8]">Looking for opportunities…</span>}
            </div>
          </div>
          {actionItems.length === 0 && optimizationLoading && (
            <div className="bg-white border border-[#E8E7E3] rounded-[14px] px-5 py-[18px] flex items-center gap-3">
              <div className="w-4 h-4 rounded-full border-2 border-[#AEADA8] border-t-transparent animate-spin" />
              <div className="text-[13px] text-[#6B6A66]">Analyzing campaigns for budget waste, creative fatigue, and scaling opportunities…</div>
            </div>
          )}
          <div className="flex flex-col gap-[10px]">
            {actionItems.map((item) => {
              const sev = item.source === 'recommendation' ? getSeverity(item) : (item.type || 'info');
              const sevStyle = sevMap[sev] || sevMap.info;
              const isOpen = expandedAction === item.id;
              const isConfirmed = confirmedActions[item.id];
              const headline = item.metric_label || item.title || 'Recommendation';
              const subtitle = item.message || '';
              const impact = item.source === 'recommendation' ? getImpactLabel(item) : '';
              const entityId = item.related_entity_id;
              const entityName = item.related_entity_name || 'Ad Set';

              return (
                <div key={item.id} className={`bg-white border border-[#E8E7E3] rounded-[14px] overflow-hidden hover:shadow-md transition-shadow ${sevStyle.border}`}>
                  <div className="flex items-center px-5 py-[18px] gap-4 cursor-pointer select-none" onClick={() => setExpandedAction(isOpen ? null : item.id)}>
                    <span className={`text-[10px] font-bold uppercase tracking-[0.08em] px-[9px] py-[3px] rounded-full shrink-0 ${sevStyle.badge}`}>{sevStyle.badgeLabel}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-[15px] font-semibold mb-[3px] truncate">{headline}</div>
                      <div className="text-[13px] text-[#6B6A66] truncate">{subtitle}</div>
                    </div>
                    {impact && <div className={`text-[13px] font-bold px-3 py-[5px] rounded-lg shrink-0 whitespace-nowrap ${sevStyle.impactClass}`}>{impact}</div>}
                    <span className={`text-[12px] text-[#AEADA8] shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}>▼</span>
                  </div>

                  {isOpen && (
                    <div className="border-t border-[#E8E7E3] px-[22px] py-5 bg-[#FAFAF9]">
                      <div className="text-[13.5px] text-[#6B6A66] leading-[1.7] mb-[18px] max-w-[600px]">{subtitle}</div>
                      <div className="flex gap-2 flex-wrap mb-5">
                        {item.detected_value !== undefined && (
                          <div className="px-3 py-[6px] bg-white border border-[#E8E7E3] rounded-lg text-[12.5px] text-[#6B6A66]">
                            Detected <b className="text-[#111110]">{typeof item.detected_value === 'number' ? `$${item.detected_value.toFixed(0)}` : item.detected_value}</b>
                          </div>
                        )}
                        {item.benchmark_value !== undefined && (
                          <div className="px-3 py-[6px] bg-white border border-[#E8E7E3] rounded-lg text-[12.5px] text-[#6B6A66]">
                            Benchmark <b className="text-[#111110]">{item.benchmark_value}</b>
                          </div>
                        )}
                        {item.confidence && (
                          <div className="px-3 py-[6px] bg-white border border-[#E8E7E3] rounded-lg text-[12.5px] text-[#6B6A66]">
                            Confidence <b className="text-[#111110]">{item.confidence}%</b>
                          </div>
                        )}
                        {entityName && (
                          <div className="px-3 py-[6px] bg-white border border-[#E8E7E3] rounded-lg text-[12.5px] text-[#6B6A66]">
                            Entity <b className="text-[#111110]">{entityName}</b>
                          </div>
                        )}
                      </div>

                      {!isConfirmed && entityId && (
                        <>
                          <div className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[#AEADA8] mb-[10px]">What would you like to do?</div>
                          <div className="flex gap-2 flex-wrap">
                            {/* Recommended action — always present, varies by severity */}
                            {(sev === 'critical' || sev === 'warning') && (
                              <button onClick={() => handleExecuteAction('pause', entityId, entityName, item.id, `Paused ${entityName}`)} className="flex flex-col p-[14px] bg-[#111110] text-white border-[1.5px] border-[#111110] rounded-[11px] cursor-pointer min-w-[160px] max-w-[220px] text-left hover:opacity-[0.85] transition-opacity">
                                <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-white/60 mb-[5px]">Recommended</div>
                                <div className="text-[13.5px] font-bold mb-1">Pause this ad set</div>
                                <div className="text-[11.5px] leading-[1.4] text-white/[0.55]">Stop all spending immediately. You can restart later.</div>
                              </button>
                            )}
                            {sev === 'opportunity' && (
                              <button onClick={() => handleExecuteAction('budget', entityId, entityName, item.id, 'Budget increased 40%')} className="flex flex-col p-[14px] bg-[#F0FDF4] border-[1.5px] border-[#BBF7D0] rounded-[11px] cursor-pointer min-w-[160px] max-w-[220px] text-left hover:shadow-md hover:-translate-y-[1px] transition-all">
                                <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#AEADA8] mb-[5px]">Recommended</div>
                                <div className="text-[13.5px] font-bold text-[#16A34A] mb-1">Increase 40%</div>
                                <div className="text-[11.5px] leading-[1.4] text-[#AEADA8]">Safe increase that avoids disrupting the algorithm's learning.</div>
                              </button>
                            )}
                            {sev === 'info' && (
                              <button onClick={() => handleExecuteAction('pause', entityId, entityName, item.id, `Excluded overlapping audience`)} className="flex flex-col p-[14px] bg-[#111110] text-white border-[1.5px] border-[#111110] rounded-[11px] cursor-pointer min-w-[160px] max-w-[220px] text-left hover:opacity-[0.85] transition-opacity">
                                <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-white/60 mb-[5px]">Recommended</div>
                                <div className="text-[13.5px] font-bold mb-1">Apply suggestion</div>
                                <div className="text-[11.5px] leading-[1.4] text-white/[0.55]">Let us handle this optimization for you.</div>
                              </button>
                            )}

                            {/* Conservative / alternative action */}
                            {(sev === 'critical' || sev === 'warning') && (
                              <button onClick={() => handleExecuteAction('budget', entityId, entityName, item.id, 'Budget reduced 50%')} className="flex flex-col p-[14px] bg-[#FFFBEB] border-[1.5px] border-[#FDE68A] rounded-[11px] cursor-pointer min-w-[160px] max-w-[220px] text-left hover:shadow-md hover:-translate-y-[1px] transition-all">
                                <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#AEADA8] mb-[5px]">Conservative</div>
                                <div className="text-[13.5px] font-bold text-[#D97706] mb-1">Cut budget in half</div>
                                <div className="text-[11.5px] leading-[1.4] text-[#AEADA8]">Reduce daily spend while you investigate.</div>
                              </button>
                            )}
                            {sev === 'opportunity' && (
                              <button onClick={() => handleExecuteAction('budget', entityId, entityName, item.id, 'Budget doubled')} className="flex flex-col p-[14px] bg-[#FFFBEB] border-[1.5px] border-[#FDE68A] rounded-[11px] cursor-pointer min-w-[160px] max-w-[220px] text-left hover:shadow-md hover:-translate-y-[1px] transition-all">
                                <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#AEADA8] mb-[5px]">Aggressive</div>
                                <div className="text-[13.5px] font-bold text-[#D97706] mb-1">Double the budget</div>
                                <div className="text-[11.5px] leading-[1.4] text-[#AEADA8]">Higher upside but may affect delivery efficiency.</div>
                              </button>
                            )}
                            {sev === 'info' && (
                              <button onClick={() => handleExecuteAction('pause', entityId, entityName, item.id, `Paused weaker ad set`)} className="flex flex-col p-[14px] bg-[#FEF2F2] border-[1.5px] border-[#FECACA] rounded-[11px] cursor-pointer min-w-[160px] max-w-[220px] text-left hover:shadow-md hover:-translate-y-[1px] transition-all">
                                <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#AEADA8] mb-[5px]">Simplify</div>
                                <div className="text-[13.5px] font-bold text-[#DC2626] mb-1">Pause the weaker one</div>
                                <div className="text-[11.5px] leading-[1.4] text-[#AEADA8]">Consolidate budget into the winner.</div>
                              </button>
                            )}

                            {/* Manual option — always present */}
                            <button onClick={() => setConfirmedActions(prev => ({ ...prev, [item.id]: 'Marked for manual review' }))} className="flex flex-col p-[14px] bg-white border-[1.5px] border-[#E8E7E3] rounded-[11px] cursor-pointer min-w-[160px] max-w-[220px] text-left hover:shadow-md hover:-translate-y-[1px] transition-all">
                              <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#AEADA8] mb-[5px]">Manual</div>
                              <div className="text-[13.5px] font-bold text-[#111110] mb-1">Review before deciding</div>
                              <div className="text-[11.5px] leading-[1.4] text-[#AEADA8]">Open the ad set so you can dig into the details yourself.</div>
                            </button>
                          </div>
                        </>
                      )}

                      {isConfirmed && (
                        <div className="flex items-center gap-2 p-[14px] bg-[#F0FDF4] border border-[#BBF7D0] rounded-[10px] text-[13.5px] text-[#16A34A] font-semibold mt-3">✓ {isConfirmed}</div>
                      )}

                      <div className="mt-[14px] pt-[14px] border-t border-[#E8E7E3] flex items-center gap-2">
                        <button onClick={() => setDismissedActions(prev => new Set([...prev, item.id]))} className="text-[12.5px] text-[#AEADA8] bg-transparent border-none cursor-pointer hover:text-[#6B6A66]">Dismiss this alert</button>
                        <span className="text-[#D4D3CE]">·</span>
                        <button onClick={() => setDismissedActions(prev => new Set([...prev, item.id]))} className="text-[12.5px] text-[#AEADA8] bg-transparent border-none cursor-pointer hover:text-[#6B6A66]">Remind me tomorrow</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ── Section 5: Audiences & Data Quality ───────────────── */}
      <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-3 mt-8">Audiences & Data Quality</div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-[10px] mb-[10px]">
        {/* Audiences */}
        <div className="card p-[22px]">
          <div className="flex items-center justify-between mb-4">
            <div className="text-[14px] font-bold">Who's buying</div>
          </div>
          {audiences.length > 0 ? (
            <div className="flex flex-col gap-2">
              {audiences.map((aud, i) => {
                // Use ROAS for bar if available, otherwise use spend proportion
                const barValue = hasAnyRoas ? (aud.roas / maxAudRoas) * 100 : (aud.spend / maxAudSpend) * 100;
                const barColor = hasAnyRoas ? colorByValue(aud.roas, 3, 2) : '#3B5BDB';
                return (
                  <div key={i} className="p-[13px] bg-[#F7F7F5] rounded-[10px] border border-[#E8E7E3]">
                    <div className="flex justify-between items-center mb-[6px]">
                      <div className="text-[13px] font-semibold truncate mr-2">{aud.name}</div>
                      <div className="font-display text-[16px] font-bold shrink-0" style={{ color: aud.roas > 0 ? colorByValue(aud.roas, 3, 2) : '#6B6A66' }}>
                        {aud.roas > 0 ? `${aud.roas.toFixed(1)}×` : `${aud.ctr.toFixed(1)}% CTR`}
                      </div>
                    </div>
                    <div className="h-[3px] bg-[#E8E7E3] rounded-[3px] overflow-hidden mb-[6px]">
                      <div className="h-full rounded-[3px]" style={{ width: `${barValue}%`, background: barColor }} />
                    </div>
                    <div className="flex gap-[10px]">
                      <div className="text-[11.5px] text-[#AEADA8]">Spent <span className="text-[#6B6A66] font-semibold">${aud.spend.toFixed(0)}</span></div>
                      <div className="text-[11.5px] text-[#AEADA8]">{aud.cpa > 0 ? <>Per conv <span className="text-[#6B6A66] font-semibold">${aud.cpa.toFixed(0)}</span></> : <>CTR <span className="text-[#6B6A66] font-semibold">{aud.ctr.toFixed(2)}%</span></>}</div>
                      <div className={`text-[11.5px] ${aud.freq > 4 ? 'text-[#DC2626]' : 'text-[#AEADA8]'}`}>
                        Freq <span className={`font-semibold ${aud.freq > 4 ? 'text-[#DC2626]' : 'text-[#6B6A66]'}`}>{aud.freq > 0 ? aud.freq.toFixed(1) : '—'}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-[13px] text-[#AEADA8] text-center py-6">No audience data available</div>
          )}
        </div>

        {/* Age/Gender Breakdown */}
        <div className="card p-[22px]">
          <div className="text-[14px] font-bold mb-4">Best-performing groups</div>
          {breakdowns.length > 0 ? (
            <div className="flex flex-col">
              {breakdowns.map((bk, i) => {
                const metricValue = hasBreakdownRoas ? bk.roas : bk.ctr;
                const maxMetric = hasBreakdownRoas ? maxBkRoas : maxBkCtr;
                const barWidth = maxMetric > 0 ? (metricValue / maxMetric) * 100 : 0;
                const metricColor = hasBreakdownRoas ? colorByValue(bk.roas, 3, 2) : colorByValue(bk.ctr, 3, 1.5);
                return (
                  <div key={i} className={`flex items-center gap-[10px] py-[9px] ${i < breakdowns.length - 1 ? 'border-b border-[#E8E7E3]' : ''}`}>
                    <div className="w-[80px] text-[12px] text-[#6B6A66] shrink-0">{bk.label}</div>
                    <div className="flex-1">
                      <div className="h-1 bg-[#E8E7E3] rounded-[3px] overflow-hidden">
                        <div className="h-full rounded-[3px]" style={{ width: `${barWidth}%`, background: metricColor }} />
                      </div>
                    </div>
                    <div className="text-[13.5px] font-bold w-12 text-right shrink-0" style={{ color: metricColor }}>
                      {hasBreakdownRoas ? `${bk.roas.toFixed(1)}×` : `${bk.ctr.toFixed(1)}%`}
                    </div>
                    <div className="text-[11.5px] text-[#AEADA8] w-12 text-right shrink-0">${bk.spend.toFixed(0)}</div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-[13px] text-[#AEADA8] text-center py-6">No breakdown data available</div>
          )}
        </div>

        {/* Pixel Quality */}
        <div className="card p-[22px]">
          <div className="flex items-center justify-between mb-4">
            <div className="text-[14px] font-bold">Tracking quality</div>
          </div>
          {pixelQualityRows ? (
            <div className="flex flex-col gap-2">
              {pixelQualityRows.map((px: any, i: number) => (
                <div key={i} className="flex items-center gap-3 p-[11px] bg-[#F7F7F5] rounded-[9px] border border-[#E8E7E3]">
                  <div className="text-[13px] font-medium flex-1">{px.event}</div>
                  <div className={`font-display text-[16px] font-bold`} style={{ color: colorByValue(px.score, 7, 5) }}>{px.score}</div>
                  <div className="w-[60px]">
                    <div className="h-1 bg-[#E8E7E3] rounded-[3px] overflow-hidden">
                      <div className="h-full rounded-[3px]" style={{ width: `${px.score * 10}%`, background: colorByValue(px.score, 7, 5) }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[13px] text-[#AEADA8] text-center py-6">
              {pixelInfo ? 'No event stats available' : 'Connect pixel to view tracking quality'}
            </div>
          )}
          {pixelInfo && !pixelInfo.enable_automatic_matching && (
            <div className="mt-[10px] p-[10px] bg-[#FFFBEB] border border-[#FDE68A] rounded-[9px] text-[12.5px] text-[#6B6A66] leading-[1.5]">
              Automatic matching is disabled. Enable it to improve event match quality and tracking accuracy.
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={confirmAction?.title || ''}
        message={confirmAction?.message || ''}
        detail={confirmAction?.detail}
        confirmLabel="Confirm"
        confirmVariant={confirmAction?.variant || 'accent'}
        loading={confirmLoading}
        onConfirm={handleConfirm}
        onCancel={() => { setConfirmOpen(false); setConfirmAction(null); }}
      />
    </div>
  );
};

export default ActionCenter;
