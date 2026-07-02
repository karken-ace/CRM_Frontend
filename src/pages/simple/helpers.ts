/** Shared helpers for the simple-mode pages. Mirrors the metric math used
 *  in pages/ActionCenter.tsx so simple and complex modes show identical
 *  numbers from the same Meta API responses. */

export const PURCHASE_TYPES = ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'];
export const CHECKOUT_TYPES = ['initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout', 'omni_initiated_checkout'];
export const ATC_TYPES = ['add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart', 'omni_add_to_cart'];
export const VIEW_CONTENT_TYPES = ['view_content', 'offsite_conversion.fb_pixel_view_content', 'landing_page_view', 'omni_landing_page_view'];

/** Sum a single action_type's value from a Meta actions / action_values list. */
export function getActionValue(actions: any[] | undefined, types: string[]): number {
  if (!actions || !Array.isArray(actions)) return 0;
  for (const t of types) {
    const found = actions.find((a: any) => a.action_type === t);
    if (found) return parseFloat(found.value) || 0;
  }
  return 0;
}

/** Some Meta video metrics arrive as arrays of {action_type, value} pairs. */
export function getVideoMetricValue(metric: any): number {
  if (!metric) return 0;
  if (Array.isArray(metric)) {
    return metric.reduce((sum: number, item: any) => sum + (parseFloat(item.value) || 0), 0);
  }
  if (typeof metric === 'string' || typeof metric === 'number') return parseFloat(String(metric)) || 0;
  return 0;
}

/** Format a money amount with sensible decimals. */
export function fmtMoney(n: number, opts: { decimals?: number; sign?: boolean } = {}): string {
  const { decimals, sign } = opts;
  const sigh = sign && n > 0 ? '+' : '';
  if (decimals != null) return `${sigh}$${n.toFixed(decimals)}`;
  if (Math.abs(n) >= 1000) return `${sigh}$${Math.round(n).toLocaleString()}`;
  if (Math.abs(n) >= 10) return `${sigh}$${n.toFixed(0)}`;
  return `${sigh}$${n.toFixed(2)}`;
}

