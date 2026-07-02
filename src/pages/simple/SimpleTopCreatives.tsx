import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAgent } from '../../contexts/AgentContext';
import { useCampaigns } from '../../hooks/queries';
import { useCreativeThumbnails } from '../../hooks/useCreativeThumbnails';
import { flattenAds, FlatAd, emojiForName, thumbBgForIndex } from './helpers';
import { showToast } from '../../components/Toast';

type Status = 'all' | 'winner' | 'fading' | 'kill';

const SimpleTopCreatives: React.FC = () => {
  const navigate = useNavigate();
  const { selectedAgent } = useAgent();
  // Top Creatives ranks ads by performance over time, which only makes
  // sense over a wider window — short windows starve the ranking of
  // signal (today often has 0 ads with measurable ROAS). Lock to 30d.
  const campaignsQuery = useCampaigns(selectedAgent?.id, 'last_30d');
  const campaigns = (campaignsQuery.data || []) as any[];
  const thumbs = useCreativeThumbnails(selectedAgent?.id, campaigns);

  const ranked = useMemo(() => {
    return flattenAds(campaigns)
      .filter(a => a.impressions > 0 || a.spend > 0)
      .sort((a, b) => b.creativeScore - a.creativeScore)
      .map((a, i) => ({ ...a, rank: i + 1 }));
  }, [campaigns]);

  const [filter, setFilter] = useState<Status>('all');

  const filtered = useMemo(() => {
    if (filter === 'all') return ranked;
    if (filter === 'winner') return ranked.filter(a => a.status === 'winning' || a.status === 'new');
    if (filter === 'fading') return ranked.filter(a => a.status === 'fading');
    if (filter === 'kill') return ranked.filter(a => a.status === 'kill');
    return ranked;
  }, [ranked, filter]);

  const [selId, setSelId] = useState<string | null>(null);
  React.useEffect(() => {
    if (!selId && filtered.length > 0) setSelId(filtered[0].id);
    if (selId && !filtered.find(a => a.id === selId) && filtered.length > 0) setSelId(filtered[0].id);
  }, [filtered, selId]);
  const selected = filtered.find(a => a.id === selId);

  const onCopyBrief = async () => {
    if (!selected) return;
    const txt = buildBrief(selected);
    try {
      await navigator.clipboard.writeText(txt);
      showToast('Brief copied', 'success');
    } catch {
      showToast('Brief ready', 'info');
    }
  };

  return (
    <section className="screen active" id="screen-topcreatives">
      <div className="tc-layout">
        {/* LEFT */}
        <div className="tc-left">
          <div className="tc-header">
            <div className="ph-row">
              <div>
                <div className="ph-title">Top Creatives</div>
                <div className="ph-sub">{ranked.length} active creative{ranked.length === 1 ? '' : 's'} · sorted by performance</div>
              </div>
            </div>
          </div>

          <div className="tc-filter-bar">
            {(['all', 'winner', 'fading', 'kill'] as Status[]).map(s => (
              <button
                key={s}
                type="button"
                className={`ftab${filter === s ? ' active' : ''}`}
                onClick={() => setFilter(s)}
              >
                {s === 'all' ? 'All' : s === 'winner' ? 'Winners' : s === 'fading' ? 'Fading' : 'Kill'}
              </button>
            ))}
          </div>

          <div className="cc-grid">
            {campaignsQuery.isLoading && filtered.length === 0 && (
              <>
                {[0, 1, 2, 3, 4].map(i => (
                  <div key={`sk-${i}`} className="cc">
                    <div className="sk sk-thumb" style={{ aspectRatio: '16/9', borderRadius: 0 }} />
                    <div style={{ padding: '10px 13px 12px' }}>
                      <div className="sk sk-line-l" style={{ width: '85%', marginBottom: 9 }} />
                      <div style={{ display: 'flex', gap: 8 }}>
                        <div className="sk sk-line-xl" style={{ flex: 1, height: 22 }} />
                        <div className="sk sk-line-xl" style={{ flex: 1, height: 22 }} />
                        <div className="sk sk-line-xl" style={{ flex: 1, height: 22 }} />
                      </div>
                    </div>
                  </div>
                ))}
              </>
            )}
            {!campaignsQuery.isLoading && filtered.length === 0 && (
              <div style={{ padding: 30, textAlign: 'center', color: '#999', fontSize: 13 }}>
                No creatives match this filter.
              </div>
            )}
            {filtered.map((a, i) => {
              const thumbUrl = thumbs[a.creative?.id]?.thumbnail_url;
              const isWinner = a.status === 'winning' || a.status === 'new';
              const isFading = a.status === 'fading';
              const isKill = a.status === 'kill';
              return (
                <div
                  key={a.id}
                  className={`cc${a.id === selId ? ' sel' : ''}`}
                  onClick={() => setSelId(a.id)}
                >
                  <div className="cc-thumb" style={{ background: thumbUrl ? '#000' : thumbBgForIndex(i) }}>
                    {thumbUrl ? <img src={thumbUrl} alt="" /> : <span>{emojiForName(a.name)}</span>}
                    <div className={`cc-rank-badge${a.rank === 1 ? ' gold' : ''}`}>#{a.rank}</div>
                    {isWinner && <div className="cc-status-tag winner">Winner</div>}
                    {isFading && <div className="cc-status-tag fading">Fading</div>}
                    {isKill && <div className="cc-status-tag kill">Kill</div>}
                  </div>
                  <div className="cc-body">
                    <div className="cc-name">{a.name}</div>
                    <div className="cc-metrics">
                      <div className="cc-m">
                        <div className="cc-m-val" style={{ color: isWinner ? '#15803D' : isKill ? '#DC2626' : isFading ? '#D97706' : '#111' }}>
                          {a.roas > 0 ? `${a.roas.toFixed(1)}×` : '—'}
                        </div>
                        <div className="cc-m-lbl">ROAS</div>
                      </div>
                      <div className="cc-m">
                        <div className="cc-m-val">{a.purchases.toLocaleString()}</div>
                        <div className="cc-m-lbl">Purchases</div>
                      </div>
                      <div className="cc-m">
                        <div className="cc-m-val">{a.hookRate != null ? `${Math.round(a.hookRate)}%` : '—'}</div>
                        <div className="cc-m-lbl">
                          <span className="tip-wrap">
                            Hook rate
                            <button type="button" className="tip-icon">i</button>
                            <span className="tip-box">% of viewers who kept watching past the first 3 seconds. <em>25%+ is strong.</em></span>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT */}
        <div className="tc-right">
          {!selected ? (
            <div className="tc-detail-empty">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                <rect x="3" y="19" width="7" height="10" rx="2.5" fill="#E8E8E8"/>
                <rect x="12.5" y="12" width="7" height="17" rx="2.5" fill="#D8D8D8"/>
                <rect x="22" y="5" width="7" height="24" rx="2.5" fill="#C8C8C8"/>
              </svg>
              <span>Tap a creative to see<br/>what's working</span>
            </div>
          ) : (
            <div className="tc-detail-body">
              <div className="tc-preview" style={{ background: thumbs[selected.creative?.id]?.thumbnail_url ? '#000' : thumbBgForIndex(0) }}>
                {thumbs[selected.creative?.id]?.thumbnail_url
                  ? <img src={thumbs[selected.creative.id].thumbnail_url} alt="" />
                  : <span>{emojiForName(selected.name)}</span>}
              </div>
              <div className="tc-preview-name">{selected.name}</div>
              <div className="tc-preview-stats">
                <span className={`tc-preview-stat${selected.status === 'winning' ? ' green' : ''}`}>
                  <strong>{selected.roas > 0 ? `${selected.roas.toFixed(1)}×` : '—'}</strong> ROAS
                </span>
                <span className="tc-preview-stat">
                  <strong>{selected.purchases.toLocaleString()}</strong> purchase{selected.purchases === 1 ? '' : 's'}
                </span>
                <span className="tc-preview-stat">
                  <strong>{selected.cpa > 0 ? `$${selected.cpa.toFixed(2)}` : '—'}</strong> / purchase
                </span>
              </div>

              <div className="tc-divider" />

              <div className="tc-why-label">
                {selected.status === 'winning' || selected.status === 'new' ? 'Why it works'
                  : selected.status === 'fading' ? "Why it's fading"
                  : selected.status === 'kill' ? 'Why this needs to stop'
                  : "What's working"}
              </div>
              <div>
                {buildBullets(selected).map((b, i) => (
                  <div className="tc-bullet" key={i} dangerouslySetInnerHTML={{ __html: b }} />
                ))}
              </div>

              <div className="tc-cta">
                <button type="button" className="clone-btn" onClick={() => navigate('/make-more')}>
                  Make a version like this →
                </button>
                {selected.status !== 'kill' && (
                  <button type="button" className="copy-brief-link" onClick={onCopyBrief}>
                    Copy the brief
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

/* ── helpers ────────────────────────────────────────────── */

function buildBullets(a: FlatAd): string[] {
  if (a.status === 'winning' || a.status === 'new') {
    const out: string[] = [];
    if (a.hookRate != null && a.hookRate > 20) out.push(`<strong>Strong hook (${Math.round(a.hookRate)}%).</strong> Viewers commit past 3 seconds — that's what stops the scroll.`);
    else out.push(`<strong>Opens on the problem.</strong> Viewers see themselves in the first 2 seconds — no logo, no intro.`);
    if (a.freq < 2) out.push(`<strong>Low frequency (${a.freq.toFixed(1)}).</strong> The audience is still fresh — room to scale.`);
    else out.push(`<strong>Looks real, not produced.</strong> Phone-shot, natural light. The feed treats it as organic content.`);
    out.push(`<strong>${a.roas.toFixed(1)}× ROAS at $${a.cpa > 0 ? a.cpa.toFixed(2) : '—'} per purchase.</strong> The math works — clone the structure.`);
    return out;
  }
  if (a.status === 'fading') {
    return [
      `<strong>Frequency is at ${a.freq.toFixed(1)}.</strong> The same audience has seen this ad too many times — CTR drops follow.`,
      `<strong>ROAS slipped to ${a.roas.toFixed(1)}×.</strong> The hook is no longer doing its job for fresh viewers.`,
      `<strong>Fix the open.</strong> Cut the first 2–3 seconds and start where the payoff is. Or clone with a new angle.`,
    ];
  }
  if (a.status === 'kill') {
    return [
      `<strong>You're losing money.</strong> $${a.cpa > 0 ? a.cpa.toFixed(2) : '—'} per purchase at ${a.roas.toFixed(1)}× ROAS is unprofitable.`,
      `<strong>Frequency is at ${a.freq.toFixed(1)}.</strong> Your audience has already seen this ad too many times.`,
      `<strong>Pause it now.</strong> Shifting this budget to your top creative is the highest-ROI move.`,
    ];
  }
  return [
    `<strong>Steady performer.</strong> ROAS at ${a.roas.toFixed(1)}× across ${a.purchases.toLocaleString()} purchases.`,
    `<strong>Watch the frequency.</strong> Currently ${a.freq.toFixed(1)} — refresh before it climbs past 3.`,
    `<strong>Good clone candidate.</strong> The pattern is proven; try a fresh angle.`,
  ];
}

function buildBrief(a: FlatAd): string {
  return `CREATIVE BRIEF — ${a.name}

Performance: ${a.roas.toFixed(1)}× ROAS · ${a.purchases.toLocaleString()} purchases · $${a.cpa > 0 ? a.cpa.toFixed(2) : '—'} per purchase

Replicate the structure: short-form, hook in first 3 seconds, native feel.
Use a different angle (problem, audience, or claim) while keeping the format.
End with one clear CTA only.`;
}

export default SimpleTopCreatives;
