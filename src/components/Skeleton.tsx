import React from 'react';

/**
 * Skeleton loading primitives.
 *
 * Replaces full-page spinners on dashboard pages so the user sees the page
 * shape immediately while data streams in. Gray blocks with a subtle pulse
 * — no spinning indicator, no layout shift when real content lands.
 *
 * Use the primitive `<Skeleton />` for one-off placeholders, or one of the
 * shape presets (MetricCard, StatusCard, ListRow, etc.) which match the
 * actual content shapes used on Action Center / Campaigns / AdSets / Ads.
 */

interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  className?: string;
  rounded?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width,
  height = 14,
  className = '',
  rounded = '6px',
}) => (
  <div
    className={`bg-[#E8E7E3] animate-pulse ${className}`}
    style={{
      width: typeof width === 'number' ? `${width}px` : width,
      height: typeof height === 'number' ? `${height}px` : height,
      borderRadius: rounded,
    }}
  />
);

/* ── Action Center: Your Numbers (5 metric cards across) ───────────────── */
export const MetricCardSkeleton: React.FC = () => (
  <div className="bg-white border border-[#E8E7E3] rounded-[14px] p-5 flex flex-col gap-3">
    <Skeleton width="50%" height={11} />
    <Skeleton width="70%" height={26} />
    <Skeleton width="100%" height={26} rounded="4px" />
  </div>
);

/* ── Action Center: Account Status (6 health cards) ────────────────────── */
export const StatusCardSkeleton: React.FC = () => (
  <div className="bg-white border border-[#E8E7E3] rounded-[14px] p-4 flex items-center gap-3">
    <Skeleton width={32} height={32} rounded="8px" />
    <div className="flex-1 flex flex-col gap-2">
      <Skeleton width="60%" height={12} />
      <Skeleton width="40%" height={10} />
    </div>
  </div>
);

/* ── Action Center: Funnel (6 bars descending) ─────────────────────────── */
export const FunnelSkeleton: React.FC = () => (
  <div className="flex flex-col gap-2">
    {[100, 88, 70, 52, 34, 18].map((w, i) => (
      <div key={i} className="flex items-center gap-3">
        <Skeleton width={70} height={10} />
        <Skeleton width={`${w}%`} height={28} rounded="6px" />
      </div>
    ))}
  </div>
);

/* ── Generic list row — Campaigns / AdSets / Ads ───────────────────────── */
export const ListRowSkeleton: React.FC<{ thumbnail?: boolean }> = ({ thumbnail }) => (
  <div className="bg-white border border-[#E8E7E3] rounded-[14px] px-5 py-[18px] flex items-center gap-4">
    {thumbnail && <Skeleton width={56} height={56} rounded="10px" />}
    <div className="flex-1 flex flex-col gap-2 min-w-0">
      <Skeleton width="60%" height={14} />
      <Skeleton width="35%" height={11} />
    </div>
    <div className="flex gap-3 shrink-0">
      <Skeleton width={64} height={28} rounded="6px" />
      <Skeleton width={64} height={28} rounded="6px" />
      <Skeleton width={64} height={28} rounded="6px" />
    </div>
  </div>
);

/* ── Top Creatives: card grid ──────────────────────────────────────────── */
export const CreativeCardSkeleton: React.FC = () => (
  <div className="bg-white border border-[#E8E7E3] rounded-[14px] overflow-hidden">
    <Skeleton width="100%" height={180} rounded="0px" />
    <div className="p-4 flex flex-col gap-3">
      <Skeleton width="80%" height={14} />
      <Skeleton width="50%" height={11} />
      <div className="flex gap-2 mt-1">
        <Skeleton width="33%" height={32} rounded="6px" />
        <Skeleton width="33%" height={32} rounded="6px" />
        <Skeleton width="33%" height={32} rounded="6px" />
      </div>
    </div>
  </div>
);

/* ── Action item card (used inside Actions Needed) ─────────────────────── */
export const ActionCardSkeleton: React.FC = () => (
  <div className="bg-white border border-[#E8E7E3] rounded-[14px] px-5 py-[18px] flex items-center gap-4">
    <Skeleton width={56} height={20} rounded="9999px" />
    <div className="flex-1 flex flex-col gap-2 min-w-0">
      <Skeleton width="55%" height={14} />
      <Skeleton width="80%" height={11} />
    </div>
    <Skeleton width={70} height={26} rounded="6px" />
  </div>
);

/* ── Helpers to render N skeletons quickly ─────────────────────────────── */
export function repeat<T>(n: number, render: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => render(i));
}