export function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(0)}K`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

/** Aggregate top-level totals from a campaign list returned by
 *  /meta/campaigns/hierarchical. Mirrors ActionCenter's math. */
export function aggregateCampaigns(campaigns: any[]) {
  const getMetricsList = (c: any): any[] => {
    const cm = c.performance_metrics;
    if (cm && cm.spend) return [cm];
    return (c.ad_sets || []).map((as: any) => as.performance_metrics).filter((m: any) => m && m.spend);
  };

  const allMetrics = campaigns.flatMap(getMetricsList);
  const allAdSets = campaigns.flatMap(c => c.ad_sets || []);

  const totalSpend = allMetrics.reduce((s, m) => s + (parseFloat(m.spend || '0') || 0), 0);
  const totalRevenue = allMetrics.reduce((s, m) => s + getActionValue(m.action_values, PURCHASE_TYPES), 0);
  const totalImpressions = allMetrics.reduce((s, m) => s + (parseInt(m.impressions || '0') || 0), 0);
  const totalClicks = allMetrics.reduce((s, m) => s + (parseInt(m.clicks || '0') || 0), 0);
  const totalInlineClicks = allMetrics.reduce((s, m) => s + (parseInt(m.inline_link_clicks || '0') || 0), 0);
  const totalLandingViews = allMetrics.reduce((s, m) => s + (parseInt(m.landing_page_views || '0') || 0), 0);

  const totalPurchases = allMetrics.reduce((s, m) => s + getActionValue(m.actions, PURCHASE_TYPES), 0);
  const totalInitCheckout = allMetrics.reduce((s, m) => s + getActionValue(m.actions, CHECKOUT_TYPES), 0);
  const totalAddToCart = allMetrics.reduce((s, m) => s + getActionValue(m.actions, ATC_TYPES), 0);
  const totalViewContent = allMetrics.reduce((s, m) => {
    const fromActions = getActionValue(m.actions, VIEW_CONTENT_TYPES);
    return s + (fromActions > 0 ? fromActions : (parseInt(m.landing_page_views || '0') || 0));
  }, 0);

  const roas = totalSpend > 0 ? totalRevenue / totalSpend : 0;
  const cpa = totalPurchases > 0 ? totalSpend / totalPurchases : 0;
  const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
  const aov = totalPurchases > 0 ? totalRevenue / totalPurchases : 0;

  // Frequency weighted by impressions: sum of (frequency*impressions) / total impressions
  let weightedFreq = 0;
  if (totalImpressions > 0) {
    const num = allMetrics.reduce((s, m) => s + (parseFloat(m.frequency || '0') || 0) * (parseInt(m.impressions || '0') || 0), 0);
    weightedFreq = num / totalImpressions;
  }

  return {
    allMetrics,
    allAdSets,
    totalSpend, totalRevenue, totalImpressions, totalClicks, totalInlineClicks, totalLandingViews,
    totalPurchases, totalInitCheckout, totalAddToCart, totalViewContent,
    roas, cpa, ctr, aov, weightedFreq,
  };
}

/** Convert a campaign hierarchy into a flat ad list with computed metrics.
 *  Used by the Your Ads grid + Today's losing/winning panels + Top Creatives. */
export interface FlatAd {
  id: string;
  name: string;
  spend: number;
  revenue: number;
  roas: number;
  cpa: number;
  impressions: number;
  purchases: number;
  freq: number;
  ctr: number;
  hookRate: number | null;       // 0–100
  holdRate: number | null;       // 0–100
  creativeScore: number;         // 0–100, computed
  fatigueLevel: number;          // 0–100, computed
  status: 'winning' | 'fading' | 'kill' | 'new' | 'neutral';
  createdAt: string | null;
  daysLive: number;
  creative: any;
  agentId?: string;
  campaignId?: string;
  adSetId?: string;
}

export function flattenAds(campaigns: any[]): FlatAd[] {
  const out: FlatAd[] = [];
  for (const c of campaigns) {
    for (const adSet of (c.ad_sets || [])) {
      const adSetM = adSet.performance_metrics || {};
      for (const ad of (adSet.ads || [])) {
        const adOwn = ad.performance_metrics || {};
        const hasOwn = !!adOwn.spend;
        const m = hasOwn ? adOwn : adSetM;
        const spend = parseFloat(m.spend || '0') || 0;
        const impressions = parseInt(m.impressions || '0') || 0;
        if (spend <= 0 && impressions <= 0) continue;

        const revenue = getActionValue(m.action_values, PURCHASE_TYPES);
        const purchases = getActionValue(m.actions, PURCHASE_TYPES);
        const roas = spend > 0 ? revenue / spend : 0;
        const cpa = purchases > 0 ? spend / purchases : 0;
        const freq = parseFloat(m.frequency || '0') || 0;
        const ctr = parseFloat(m.ctr || '0') || 0;

        const v3 = getActionValue(m.actions, ['video_view']) || getVideoMetricValue(m.video_30_sec_watched_actions);
        const hookRate = impressions > 0 && v3 > 0 ? (v3 / impressions) * 100 : null;

        const v15 = getVideoMetricValue(m.video_p75_watched_actions) || getVideoMetricValue(m.video_15_sec_watched_actions);
        const holdRate = v3 > 0 && v15 > 0 ? (v15 / v3) * 100 : null;

        const created = ad.created_time || null;
        const daysLive = created ? Math.max(0, Math.floor((Date.now() - new Date(created).getTime()) / 86400000)) : 0;

        // Creative score: ROAS-weighted with hook bonus, freq penalty
        const roasScore = Math.min(50, roas * 14);                       // 3.5× → 49
        const hookBonus = hookRate != null ? Math.min(25, hookRate * 0.85) : 12;  // 25% → 21
        const freqPenalty = Math.max(0, (freq - 2) * 7);                 // 4 → 14
        const ctrBonus = Math.min(25, ctr * 8);                          // 2% → 16
        const creativeScore = Math.round(Math.max(0, Math.min(100, roasScore + hookBonus + ctrBonus - freqPenalty)));

        const fatigueLevel = Math.round(Math.max(0, Math.min(100, freq * 22)));  // freq 4.5 → 99

        let status: FlatAd['status'] = 'neutral';
        if (daysLive < 3) status = 'new';
        else if (roas >= 2.5 && freq < 3) status = 'winning';
        else if (roas < 1.5 && freq > 3.5) status = 'kill';
        else if (freq > 2.5 && roas < 2.5) status = 'fading';
        else if (roas >= 2) status = 'winning';

        out.push({
          id: ad.id,
          name: ad.name || 'Unnamed Ad',
          spend, revenue, roas, cpa,
          impressions, purchases, freq, ctr,
          hookRate, holdRate, creativeScore, fatigueLevel,
          status, createdAt: created, daysLive,
          creative: ad.creative,
          campaignId: c.id,
          adSetId: adSet.id,
        });
      }
    }
  }
  return out;
}

/** Compute a 0–100 "ACES Score" for the score ring. Combines ROAS performance
 *  versus a 3× baseline, healthy frequency (< 2.5), and conversion rate. */
export function computeAcesScore(agg: ReturnType<typeof aggregateCampaigns>): number {
  if (agg.totalSpend === 0) return 0;
  const roasPart = Math.min(50, agg.roas * 14);              // 3.5× ≈ 49
  const freqPart = agg.weightedFreq > 0 ? Math.max(0, 25 - Math.max(0, agg.weightedFreq - 1.5) * 12) : 15;
  const convPart = agg.totalClicks > 0 ? Math.min(25, (agg.totalPurchases / agg.totalClicks) * 100 * 8) : 12;
  return Math.round(Math.max(0, Math.min(100, roasPart + freqPart + convPart)));
}

/** Render-safe count-up hook driver. Returns a string value that animates
 *  from `from` to `to` over `dur` ms when `key` changes. */
import { useEffect, useState } from 'react';
export function useCountUp(to: number, format: (v: number) => string, dur = 1000, deps: any[] = []): string {
  const [val, setVal] = useState<string>(format(0));
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(format(to * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, dur, ...deps]);
  return val;
}

/** Thumbnail URL extraction from a Meta creative object. Falls back to null
 *  if the creative was not hydrated. */
export function getCreativeThumbUrl(creative: any): string | null {
  if (!creative) return null;
  return (
    creative.thumbnail_url ||
    creative.image_url ||
    creative.object_story_spec?.video_data?.image_url ||
    creative.object_story_spec?.link_data?.picture ||
    null
  );
}

export function thumbBgForIndex(i: number): string {
  const palettes = ['#151520', '#0e1820', '#1a1230', '#1a160a', '#1a1205', '#160505'];
  return palettes[i % palettes.length];
}

export function emojiForName(name: string, fallback = '✨'): string {
  const lower = name.toLowerCase();
  if (lower.includes('before') || lower.includes('after')) return '✨';
  if (lower.includes('founder') || lower.includes('story')) return '🎬';
  if (lower.includes('ugc') || lower.includes('ingred')) return '🤳';
  if (lower.includes('test') || lower.includes('carousel')) return '💬';
  if (lower.includes('morning') || lower.includes('routine')) return '🌅';
  if (lower.includes('holiday') || lower.includes('bundle')) return '🛁';
  return fallback;
}
