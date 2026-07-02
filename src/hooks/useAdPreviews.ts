import { useState, useEffect, useMemo } from 'react';
import { apiService } from '../services/api';

/**
 * Hook that fetches Meta ad preview iframe URLs for a list of ad IDs.
 * Returns a map of ad_id → iframe_src (interactive ad preview URL).
 *
 * Each preview is a separate Meta API call, so requests are fired in
 * parallel chunks to avoid rate limits.
 *
 * No caching — fetches fresh every time adIds or agentId changes.
 */
export function useAdPreviews(
  agentId: string | undefined,
  adIds: string[],
  adFormat: string = 'DESKTOP_FEED_STANDARD',
  concurrency: number = 3
): Record<string, string> {
  const [previews, setPreviews] = useState<Record<string, string>>({});

  // Stable cache key for the adIds array (useEffect dep)
  const adIdsKey = useMemo(() => adIds.slice().sort().join(','), [adIds]);

  useEffect(() => {
    if (!agentId || adIds.length === 0) return;

    let cancelled = false;
    setPreviews({}); // reset when inputs change

    console.log(`[useAdPreviews] Fetching ${adIds.length} ad previews (${adFormat})...`);

    const processOne = async (adId: string) => {
      try {
        const res = await apiService.getAdPreview(agentId, adId, adFormat);
        const data = res.data;
        if (data?.status === 'success' && data.iframe_src) {
          if (!cancelled) {
            setPreviews(prev => ({ ...prev, [adId]: data.iframe_src }));
          }
        } else {
          console.warn(`[useAdPreviews] No preview for ${adId}:`, data?.message || 'no iframe_src');
        }
      } catch (err: any) {
        console.error(`[useAdPreviews] Failed for ${adId}:`, err?.response?.data?.detail || err.message);
      }
    };

    const run = async () => {
      for (let i = 0; i < adIds.length; i += concurrency) {
        if (cancelled) return;
        const chunk = adIds.slice(i, i + concurrency);
        await Promise.all(chunk.map(processOne));
      }
      if (!cancelled) console.log(`[useAdPreviews] Done fetching ${adIds.length} previews`);
    };

    run();
    return () => { cancelled = true; };
  }, [agentId, adIdsKey, adFormat]);

  return previews;
}
