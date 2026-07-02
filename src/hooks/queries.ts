/**
 * Shared TanStack Query hooks for every Mongo-backed read endpoint.
 *
 * Central place that defines cache keys, so multiple pages calling the same
 * hook share both the request and the result. Navigating between Action
 * Center / Campaigns / Ad Sets / Ads / Top Creatives never re-fetches the
 * same data within the staleTime window.
 *
 * Cache key conventions:
 *   ['campaigns', agentId, datePreset]
 *   ['breakdown', kind, agentId, scopeId, datePreset]
 *   ['notifications', agentId]
 *   ['pixel-quality', agentId]
 *   ['ad-preview', agentId, adId]
 *   ['creative-thumbnails', agentId, ...creativeIds]
 */
import { useQuery } from '@tanstack/react-query';
import { apiService } from '../services/api';

/* ── Campaigns / hierarchical ──────────────────────────────────────────── */

export function useCampaigns(agentId: string | undefined, datePreset: string) {
  // For backward compatibility with existing pages, this hook returns the
  // campaigns array via .data. The sync metadata (lastSyncedAt, source)
  // is exposed on the same query result via select-style derivation in
  // useCampaignsSyncStatus below.
  return useQuery({
    queryKey: ['campaigns', agentId, datePreset],
    enabled: !!agentId,
    queryFn: async () => {
      const res = await apiService.getHierarchicalCampaigns(agentId!, datePreset);
      const raw = res.data;
      const campaigns = raw?.data?.campaigns || raw?.campaigns || [];
      // Stash sync metadata on the array itself (Array is an object). This
      // lets the topbar read last_synced_at without a second fetch and
      // without forcing every consumer to handle a wrapper object.
      (campaigns as any).__last_synced_at = raw?.last_synced_at || null;
      (campaigns as any).__source = raw?.source || (raw?.data?.last_synced_at ? 'mongo' : 'live');
      (campaigns as any).__currency = raw?.data?.currency || raw?.currency || null;
      return campaigns;
    },
  });
}

/**
 * Sync-metadata view of useCampaigns — for the topbar "synced X min ago"
 * indicator. Doesn't trigger a separate fetch; just observes the same cache
 * entry as useCampaigns and reads the stashed metadata.
 */
export function useCampaignsSyncStatus(agentId: string | undefined, datePreset: string) {
  const { data } = useCampaigns(agentId, datePreset);
  const lastSyncedAt = (data as any)?.__last_synced_at as string | null | undefined;
  const source = (data as any)?.__source as 'mongo' | 'live' | undefined;
  return { lastSyncedAt: lastSyncedAt || null, source: source || null };
}

/* ── Notifications ─────────────────────────────────────────────────────── */

export function useNotifications(agentId: string | undefined) {
  return useQuery({
    queryKey: ['notifications', agentId],
    enabled: !!agentId,
    queryFn: async () => {
      const res = await apiService.getNotifications(agentId!);
      return Array.isArray(res.data) ? res.data : [];
    },
  });
}

/* ── Daily breakdown for a campaign ────────────────────────────────────── */

export function useDailyBreakdown(
  agentId: string | undefined,
  campaignId: string | undefined,
  datePreset: string
) {
  return useQuery({
    queryKey: ['breakdown', 'daily', agentId, campaignId, datePreset],
    enabled: !!agentId && !!campaignId,
    queryFn: async () => {
      const res = await apiService.getDailyBreakdown(agentId!, campaignId!, datePreset);
      return res.data?.daily_data || [];
    },
  });
}

/* ── Age/gender breakdown ──────────────────────────────────────────────── */

export function useAgeGenderBreakdown(
  agentId: string | undefined,
  campaignId: string | undefined,
  datePreset: string
) {
  return useQuery({
    queryKey: ['breakdown', 'age-gender', agentId, campaignId, datePreset],
    enabled: !!agentId && !!campaignId,
    queryFn: async () => {
      const res = await apiService.getAgeGenderBreakdown(agentId!, campaignId!, datePreset);
      return res.data?.breakdowns || [];
    },
  });
}

/* ── Pixel quality ─────────────────────────────────────────────────────── */

export function usePixelQuality(agentId: string | undefined) {
  return useQuery({
    queryKey: ['pixel-quality', agentId],
    enabled: !!agentId,
    queryFn: async () => {
      const res = await apiService.getPixelQuality(agentId!);
      return res.data?.data || null;
    },
  });
}

/* ── Optimization analysis (per campaign) ──────────────────────────────── */

export function useOptimization(
  agentId: string | undefined,
  campaignId: string | undefined,
  modules: string[] = ['all']
) {
  return useQuery({
    queryKey: ['optimization', agentId, campaignId, modules.join(',')],
    enabled: !!agentId && !!campaignId,
    queryFn: async () => {
      const res = await apiService.runOptimizationAnalysis(agentId!, campaignId!, modules, false);
      return res.data;
    },
  });
}

/* ── Admin: users + agents ─────────────────────────────────────────────── */

export function useUsers() {
  return useQuery({
    queryKey: ['users'],
    queryFn: async () => {
      const res = await apiService.getUsers();
      return res.data || [];
    },
  });
}

export function useAgentsList() {
  return useQuery({
    queryKey: ['agents-list'],
    queryFn: async () => {
      const res = await apiService.getAgents();
      return res.data || [];
    },
  });
}

/* ── Cache-key constants exported so other modules (mutations,
   refresh button) can invalidate without re-deriving the key shape. ─── */
export const queryKeys = {
  campaigns: (agentId: string | undefined, datePreset: string) =>
    ['campaigns', agentId, datePreset] as const,
  notifications: (agentId: string | undefined) =>
    ['notifications', agentId] as const,
  optimization: (agentId: string | undefined, campaignId: string | undefined) =>
    ['optimization', agentId, campaignId] as const,
  breakdown: (kind: string, agentId: string | undefined, scopeId: string | undefined, datePreset: string) =>
    ['breakdown', kind, agentId, scopeId, datePreset] as const,
  pixelQuality: (agentId: string | undefined) =>
    ['pixel-quality', agentId] as const,
};
