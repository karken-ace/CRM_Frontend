import React from 'react';
import { formatCurrency } from '../utils/currency';

export interface CreativeData {
  id: string;
  creativeId?: string;
  rank: number;
  name: string;
  campaignName: string;
  adSetName: string;
  format: 'Video' | 'Carousel' | 'Image' | 'Dynamic';
  status: 'top' | 'fading' | 'kill' | 'new' | 'active';
  roas: number;
  hookRate: number | null;
  ctr: number;
  spend: number;
  purchases: number;
  frequency: number;
  impressions: number;
  createdTime?: string;
  thumbnailUrl?: string;
  trend: 'up' | 'down' | 'flat';
  /** Live Meta effective_status — drives the Pause / Resume toggle. */
  effectiveStatus?: 'ACTIVE' | 'PAUSED' | 'ARCHIVED' | 'DELETED' | string;
  /** True while a pause/resume request is in flight; button shows spinner + disabled. */
  isMutating?: boolean;
}

interface CreativeCardProps {
  creative: CreativeData;
  onAnalyze: (creative: CreativeData) => void;
  onAction?: (action: string, creative: CreativeData) => void;
  /** Ad-account billing currency (ISO 4217). Falls back to USD if missing. */
  currency?: string | null;
}

const badgeConfig: Record<string, { cls: string; label: string }> = {
  top: { cls: 'bg-[rgba(110,231,183,0.22)] border-[rgba(110,231,183,0.4)] text-[#6EE7B7]', label: 'Top Performer' },
  fading: { cls: 'bg-[rgba(245,158,11,0.22)] border-[rgba(245,158,11,0.4)] text-[#FCD34D]', label: 'Fading' },
  kill: { cls: 'bg-[rgba(239,68,68,0.22)] border-[rgba(239,68,68,0.4)] text-[#FCA5A5]', label: 'Kill it' },
  new: { cls: 'bg-[rgba(59,130,246,0.22)] border-[rgba(59,130,246,0.4)] text-[#93C5FD]', label: 'New' },
  active: { cls: 'bg-[rgba(255,255,255,0.12)] border-[rgba(255,255,255,0.2)] text-[rgba(255,255,255,0.6)]', label: 'Active' },
};

const rankEmoji = ['🥇', '🥈', '🥉'];

