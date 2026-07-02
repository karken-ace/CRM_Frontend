import React, { useEffect, useMemo, useState } from 'react';
import { useAgent } from '../../contexts/AgentContext';
import { useDateRange } from '../../contexts/DateRangeContext';
import { useCampaigns } from '../../hooks/queries';
import { useCreativeThumbnails } from '../../hooks/useCreativeThumbnails';
import { apiService } from '../../services/api';
import { flattenAds, FlatAd, emojiForName } from './helpers';
import { showToast } from '../../components/Toast';

type Tab = 'foryou' | 'foreditor';

const SimpleMakeMore: React.FC = () => {
  const { selectedAgent } = useAgent();
  const { datePreset } = useDateRange();
  // Clone Winner is about finding *historical* winners to replicate, so we
  // pull a 30-day window here regardless of the dashboard's date pill. On
  // shorter windows (today/yesterday) most ads don't yet have measurable
  // ROAS or impressions — the picker would be empty even though the
  // account has plenty of winning history. The original `datePreset` is
  // still passed to cloneWinner() so the AI receives the user's chosen
  // performance context.
  const campaignsQuery = useCampaigns(selectedAgent?.id, 'last_30d');
  const campaigns = (campaignsQuery.data || []) as any[];
  const thumbs = useCreativeThumbnails(selectedAgent?.id, campaigns);

  const topAds = useMemo(() => {
    const all = flattenAds(campaigns);
    // Two-tier filter: prefer ads with measurable ROAS or solid impressions,
    // but fall back to any ad with *some* data so a newly-synced account
    // doesn't see an empty picker.
    const strong = all.filter(a => a.roas > 0 || a.impressions > 1000);
    if (strong.length > 0) {
      return strong.sort((a, b) => b.creativeScore - a.creativeScore).slice(0, 8);
    }
    return all
      .filter(a => a.spend > 0 || a.impressions > 0)
      .sort((a, b) => b.creativeScore - a.creativeScore)
      .slice(0, 8);
  }, [campaigns]);

  const [selectedAdId, setSelectedAdId] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedAdId && topAds.length > 0) setSelectedAdId(topAds[0].id);
  }, [topAds, selectedAdId]);
  const selected: FlatAd | undefined = topAds.find(a => a.id === selectedAdId);

  const [tab, setTab] = useState<Tab>('foryou');
  const [cloneByAdId, setCloneByAdId] = useState<Record<string, { loading: boolean; data?: any; error?: string }>>({});
  const [copyState, setCopyState] = useState<'idle' | 'copied'>('idle');

  // Fetch clone-winner result for the selected ad
  useEffect(() => {
    if (!selected || !selectedAgent) return;
    if (cloneByAdId[selected.id]?.data || cloneByAdId[selected.id]?.loading) return;
    setCloneByAdId(prev => ({ ...prev, [selected.id]: { loading: true } }));
    let cancelled = false;
    apiService.cloneWinner(
      selectedAgent.id,
      selected.id,
      selected.creative?.id || selected.id,
      { roas: selected.roas, hook_rate: selected.hookRate || 0, hold_rate: selected.holdRate || 0 },
      datePreset,
      selected.name,
    ).then(res => {
      if (cancelled) return;
      const data = res.data?.data || res.data;
      setCloneByAdId(prev => ({ ...prev, [selected.id]: { loading: false, data } }));
    }).catch(err => {
      if (cancelled) return;
      const msg = err?.response?.data?.detail || err?.message || 'Clone Winner failed';
      setCloneByAdId(prev => ({ ...prev, [selected.id]: { loading: false, error: msg } }));
    });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, selectedAgent?.id]);

  const cloneState = selected ? cloneByAdId[selected.id] : undefined;
  const analysis = cloneState?.data?.gemini_analysis;
  const concepts = cloneState?.data?.concepts?.concepts || [];
  const winningDna = cloneState?.data?.winning_dna || cloneState?.data?.concepts?.winning_dna || '';
  const primaryConcept = concepts[0];

  const onCopyBrief = async () => {
    if (!selected || !primaryConcept) return;
    const text = buildBriefText(selected, analysis, primaryConcept, winningDna);
    try {
      await navigator.clipboard.writeText(text);
      setCopyState('copied');
      showToast('Brief copied to clipboard', 'success');
      setTimeout(() => setCopyState('idle'), 2500);
    } catch {
      showToast('Brief ready', 'info');
    }
  };

  return (
    <section className="screen active" id="screen-makemore">
      <div className="mm-wrap">
        {/* LEFT — picker */}
        <div className="mm-picker">
          <div className="mm-picker-hd">
            <div className="mm-picker-eyebrow">Clone a winner</div>
            <div className="mm-picker-title">Your top ads</div>
            <div className="mm-picker-sub">Sorted by creative score</div>
          </div>
          <div className="mm-picker-list">
            {campaignsQuery.isLoading && topAds.length === 0 && (
              <>
                {[0, 1, 2, 3].map(i => (
                  <div key={`sk-${i}`} className="mm-ad-card">
                    <div className="mm-ad-top">
                      <div className="sk" style={{ width: 36, height: 56, borderRadius: 6 }} />
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div className="sk sk-line-l" style={{ width: '90%' }} />
                        <div className="sk sk-line" style={{ width: '40%' }} />
                      </div>
                      <div className="sk" style={{ width: 24, height: 14, borderRadius: 5 }} />
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 10, borderTop: '1px solid #F0F0EE', paddingTop: 8 }}>
                      <div className="sk sk-line-l" style={{ flex: 1 }} />
                      <div className="sk sk-line-l" style={{ flex: 1 }} />
                      <div className="sk sk-line-l" style={{ flex: 1 }} />
                    </div>
                  </div>
                ))}
              </>
            )}
            {!campaignsQuery.isLoading && topAds.length === 0 && (
              <div style={{ padding: 20, fontSize: 12, color: '#999', textAlign: 'center' }}>
                No top ads yet. Run some ads first.
              </div>
            )}
            {topAds.map(ad => {
              const thumbUrl = thumbs[ad.creative?.id]?.thumbnail_url;
              const isActive = ad.id === selectedAdId;
              return (
                <div
                  key={ad.id}
                  className={`mm-ad-card${isActive ? ' active' : ''}`}
                  onClick={() => setSelectedAdId(ad.id)}
                >
                  <div className="mm-ad-top">
                    <div className="mm-ad-thumb">
                      {thumbUrl
                        ? <img src={thumbUrl} alt="" />
                        : <div className="mm-ad-thumb-icon">{emojiForName(ad.name)}</div>}
                      {isActive && <div className="mm-ad-thumb-bar" />}
                    </div>
                    <div className="mm-ad-meta">
                      <div className="mm-ad-name">{ad.name}</div>
                      <div className="mm-ad-tags">
                        <span className="mm-ad-format">{guessFormat(ad)}</span>
                      </div>
                    </div>
                    <div className="mm-score-badge">{ad.creativeScore}</div>
                  </div>
                  <div className="mm-ad-stats">
                    <div className="mm-ad-stat">
                      <div className="mm-ad-stat-val">{ad.roas > 0 ? `${ad.roas.toFixed(1)}×` : '—'}</div>
                      <div className="mm-ad-stat-lbl">ROAS</div>
                    </div>
                    <div className="mm-ad-stat">
                      <div className="mm-ad-stat-val">{fmtNum(ad.impressions)}</div>
                      <div className="mm-ad-stat-lbl">Impressions</div>
                    </div>
                    <div className="mm-ad-stat">
                      <div className="mm-ad-stat-val">{ad.freq > 0 ? ad.freq.toFixed(1) : '—'}</div>
                      <div className="mm-ad-stat-lbl">Freq.</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT — brief area */}
        <div className="mm-brief-area">
          {selected ? (
            <>
              <div className="mm-source-hero">
                <div className="mm-source-eyebrow">Cloning from</div>
                <div className="mm-source-row">
                  <div className="mm-source-thumb">
                    {thumbs[selected.creative?.id]?.thumbnail_url
                      ? <img src={thumbs[selected.creative.id].thumbnail_url} alt="" />
                      : emojiForName(selected.name)}
                  </div>
                  <div className="mm-source-info">
                    <div className="mm-source-name">{selected.name}</div>
                    <div className="mm-source-badges">
                      <span className="mm-source-badge">{guessFormat(selected)}</span>
                      <span className="mm-source-badge score">Score {selected.creativeScore}</span>
                    </div>
                  </div>
                  <div className="mm-source-kpis">
                    <div className="mm-kpi">
                      <div className="mm-kpi-val green">{selected.roas > 0 ? `${selected.roas.toFixed(1)}×` : '—'}</div>
                      <div className="mm-kpi-lbl">ROAS</div>
                    </div>
                    <div className="mm-kpi">
                      <div className="mm-kpi-val">{selected.cpa > 0 ? `$${selected.cpa.toFixed(2)}` : '—'}</div>
                      <div className="mm-kpi-lbl">Cost/purchase</div>
                    </div>
                    <div className="mm-kpi">
                      <div className="mm-kpi-val">{selected.freq > 0 ? selected.freq.toFixed(1) : '—'}</div>
                      <div className="mm-kpi-lbl">Frequency</div>
                    </div>
                    <div className="mm-kpi">
                      <div className="mm-kpi-val">{fmtMoney(selected.spend)}</div>
                      <div className="mm-kpi-lbl">Spend</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mm-tabs">
                <button
                  type="button"
                  className={`mm-tab-btn${tab === 'foryou' ? ' active' : ''}`}
                  onClick={() => setTab('foryou')}
                >
                  <div className="mm-tab-icon">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <circle cx="5.5" cy="3.5" r="2" stroke={tab === 'foryou' ? 'white' : '#AAA'} strokeWidth="1.2"/>
                      <path d="M1.5 9.5c0-2 1.8-3 4-3s4 1 4 3" stroke={tab === 'foryou' ? 'white' : '#AAA'} strokeWidth="1.2" strokeLinecap="round"/>
                    </svg>
                  </div>
                  For you
                </button>
                <button
                  type="button"
                  className={`mm-tab-btn${tab === 'foreditor' ? ' active' : ''}`}
                  onClick={() => setTab('foreditor')}
                >
                  <div className="mm-tab-icon">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <rect x="1.5" y="2" width="8" height="7" rx="1.5" stroke={tab === 'foreditor' ? 'white' : '#AAA'} strokeWidth="1.2"/>
                      <path d="M4 5.5l2 1.2L4 8V5.5z" fill={tab === 'foreditor' ? 'white' : '#AAA'}/>
                    </svg>
                  </div>
                  Editor brief
                </button>
              </div>

              <div className="mm-content">
                {cloneState?.loading && (
                  <div>
                    <div style={{ marginBottom: 18, padding: '14px 16px', background: '#FAFAF8', border: '1px solid #EBEBEB', borderRadius: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                        <div className="sk sk-circle" style={{ width: 16, height: 16 }} />
                        <div style={{ fontSize: 13, fontWeight: 600, color: '#333' }}>Analyzing the winning video…</div>
                      </div>
                      <div style={{ fontSize: 12, color: '#888', paddingLeft: 26 }}>Step 1: Gemini watches the ad → Step 2: Claude generates 5 new concepts. Typically 15–30 seconds.</div>
                    </div>
                    <div style={{ marginBottom: 16 }}>
                      <div className="sk sk-line" style={{ width: 80, marginBottom: 12 }} />
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        {[0, 1, 2, 3].map(i => (
                          <div key={i} style={{ background: '#fff', border: '1px solid #EBEBEB', borderRadius: 12, padding: '14px 15px' }}>
                            <div className="sk" style={{ width: 32, height: 32, borderRadius: 8, marginBottom: 10 }} />
                            <div className="sk sk-line-l" style={{ width: '70%', marginBottom: 6 }} />
                            <div className="sk sk-line" style={{ width: '90%', marginBottom: 4 }} />
                            <div className="sk sk-line" style={{ width: '60%' }} />
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="sk sk-line-xl" style={{ width: '100%', height: 46, borderRadius: 11 }} />
                  </div>
                )}

                {cloneState?.error && (
                  <div style={{ padding: 16, background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 12, color: '#DC2626', fontSize: 13 }}>
                    {cloneState.error}
                  </div>
                )}

                {!cloneState?.loading && !cloneState?.error && cloneState?.data && (
                  tab === 'foryou' ? (
                    <ForYouPanel
                      analysis={analysis}
                      winningDna={winningDna}
                      selected={selected}
                      onViewBrief={() => setTab('foreditor')}
                    />
                  ) : (
                    <EditorBriefPanel
                      analysis={analysis}
                      concept={primaryConcept}
                      onCopy={onCopyBrief}
                      copied={copyState === 'copied'}
                    />
                  )
                )}
              </div>
            </>
          ) : (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999', fontSize: 13 }}>
              Pick an ad on the left to start.
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

/* ── For You panel ──────────────────────────────────────── */

const ForYouPanel: React.FC<{ analysis: any; winningDna: string; selected: FlatAd; onViewBrief: () => void }> = ({ analysis, winningDna, selected, onViewBrief }) => {
  const insights = deriveInsights(analysis);
  const formula = winningDna || analysis?.marketing_psychology?.winning_formula || 'A short-form video that opens on a recognizable problem, shows a real person using the product, and ends with one clear CTA.';

  return (
    <div className="mm-panel active">
      <div className="fy-section-label">Why this ad converts</div>
      <div className="fy-insights-grid">
        {insights.map((ins, i) => (
          <div className="fy-insight-card" key={i}>
            <div className="fy-insight-icon">{ins.icon}</div>
            <div className="fy-insight-title">{ins.title}</div>
            <div className="fy-insight-desc">{ins.desc}</div>
          </div>
        ))}
      </div>

      <div className="fy-formula-card">
        <div className="fy-formula-label">The formula you're cloning</div>
        <div className="fy-formula-text">{formula}</div>
      </div>

      <div className="fy-urgency">
        <div className="fy-urgency-label">Clone window</div>
        <div className="fy-urgency-stats">
          <div className="fy-urgency-stat">
            <div className="fy-urgency-stat-val">{selected.freq > 0 ? selected.freq.toFixed(1) : '—'}</div>
            <div className="fy-urgency-stat-lbl">Frequency — {selected.freq < 2 ? 'audience barely seen it' : selected.freq < 3 ? 'still room to grow' : 'fatigue rising'}</div>
          </div>
          <div className="fy-urgency-stat">
            <div className="fy-urgency-stat-val">{selected.roas > 0 ? `${selected.roas.toFixed(1)}×` : '—'}</div>
            <div className="fy-urgency-stat-lbl">ROAS — proven, not guessing</div>
          </div>
        </div>
        <div className="fy-urgency-text">
          {selected.freq < 2
            ? 'Low frequency means your audience hasn\'t fatigued on this format yet. Clone while the blueprint is proven and the window is open.'
            : 'Clone now to extend the working pattern before the original peaks.'}
        </div>
      </div>

      <button type="button" className="fy-cta-btn" onClick={onViewBrief}>
        View editor brief
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
    </div>
  );
};

/* ── Editor brief panel ─────────────────────────────────── */

const EditorBriefPanel: React.FC<{ analysis: any; concept: any; onCopy: () => void; copied: boolean }> = ({ analysis, concept, onCopy, copied }) => {
  const scenes = useMemo(() => buildScenes(analysis, concept), [analysis, concept]);
  const overlays = (concept?.text_overlays || []) as any[];
  const dos = deriveRules(analysis, 'do');
  const donts = deriveRules(analysis, 'dont');
  const directionChips = deriveDirection(analysis);
  const format = analysis?.format || {};
  const duration = format.duration_seconds || analysis?.duration_seconds || 28;

  return (
    <div className="mm-panel active">
      {/* Format */}
      <div className="fe-section-hd">
        <div className="fe-section-title">Format specs</div>
        <div className="fe-section-line" />
      </div>
      <div className="fe-format-strip">
        <span className="fe-format-chip primary">{format.platform || 'Meta Reels'}</span>
        <span className="fe-format-chip">{format.aspect_ratio || '9:16 vertical'}</span>
        <span className="fe-format-chip">{Math.max(20, Math.round(duration) - 5)}–{Math.round(duration) + 5} seconds</span>
        <span className="fe-format-chip">{format.resolution || '1080 × 1920 px'}</span>
        <span className="fe-format-chip">{format.codec || 'MP4 · H.264'}</span>
      </div>

      {/* Timeline */}
      <div className="fe-section-hd">
        <div className="fe-section-title">Shot by shot</div>
        <div className="fe-section-line" />
      </div>
      <div className="fe-timeline">
        {scenes.map((s, i) => (
          <React.Fragment key={i}>
            {i > 0 && <div className="fe-tl-connector" />}
            <div className="fe-tl-node">
              <div className={`fe-tl-dot${i === 0 ? ' active' : ''}`}>{String(i + 1).padStart(2, '0')}</div>
              <div className="fe-tl-label">{s.name}<br/>{s.timing}</div>
            </div>
          </React.Fragment>
        ))}
      </div>

      {/* Scene cards */}
      <div className="fe-scene-list">
        {scenes.map((s, i) => (
          <div className="fe-scene-card" key={i}>
            <div className="fe-scene-header">
              <span className="fe-scene-num">{String(i + 1).padStart(2, '0')}</span>
              <span className="fe-scene-timing">{s.timing}</span>
              <span className="fe-scene-name">{s.name}</span>
            </div>
            <div className="fe-scene-body">
              <div className="fe-scene-script">
                <div className="fe-col-label script">
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><circle cx="5" cy="5" r="4" stroke="#6C8EBF" strokeWidth="1.2"/><path d="M3.5 5h3M5 3.5v3" stroke="#6C8EBF" strokeWidth="1.2" strokeLinecap="round"/></svg>
                  Suggested script
                </div>
                <div className="fe-script-text">{s.script}</div>
                {s.scriptNote && <div className="fe-script-note">{s.scriptNote}</div>}
              </div>
              <div className="fe-scene-visual">
                <div className="fe-col-label visual">
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M1 5s1.5-3 4-3 4 3 4 3-1.5 3-4 3-4-3-4-3z" stroke="#4A9E7A" strokeWidth="1.2"/><circle cx="5" cy="5" r="1.2" fill="#4A9E7A"/></svg>
                  Suggested visual
                </div>
                <div className="fe-visual-text">{s.visual}</div>
                {s.chips.length > 0 && (
                  <div className="fe-chips">
                    {s.chips.map((c, j) => <span className="fe-chip" key={j}>{c}</span>)}
                  </div>
                )}
              </div>
            </div>
            <div className="fe-scene-overlay">
              <span className="fe-overlay-lbl">Overlay</span>
              {s.overlay ? <div className="fe-overlay-val">{s.overlay}</div> : <span className="fe-overlay-none">None</span>}
            </div>
          </div>
        ))}
      </div>

      {/* Visual direction */}
      <div className="fe-section-hd">
        <div className="fe-section-title">Visual direction</div>
        <div className="fe-section-line" />
      </div>
      <div className="fe-direction-grid">
        {directionChips.map((c, i) => <span className="fe-direction-chip" key={i}>{c}</span>)}
      </div>

      {/* Rules */}
      <div className="fe-section-hd">
        <div className="fe-section-title">Rules</div>
        <div className="fe-section-line" />
      </div>
      <div className="fe-rules-grid">
        <div className="fe-rules-col dos">
          <div className="fe-rules-hd">Do</div>
          {dos.map((d, i) => (
            <div className="fe-rule-item" key={i}><div className="fe-rule-dot" />{d}</div>
          ))}
        </div>
        <div className="fe-rules-col donts">
          <div className="fe-rules-hd">Don't</div>
          {donts.map((d, i) => (
            <div className="fe-rule-item" key={i}><div className="fe-rule-dot" />{d}</div>
          ))}
        </div>
      </div>

      {/* Overlays */}
      {overlays.length > 0 && (
        <>
          <div className="fe-section-hd">
            <div className="fe-section-title">Text overlays</div>
            <div className="fe-section-line" />
          </div>
          <div className="fe-overlays-list">
            {overlays.map((o, i) => (
              <div className="fe-overlay-row" key={i}>
                <span className="fe-overlay-time">{o.timing || '—'}</span>
                <span className="fe-overlay-text">{o.text || o.copy || JSON.stringify(o)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Delivery */}
      <div className="fe-section-hd">
        <div className="fe-section-title">Audio + delivery</div>
        <div className="fe-section-line" />
      </div>
      <div className="fe-delivery-table">
        <div className="fe-delivery-row">
          <span className="fe-delivery-key">Music</span>
          <span className="fe-delivery-val">{analysis?.audio?.music_description || 'Subtle background (optional) — no lyrics'}</span>
        </div>
        <div className="fe-delivery-row">
          <span className="fe-delivery-key">Voice</span>
          <span className="fe-delivery-val">{analysis?.audio?.voice_style || 'First-person, conversational, unscripted feel'}</span>
        </div>
        <div className="fe-delivery-row">
          <span className="fe-delivery-key">Format</span>
          <span className="fe-delivery-val">MP4 · H.264 · max 100 MB</span>
        </div>
        <div className="fe-delivery-row">
          <span className="fe-delivery-key">CTA</span>
          <span className="fe-delivery-val">{concept?.cta || 'Single clear ask, end of video only'}</span>
        </div>
      </div>

      <button type="button" className={`fe-copy-btn${copied ? ' copied' : ''}`} onClick={onCopy}>
        {copied
          ? <>
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M3 8l4 4 6-7" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
              Copied!
            </>
          : <>
              <svg width="15" height="15" viewBox="0 0 13 13" fill="none"><rect x="3" y="3" width="7.5" height="8.5" rx="1.5" stroke="white" strokeWidth="1.2"/><rect x="1" y="1" width="7.5" height="8.5" rx="1.5" fill="#111" stroke="white" strokeWidth="1.2"/></svg>
              Copy full brief
            </>}
      </button>
    </div>
  );
};

/* ── helpers ─────────────────────────────────────────────── */

function fmtMoney(n: number): string {
  if (n >= 1000) return `$${Math.round(n).toLocaleString()}`;
  return `$${n.toFixed(0)}`;
}
function fmtNum(n: number): string {
  if (n >= 10_000) return `${(n / 1000).toFixed(0)}K`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}K`;
  return n.toLocaleString();
}

function guessFormat(ad: FlatAd): string {
  const name = ad.name.toLowerCase();
  if (name.includes('reel')) return 'Reel · short';
  if (name.includes('story')) return 'Story · short';
  if (name.includes('carousel')) return 'Carousel';
  if (name.includes('ugc')) return 'UGC video';
  return 'Video';
}

function deriveInsights(analysis: any): Array<{ icon: React.ReactNode; title: string; desc: string }> {
  const reasons: Array<{ title: string; desc: string }> = [];
  const wins = analysis?.marketing_psychology?.why_it_wins || analysis?.marketing_psychology?.psychological_levers || [];
  if (Array.isArray(wins) && wins.length > 0) {
    for (const w of wins.slice(0, 4)) {
      if (typeof w === 'string') reasons.push({ title: shortTitle(w), desc: w });
      else if (w && typeof w === 'object') reasons.push({ title: w.title || w.name || 'Why it works', desc: w.description || w.detail || JSON.stringify(w) });
    }
  }
  if (reasons.length === 0 && analysis?.hook?.description) {
    reasons.push({ title: 'Opens on the problem', desc: analysis.hook.description });
  }
  // Fill with sensible defaults so the grid always shows 4
  const defaults = [
    { title: 'Opens on the problem', desc: 'Viewers see themselves in frame within seconds — before they know it\'s an ad.' },
    { title: 'Looks native, not produced', desc: 'Phone-shot, natural light. When it blends with organic content, watch time stays up.' },
    { title: 'Specific timeframe', desc: 'Concrete claims convert. Numbers feel believable; vague language doesn\'t.' },
    { title: 'One CTA at the end', desc: 'A single clear ask in the final frame. Multi-CTA ads average 40% lower CVR.' },
  ];
  while (reasons.length < 4) reasons.push(defaults[reasons.length]);

  // Map to icons
  return reasons.slice(0, 4).map((r, i) => ({
    icon: ICONS[i % ICONS.length],
    title: r.title,
    desc: r.desc,
  }));
}

const ICONS: React.ReactNode[] = [
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 2C8 2 3 5 3 9a5 5 0 0010 0c0-4-5-7-5-7z" stroke="#111" strokeWidth="1.3" strokeLinejoin="round"/><circle cx="8" cy="9" r="1.5" fill="#111"/></svg>,
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2" y="3" width="12" height="10" rx="2" stroke="#111" strokeWidth="1.3"/><path d="M5 7h6M5 10h4" stroke="#111" strokeWidth="1.3" strokeLinecap="round"/></svg>,
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="5.5" stroke="#111" strokeWidth="1.3"/><path d="M8 5.5v3l2 1.5" stroke="#111" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8h7M8 5l3 3-3 3" stroke="#111" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>,
];

function shortTitle(s: string): string {
  return s.split(/[.!?]/)[0].split(' ').slice(0, 4).join(' ');
}

interface SceneRow {
  name: string;
  timing: string;
  script: string;
  scriptNote?: string;
  visual: string;
  chips: string[];
  overlay?: string;
}

function buildScenes(analysis: any, concept: any): SceneRow[] {
  // Prefer the generated concept's visual_script which has time + scene fields.
  const conceptScript = (concept?.visual_script || []) as any[];
  if (conceptScript.length > 0) {
    return conceptScript.map((s, i) => ({
      name: s.name || sceneNameFor(i, conceptScript.length),
      timing: s.time || sceneTimingFor(i, conceptScript.length, analysis?.duration_seconds || 28),
      script: s.script || s.voiceover || (i === 0 ? 'No dialogue. Silence carries the moment.' : 'Optional VO — let visuals speak.'),
      scriptNote: s.script_note || undefined,
      visual: s.scene || s.visual || 'Extreme close-up, natural light, no branding.',
      chips: s.chips || s.tags || defaultChipsFor(i),
      overlay: (concept?.text_overlays || []).find((o: any) => approxMatches(o.timing, s.time))?.text,
    }));
  }
  // Fall back to gemini storyboard
  const storyboard = (analysis?.storyboard || analysis?.scenes || []) as any[];
  if (storyboard.length > 0) {
    return storyboard.slice(0, 5).map((s, i) => ({
      name: s.name || s.title || sceneNameFor(i, storyboard.length),
      timing: s.timing || s.time_range || s.time || sceneTimingFor(i, storyboard.length, analysis?.duration_seconds || 28),
      script: s.voiceover || s.dialogue || s.script || 'No dialogue. Visual carries it.',
      scriptNote: s.note,
      visual: s.visual_description || s.description || 'Match the original framing and lighting.',
      chips: s.chips || s.tags || defaultChipsFor(i),
      overlay: s.overlay || s.text_overlay,
    }));
  }
  // Last resort — default 5-scene template
  return [
    { name: 'The Hook', timing: '0–3s', script: 'No dialogue. Silence carries this moment.', visual: 'Extreme close-up on the recognizable problem.', chips: ['ECU', 'Natural light', 'No logo', 'No music'], overlay: undefined, scriptNote: 'Opens cold. Silence in the first 3 seconds is what stops the scroll.' },
    { name: 'First Person', timing: '3–10s', script: '"I\'ve been using this every morning for 3 weeks…"', visual: 'Creator in frame, chest up, real home setting.', chips: ['Medium shot', 'Handheld OK', 'Natural light'], overlay: undefined, scriptNote: 'Should sound like a voice note to a friend, not a voiceover.' },
    { name: 'The Routine', timing: '10–20s', script: 'Optional VO: "Here\'s what I do every morning."', visual: 'Close-up of product in use, 2–3 quick steps.', chips: ['CU', 'Label visible', 'Pace like a real routine'], overlay: '"3 weeks" white bold, ~15s' },
    { name: 'The Result', timing: '20–28s', script: 'Optional: "Here\'s what it looks like now."', visual: 'Match Scene 01 exactly — same angle, same light.', chips: ['Mirrors Scene 01', 'No filters'], overlay: '"Real customers" white bold, ~20s' },
    { name: 'Product + CTA', timing: '28–35s', script: '"Try it — link in bio."', visual: 'Product on surface, label forward, 3–4s hold.', chips: ['Natural light', 'No white bg'], overlay: '"Try it — link in bio" lower third' },
  ];
}

function sceneNameFor(i: number, total: number): string {
  const names = ['The Hook', 'First Person', 'The Routine', 'The Result', 'Product + CTA'];
  return names[i] || `Scene ${i + 1}`;
}
function sceneTimingFor(i: number, total: number, duration: number): string {
  // Distribute the duration roughly
  const slots = total === 5 ? [3, 7, 10, 8, 7] : Array(total).fill(Math.ceil(duration / total));
  let from = 0;
  for (let j = 0; j < i; j++) from += slots[j];
  const to = from + slots[i];
  return `${from}–${to}s`;
}
function defaultChipsFor(i: number): string[] {
  return [['ECU', 'Natural light', 'Steady hold'], ['Medium shot', 'Natural light', 'Real home'], ['CU', 'Label visible', '2–3s cuts'], ['Mirrors open', 'No filters'], ['Product on surface', 'Natural light']][i] || ['Natural light'];
}
function approxMatches(a: any, b: any): boolean {
  if (!a || !b) return false;
  return String(a).replace(/\s/g, '') === String(b).replace(/\s/g, '');
}

function deriveRules(analysis: any, kind: 'do' | 'dont'): string[] {
  const dos = analysis?.rules?.dos || analysis?.do || analysis?.recommendations || [];
  const donts = analysis?.rules?.donts || analysis?.dont || analysis?.warnings || [];
  const src = kind === 'do' ? dos : donts;
  const list = (Array.isArray(src) ? src : []).filter((x: any) => typeof x === 'string' && x.length > 0);
  if (list.length > 0) return list.slice(0, 4);
  return kind === 'do'
    ? [
        'Start with the problem — close-up, no intro',
        'Speak first-person, casual and unscripted',
        'Include a specific timeframe — "3 weeks"',
        'Show the product in use, mid-video',
      ]
    : [
        'No brand logo in first 5 seconds',
        'No ring light, softbox or studio setup',
        'No vague claims — always be specific',
        'Only one CTA, at the very end',
      ];
}

function deriveDirection(analysis: any): string[] {
  const chips = analysis?.visual_direction || analysis?.direction || [];
  if (Array.isArray(chips) && chips.length > 0) return chips.slice(0, 6);
  return ['Film on iPhone', 'Natural window light', 'Real home setting', 'Casual clothing', 'No colour grade', 'Handheld movement OK'];
}

function buildBriefText(selected: FlatAd, analysis: any, concept: any, dna: string): string {
  const scenes = buildScenes(analysis, concept);
  return `PRODUCTION BRIEF — Clone Winner
Source: ${selected.name}
Winning DNA: ${dna || 'Short-form video; opens on problem; native feel; specific timeframe; single CTA.'}

CONCEPT: ${concept?.angle || 'Variation of the winning structure'}
${concept?.angle_rationale || ''}

SHOT BY SHOT
${scenes.map((s, i) => `${String(i + 1).padStart(2, '0')}  ${s.name.toUpperCase()}  (${s.timing})
Script: ${s.script}
Visual: ${s.visual}
Overlay: ${s.overlay || 'None'}`).join('\n\n')}

CTA: ${concept?.cta || 'Single ask at end'}`;
}

export default SimpleMakeMore;
