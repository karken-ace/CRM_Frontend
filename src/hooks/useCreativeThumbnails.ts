import { useEffect, useMemo, useState } from 'react';
import { apiService } from '../services/api';

export interface CreativeInfo {
  thumbnail_url?: string;
  video_id?: string;
  object_type?: string; // "VIDEO", "PHOTO", "SHARE", "STATUS"
  image_hash?: string;
  is_video?: boolean;
}

/**
 * Hook that fetches creative thumbnail URLs + type info for a list of campaigns.
 * Call after getHierarchicalCampaigns — extracts creative IDs from ads,
 * fetches thumbnails via a separate API call, and returns a map.
 *
 * No caching — fetches fresh every time campaigns change.
 *
 * Usage:
 *   const creatives = useCreativeThumbnails(agentId, campaigns);
 *   const info = creatives[ad.creative?.id]; // { thumbnail_url, video_id, object_type }
 *   const isVideo = !!info?.video_id || info?.object_type === 'VIDEO';
 */
export function useCreativeThumbnails(
  agentId: string | undefined,
  campaigns: any[]
): Record<string, CreativeInfo> {
  const [creatives, setCreatives] = useState<Record<string, CreativeInfo>>({});

  // Derive a stable joined-key from the actual set of creative IDs the
  // caller is asking about. Previously the effect depended on the campaigns
  // array reference — TanStack Query returns a fresh array on every cache
  // patch (e.g. after a status toggle), which triggered an unnecessary
  // thumbnail refetch even though the underlying creative set hadn't
  // changed. Joining on a sorted ID string makes the dependency value-
  // based: the effect only fires when the actual creative set changes.
  const creativeIdsKey = useMemo(() => {
    const ids = new Set<string>();
    for (const campaign of campaigns || []) {
      for (const adSet of (campaign.ad_sets || [])) {
        for (const ad of (adSet.ads || [])) {
          const cid = ad.creative?.id;
          if (cid) ids.add(cid);
        }
      }
    }
    return [...ids].sort().join(',');
  }, [campaigns]);

  useEffect(() => {
    if (!agentId || !creativeIdsKey) return;
    const ids = creativeIdsKey.split(',').filter(Boolean);
    if (ids.length === 0) return;
    let cancelled = false;
    apiService.getCreativeThumbnails(agentId, ids)
      .then(res => {
        if (cancelled) return;
        setCreatives(res.data?.thumbnails || {});
      })
      .catch(err => {
        if (cancelled) return;
        console.error('[useCreativeThumbnails] Failed:', err?.response?.data || err.message);
      });
    return () => { cancelled = true; };
  }, [agentId, creativeIdsKey]);

  return creatives;
}

/** Detect if a creative is a video ad based on Meta's AdCreative fields.
 *  Ref: https://developers.facebook.com/docs/marketing-api/reference/ad-creative/
 */
export function isVideoCreative(info?: CreativeInfo): boolean {
  if (!info) return false;
  if (typeof info.is_video === 'boolean') return info.is_video;
  return !!info.video_id || info.object_type === 'VIDEO';
}