const CreativeCard: React.FC<CreativeCardProps> = ({ creative, onAnalyze, onAction, currency }) => {
  const c = creative;
  const badge = badgeConfig[c.status] || badgeConfig.active;
  const isTop = c.status === 'top';
  const isPaused = c.effectiveStatus === 'PAUSED';
  const isMutating = !!c.isMutating;
  const counterLabel = c.format === 'Video' ? '▶ Video' : c.format === 'Carousel' ? '1/5' : c.format;
  const hookDisplay = c.hookRate !== null ? `${c.hookRate.toFixed(0)}%` : '—';
  const roasColor = c.roas >= 3 ? '#6EE7B7' : c.roas >= 2 ? '#FCD34D' : '#FCA5A5';

  return (
    <div
      className={`rounded-2xl overflow-hidden relative transition-all duration-200 hover:-translate-y-[3px] group animate-fade-up ${
        isTop ? 'shadow-[0_0_0_2px_#6EE7B7,0_8px_28px_rgba(110,231,183,0.15)]' : 'shadow-[0_4px_20px_rgba(0,0,0,0.15)]'
      } hover:shadow-[0_12px_36px_rgba(0,0,0,0.25)]`}
      style={{ background: '#1A1C2E' }}
    >
      {/* Static thumbnail for all formats — no auto-playing video. Video
          creatives are still flagged by the "▶ Video" counter badge below
          so users can tell videos from images at a glance, but the thumb
          itself stays as an image. Click on the thumb opens the analysis
          panel (which can show video playback on demand). */}
      <div
        className="relative w-full overflow-hidden bg-[#0f0f1a]"
        style={{ aspectRatio: '3/2' }}
      >
        {c.thumbnailUrl ? (
          <img
            src={c.thumbnailUrl}
            alt={c.name}
            loading="lazy"
            onClick={() => onAnalyze(c)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04] cursor-pointer"
          />
        ) : (
          <div onClick={() => onAnalyze(c)} className="w-full h-full flex items-center justify-center text-[40px] bg-gradient-to-br from-[#1A1C2E] to-[#22253A] cursor-pointer">
            {c.format === 'Video' ? '🎥' : c.format === 'Carousel' ? '🖼' : '📷'}
          </div>
        )}

        {/* Counter */}
        <div className="absolute top-[10px] left-3 z-[5] px-[9px] py-[3px] rounded-[6px] text-[12px] font-bold text-white" style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(6px)' }}>
          {counterLabel}
        </div>

        {/* Status badge */}
        <div className={`absolute top-[10px] right-3 z-[5] px-3 py-1 rounded-[7px] text-[11px] font-bold border ${badge.cls}`} style={{ backdropFilter: 'blur(8px)' }}>
          {badge.label}
        </div>

        {/* Paused overlay — fades the creative and tags it as paused */}
        {isPaused && (
          <div className="absolute inset-0 z-[4] flex items-center justify-center pointer-events-none" style={{ background: 'rgba(10,10,20,0.55)', backdropFilter: 'grayscale(60%)' }}>
            <div className="px-3 py-[5px] rounded-[8px] text-[12px] font-bold text-white border border-white/20" style={{ background: 'rgba(0,0,0,0.6)' }}>
              ⏸ Paused
            </div>
          </div>
        )}

        {/* Hover overlay — full-card gradient, reveals the analyze button. */}
        <div
          className="absolute inset-0 z-10 flex flex-col justify-end p-3 gap-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
          style={{ background: 'linear-gradient(to top, rgba(10,10,20,0.92) 0%, rgba(10,10,20,0.3) 55%, transparent 100%)' }}
        >
          <button
            onClick={(e) => { e.stopPropagation(); onAnalyze(c); }}
            className="w-full py-[11px] rounded-[9px] text-white text-[13.5px] font-bold flex items-center justify-center gap-[7px] border-none cursor-pointer transition-opacity hover:opacity-[0.92]"
            style={{ background: 'linear-gradient(90deg, #38BDF8 0%, #818CF8 50%, #A78BFA 100%)', boxShadow: '0 4px 16px rgba(99,102,241,0.4)' }}
          >
            ✨ AI Analyze
          </button>
          <div className="flex gap-[6px]">
            {c.format === 'Video' && (
              <button onClick={(e) => { e.stopPropagation(); onAction?.('clone', c); }} className="flex-1 py-2 px-[6px] rounded-lg text-[#A78BFA] text-[11.5px] font-semibold flex items-center justify-center gap-[5px] cursor-pointer border transition-colors hover:bg-[rgba(124,58,237,0.25)]" style={{ background: 'rgba(124,58,237,0.15)', borderColor: 'rgba(124,58,237,0.3)' }}>
                ✦ Clone
              </button>
            )}
            <button onClick={(e) => { e.stopPropagation(); onAction?.('preview', c); }} className="flex-1 py-2 px-[6px] rounded-lg text-[rgba(255,255,255,0.85)] text-[11.5px] font-semibold flex items-center justify-center gap-[5px] cursor-pointer border transition-colors" style={{ background: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.15)' }}>
              👁 Preview
            </button>
            {isPaused ? (
              <button
                disabled={isMutating}
                onClick={(e) => { e.stopPropagation(); onAction?.('resume', c); }}
                className="flex-1 py-2 px-[6px] rounded-lg text-[#6EE7B7] text-[11.5px] font-semibold flex items-center justify-center gap-[5px] cursor-pointer border transition-colors hover:bg-[rgba(110,231,183,0.25)] disabled:opacity-50 disabled:cursor-wait"
                style={{ background: 'rgba(16,185,129,0.15)', borderColor: 'rgba(110,231,183,0.35)' }}
              >
                {isMutating ? '…' : '▶ Resume'}
              </button>
            ) : c.status === 'kill' ? (
              <button
                disabled={isMutating}
                onClick={(e) => { e.stopPropagation(); onAction?.('kill', c); }}
                className="flex-1 py-2 px-[6px] rounded-lg text-[#FCA5A5] text-[11.5px] font-semibold flex items-center justify-center gap-[5px] cursor-pointer border transition-colors hover:bg-[rgba(239,68,68,0.35)] disabled:opacity-50 disabled:cursor-wait"
                style={{ background: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.15)' }}
              >
                {isMutating ? '…' : '✕ Kill'}
              </button>
            ) : (
              <button
                disabled={isMutating}
                onClick={(e) => { e.stopPropagation(); onAction?.('pause', c); }}
                className="flex-1 py-2 px-[6px] rounded-lg text-[rgba(255,255,255,0.85)] text-[11.5px] font-semibold flex items-center justify-center gap-[5px] cursor-pointer border transition-colors disabled:opacity-50 disabled:cursor-wait"
                style={{ background: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.15)' }}
              >
                {isMutating ? '…' : '⏸ Pause'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="px-4 pt-[14px] pb-4 cursor-pointer" onClick={() => onAnalyze(c)}>
        {/* Rank + title */}
        <div className="flex items-center gap-[10px] mb-[6px]">
          <div className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center text-[11px] font-extrabold border ${
            c.rank === 1 ? 'bg-[rgba(251,191,36,0.15)] border-[rgba(251,191,36,0.3)] text-[#FCD34D]'
            : c.rank === 2 ? 'bg-[rgba(156,163,175,0.15)] border-[rgba(156,163,175,0.3)] text-[#D1D5DB]'
            : c.rank === 3 ? 'bg-[rgba(180,120,60,0.15)] border-[rgba(180,120,60,0.3)] text-[#FDBA74]'
            : 'bg-[#22253A] border-[rgba(255,255,255,0.1)] text-[rgba(255,255,255,0.5)]'
          }`}>
            {c.rank <= 3 ? rankEmoji[c.rank - 1] : `#${c.rank}`}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[14px] font-bold text-white truncate leading-[1.2]">{c.name}</div>
            <div className="text-[11.5px] text-[rgba(255,255,255,0.35)] mt-[2px] truncate">{c.campaignName}</div>
          </div>
        </div>

        {/* Metrics */}
        <div className="flex flex-col mt-3">
          <div className="flex items-center gap-[10px] py-[9px]" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
            <div className="w-[9px] h-[9px] rounded-full shrink-0 bg-[#A78BFA]" />
            <div className="text-[13px] text-[rgba(255,255,255,0.55)] flex-1">Amount Spent</div>
            <div className="text-[14px] font-bold text-white">
              {formatCurrency(c.spend, currency, { fractionDigits: 0 })}
              <span className={`text-[11px] ml-1 ${c.trend === 'up' ? 'text-[#6EE7B7]' : c.trend === 'down' ? 'text-[#FCA5A5]' : 'text-[rgba(255,255,255,0.35)]'}`}>
                {c.trend === 'up' ? '↗' : c.trend === 'down' ? '↘' : '→'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-[10px] py-[9px]" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
            <div className="w-[9px] h-[9px] rounded-full shrink-0 bg-[#60A5FA]" />
            <div className="text-[13px] text-[rgba(255,255,255,0.55)] flex-1">Purchases</div>
            <div className="text-[14px] font-bold text-white">{c.purchases > 0 ? c.purchases : '—'}</div>
          </div>
          <div className="flex items-center gap-[10px] py-[9px]" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
            <div className="w-[9px] h-[9px] rounded-full shrink-0 bg-[#FCD34D]" />
            <div className="text-[13px] text-[rgba(255,255,255,0.55)] flex-1">Hook Rate</div>
            <div className="text-[14px] font-bold text-white">{hookDisplay}</div>
          </div>
          <div className="flex items-center gap-[10px] py-[9px]">
            <div className="w-[9px] h-[9px] rounded-full shrink-0 bg-[#6EE7B7]" />
            <div className="text-[13px] text-[rgba(255,255,255,0.55)] flex-1">ROAS</div>
            <div className="text-[14px] font-bold" style={{ color: roasColor }}>{c.roas > 0 ? `${c.roas.toFixed(1)}×` : '—'}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CreativeCard;
