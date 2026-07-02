import React, { useState, useEffect } from 'react';
import { CreativeData } from './CreativeCard';
import { apiService } from '../services/api';
import { showToast } from './Toast';
import { formatCurrency } from '../utils/currency';

interface CreativeAnalysisPanelProps {
  creative: CreativeData | null;
  isOpen: boolean;
  onClose: () => void;
  agentId?: string;
  campaignContext?: { objective?: string; totalSpend?: number; roas?: number; adCount?: number };
  /** Ad-account billing currency (ISO 4217). Falls back to USD if missing. */
  currency?: string | null;
}

/* ─── Fallbacks used when the Claude /creative-analysis call fails ──────── */

function generateAnalysis(c: CreativeData, currency?: string | null) {
  const hookText = c.hookRate && c.hookRate > 50
    ? 'Strong opening — captures attention within first 2 seconds with emotional or curiosity-driven hook.'
    : c.hookRate && c.hookRate > 30
    ? 'Moderate hook — gets some viewers to stay but could be strengthened with a more direct problem statement.'
    : c.hookRate !== null
    ? 'Weak hook — viewers are scrolling past. Consider leading with a bold claim or question.'
    : 'Not applicable for this format.';

  const visualText = c.format === 'Video'
    ? 'Video format performs well with authentic, handheld footage. Quick cuts and close-ups increase engagement.'
    : c.format === 'Carousel'
    ? 'Carousel format — lead card drives all engagement. First image must hook without text overlay.'
    : 'Static image — clean composition, product-first or face-first approach.';

  const emotionText = c.roas >= 3
    ? 'Strong emotional resonance — the creative connects with the audience\'s desires or pain points effectively.'
    : c.roas >= 2
    ? 'Decent emotional connection — could be strengthened with more relatable scenarios or social proof.'
    : 'Low emotional impact — consider shifting from rational (features/price) to emotional (transformation/story).';

  const ctaText = c.ctr >= 3
    ? 'CTA is working well — high click-through suggests clear and compelling call to action.'
    : c.ctr >= 1.5
    ? 'CTA could be stronger — try softer language like "grab the link" instead of "Shop Now".'
    : 'CTA needs work — low CTR suggests the ad isn\'t compelling enough action. Rethink placement and wording.';

  const hookLift = c.hookRate && c.hookRate < 50 ? '+8–15%' : c.hookRate ? '+3–5%' : 'N/A';
  const ctrLift = c.ctr < 2 ? '+0.5–0.8%' : c.ctr < 3 ? '+0.2–0.4%' : '+0.1–0.2%';
  const dailyAmount = c.status === 'kill' ? 0 : c.roas >= 3 ? 100 : 50;
  const budget = dailyAmount === 0 ? formatCurrency(0, currency, { fractionDigits: 0 }) : `${formatCurrency(dailyAmount, currency, { fractionDigits: 0 })}/day`;

  return { hook: hookText, visual: visualText, emotion: emotionText, cta: ctaText, hookLift, ctrLift, budget };
}

function generateBrief(c: CreativeData) {
  const isVideo = c.format === 'Video';
  const title = c.roas >= 3 ? 'Scale Variation' : c.status === 'kill' ? 'Complete Rethink' : 'Optimized Iteration';

  const concept = c.roas >= 3
    ? `Build on the winning formula. Keep the <b>core emotional hook</b> but test a new angle — social proof or third-party validation can add credibility layers.`
    : c.status === 'kill'
    ? `Replace the discount/promo approach with a <b>transformation story</b>. Lead with the result, not the price.`
    : `Iterate on the current concept. The foundation is there but the <b>hook needs work</b> — test a problem-first opener or a surprising claim.`;

  const visual = isVideo
    ? `Keep handheld, authentic feel. Add <b>close-up product shots at 6–8s</b>. End on results. Quick cuts (1.2s avg).`
    : `Lead image must be a <b>face or transformation</b>, not a product. Background should be lifestyle, not studio.`;

  const script = isVideo
    ? `<b>0–2s:</b> Hook (problem/question) · <b>2–8s:</b> Agitation · <b>8–14s:</b> Product reveal · <b>14–18s:</b> Result + CTA`
    : `<b>Headline:</b> Transformation statement · <b>Sub:</b> Social proof or specific result · <b>CTA:</b> Soft, curiosity-driven`;

  const format = isVideo
    ? `<b>15–20 seconds</b> · Vertical 9:16 for Reels · Square 1:1 for Feed`
    : c.format === 'Carousel'
    ? `<b>5 cards</b> · Square 1:1 · Each card must work standalone`
    : `<b>Static image</b> · Square 1:1 for Feed · No discount codes`;

  return { title, concept, visual, script, format };
}

function generateHooks(c: CreativeData): string[] {
  const base = [
    `"Everyone keeps asking what I changed. Here's what it was."`,
    `"I almost didn't buy this. Biggest mistake I nearly made."`,
    `"My friend stopped mid-conversation to ask about this."`,
    `"I've tried ${Math.floor(Math.random() * 10 + 5)} alternatives. This is the only one that worked."`,
  ];
  if (c.roas >= 3) {
    base.unshift(`"This ${c.format === 'Video' ? 'video' : 'ad'} has a ${c.roas.toFixed(1)}× return. Here's what makes it work."`);
  }
  if (c.status === 'kill') {
    return [
      `"Stop scrolling — this is the result after 14 days."`,
      `"I was skeptical. Then I saw the before and after."`,
      `"This changed everything for me. No exaggeration."`,
      `"POV: the moment it actually starts working."`,
    ];
  }
  return base;
}

/* ─── Component ──────────────────────────────────────────────────────────── */

const CreativeAnalysisPanel: React.FC<CreativeAnalysisPanelProps> = ({ creative, isOpen, onClose, agentId, campaignContext, currency }) => {
  const [activeTab, setActiveTab] = useState<'analysis' | 'brief' | 'hooks'>('analysis');
  const [loading, setLoading] = useState(true);
  const [analysis, setAnalysis] = useState<any>(null);
  const [brief, setBrief] = useState<any>(null);
  const [hooks, setHooks] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen || !creative) return;

    let cancelled = false;
    setLoading(true);
    setActiveTab('analysis');
    setAnalysis(null);
    setBrief(null);
    setHooks([]);

    const fetchAnalysis = async () => {
      try {
        // Lightweight path for EVERY creative — video or not. Calls the
        // Claude-backed /creative-analysis endpoint which returns per-ad
        // analysis/brief/hooks from performance metrics in a few seconds.
        // Deep video analysis + 5-concept generation lives behind the
        // separate Clone Winner button, so these two features don't overlap.
        if (agentId) {
          const res = await apiService.analyzeCreative(agentId, {
            name: creative.name,
            format: creative.format,
            status: creative.status,
            roas: creative.roas,
            hookRate: creative.hookRate,
            ctr: creative.ctr,
            spend: creative.spend,
            purchases: creative.purchases,
            frequency: creative.frequency,
            impressions: creative.impressions,
            createdTime: creative.createdTime,
            campaignName: creative.campaignName,
            adSetName: creative.adSetName,
          }, campaignContext, currency);

          if (!cancelled) {
            const data = res.data?.data || res.data;
            setAnalysis(data.analysis || generateAnalysis(creative, currency));
            setBrief(data.brief || generateBrief(creative));
            setHooks(data.hooks || generateHooks(creative));
          }
        } else {
          setAnalysis(generateAnalysis(creative, currency));
          setBrief(generateBrief(creative));
          setHooks(generateHooks(creative));
        }
      } catch (err) {
        console.error('Creative analysis failed:', err);
        if (!cancelled) {
          setAnalysis(generateAnalysis(creative, currency));
          setBrief(generateBrief(creative));
          setHooks(generateHooks(creative));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchAnalysis();
    return () => { cancelled = true; };
  }, [isOpen, creative?.id]);

  const copyHook = (hook: string) => {
    navigator.clipboard.writeText(hook.replace(/^"|"$/g, ''));
    showToast('Hook copied to clipboard', 'success');
  };

  const copyBrief = () => {
    if (!brief || !creative) return;
    const text = `Creative Brief: ${brief.title}\n\nConcept: ${brief.concept.replace(/<[^>]+>/g, '')}\nVisual: ${brief.visual.replace(/<[^>]+>/g, '')}\nScript: ${brief.script.replace(/<[^>]+>/g, '')}\nFormat: ${brief.format.replace(/<[^>]+>/g, '')}`;
    navigator.clipboard.writeText(text);
    showToast('Brief copied to clipboard', 'success');
  };

  if (!creative) return null;

  const c = creative;
  const hookDisplay = c.hookRate !== null ? `${c.hookRate.toFixed(0)}%` : '—';

  return (
    <>
      {/* Overlay */}
      {isOpen && <div className="fixed inset-0 bg-black/50 z-[299]" style={{ backdropFilter: 'blur(10px)' }} onClick={onClose} />}

      {/* Panel */}
      <div
        className={`fixed top-0 right-0 bottom-0 w-[560px] bg-white border-l border-[#E8E7E3] flex flex-col z-[300] transition-transform duration-300 ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
        style={{ boxShadow: isOpen ? '-20px 0 60px rgba(0,0,0,0.12)' : 'none' }}
      >
        {/* Header */}
        <div className="px-[26px] py-[22px] border-b border-[#E8E7E3] flex items-start justify-between shrink-0">
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#7C3AED] mb-[5px]">✦ AI Creative Intelligence</div>
            <div className="font-display text-[20px] font-extrabold tracking-[-0.02em]">{c.name}</div>
          </div>
          <button onClick={onClose} className="w-[30px] h-[30px] rounded-lg bg-[#F7F7F5] border border-[#E8E7E3] flex items-center justify-center text-[15px] text-[#6B6A66] cursor-pointer shrink-0">✕</button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#E8E7E3] px-[26px] shrink-0">
          {(['analysis', 'brief', 'hooks'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`py-3 px-4 text-[13.5px] font-medium cursor-pointer border-b-2 -mb-[1px] transition-all bg-transparent border-x-0 border-t-0 ${
                activeTab === tab ? 'text-[#111110] border-b-[#7C3AED] font-semibold' : 'text-[#AEADA8] border-b-transparent'
              }`}
            >
              {tab === 'analysis' ? 'Analysis' : tab === 'brief' ? 'New Brief' : 'Hook Variants'}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-[26px] py-[22px]">
          {/* Creative summary card */}
          <div className="bg-[#F7F7F5] border border-[#E8E7E3] rounded-xl p-[14px] mb-5 flex gap-[14px] items-center">
            <div className="w-[60px] h-[60px] rounded-[9px] overflow-hidden shrink-0 bg-[#E8E7E3]">
              {c.thumbnailUrl ? (
                <img src={c.thumbnailUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[24px] bg-[#1A1C2E]">
                  {c.format === 'Video' ? '🎥' : '🖼'}
                </div>
              )}
            </div>
            <div>
              <div className="text-[14px] font-bold mb-[6px]">{c.name}</div>
              <div className="flex gap-3 flex-wrap">
                <div className="text-[12px] text-[#6B6A66]">ROAS <b className="text-[#111110]">{c.roas > 0 ? `${c.roas.toFixed(1)}×` : '—'}</b></div>
                <div className="text-[12px] text-[#6B6A66]">Hook <b className="text-[#111110]">{hookDisplay}</b></div>
                <div className="text-[12px] text-[#6B6A66]">CTR <b className="text-[#111110]">{c.ctr > 0 ? `${c.ctr.toFixed(1)}%` : '—'}</b></div>
                <div className="text-[12px] text-[#6B6A66]">Spend <b className="text-[#111110]">{formatCurrency(c.spend, currency, { fractionDigits: 0 })}</b></div>
              </div>
            </div>
          </div>

          {/* Loading shimmer */}
          {loading && (
            <>
              <div className="p-4 bg-[#F7F7F5] rounded-xl mb-3">
                <div className="text-[12px] text-[#AEADA8] font-semibold mb-[10px] flex items-center gap-2">
                  <div className="w-3 h-3 border-2 border-[#E8E7E3] border-t-[#7C3AED] rounded-full animate-spin shrink-0" />
                  Reading visual patterns and script structure…
                </div>
                <div className="space-y-2">
                  <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] overflow-hidden relative w-[85%]"><div className="absolute inset-0 bg-gradient-to-r from-transparent via-[rgba(0,0,0,0.05)] to-transparent animate-pulse" /></div>
                  <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[65%]" />
                  <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[75%]" />
                </div>
              </div>
              <div className="p-4 bg-[#F7F7F5] rounded-xl">
                <div className="text-[12px] text-[#AEADA8] font-semibold mb-[10px] flex items-center gap-2">
                  <div className="w-3 h-3 border-2 border-[#E8E7E3] border-t-[#7C3AED] rounded-full animate-spin shrink-0" />
                  Identifying winning creative formula…
                </div>
                <div className="space-y-2">
                  <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[90%]" />
                  <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[55%]" />
                  <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[80%]" />
                </div>
              </div>
            </>
          )}

          {/* Results */}
          {!loading && analysis && (
            <>
              {/* Analysis tab */}
              {activeTab === 'analysis' && (
                <>
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#AEADA8] mb-[10px]">Why this creative {c.roas >= 2.5 ? 'wins' : 'underperforms'}</div>
                  <div className="grid grid-cols-2 gap-2 mb-[18px]">
                    {[
                      { label: 'Hook', value: analysis.hook, win: c.hookRate ? c.hookRate > 40 : false },
                      { label: 'Visuals', value: analysis.visual, win: false },
                      { label: 'Emotion', value: analysis.emotion, win: c.roas >= 2.5 },
                      { label: 'CTA', value: analysis.cta, win: c.ctr >= 2.5 },
                    ].map(tile => (
                      <div key={tile.label} className="bg-[#F7F7F5] border border-[#E8E7E3] rounded-[10px] p-[12px_14px]">
                        <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#AEADA8] mb-[5px]">{tile.label}</div>
                        <div className={`text-[13px] leading-[1.45] ${tile.win ? 'text-[#16A34A] font-medium' : ''}`}>{tile.value}</div>
                      </div>
                    ))}
                  </div>

                  <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#AEADA8] mb-[10px]">Predicted lift if replicated</div>
                  <div className="flex gap-2 mb-[18px]">
                    <div className="flex-1 bg-[#F7F7F5] border border-[#E8E7E3] rounded-[10px] p-[12px_14px] text-center">
                      <div className="font-display text-[20px] font-bold text-[#16A34A]">{analysis.hookLift}</div>
                      <div className="text-[10.5px] text-[#AEADA8] uppercase tracking-[0.07em] mt-[3px]">Hook rate lift</div>
                    </div>
                    <div className="flex-1 bg-[#F7F7F5] border border-[#E8E7E3] rounded-[10px] p-[12px_14px] text-center">
                      <div className="font-display text-[20px] font-bold text-[#16A34A]">{analysis.ctrLift}</div>
                      <div className="text-[10.5px] text-[#AEADA8] uppercase tracking-[0.07em] mt-[3px]">CTR improvement</div>
                    </div>
                    <div className="flex-1 bg-[#F7F7F5] border border-[#E8E7E3] rounded-[10px] p-[12px_14px] text-center">
                      <div className="font-display text-[20px] font-bold text-[#7C3AED]">{analysis.budget}</div>
                      <div className="text-[10.5px] text-[#AEADA8] uppercase tracking-[0.07em] mt-[3px]">Test budget</div>
                    </div>
                  </div>
                </>
              )}

              {/* Brief tab */}
              {activeTab === 'brief' && brief && (
                <div className="rounded-[14px] p-[20px_22px] mb-[18px] border border-[#DDD6FE]" style={{ background: 'linear-gradient(135deg, #F5F3FF, #EFF6FF)' }}>
                  <div className="font-display text-[16px] font-extrabold text-[#7C3AED] mb-4">✦ {brief.title}</div>
                  {[
                    { label: 'Concept', body: brief.concept },
                    { label: 'Visual direction', body: brief.visual },
                    { label: 'Script structure', body: brief.script },
                    { label: 'Format', body: brief.format },
                  ].map(block => (
                    <div key={block.label} className="mb-[14px] last:mb-0">
                      <div className="text-[10px] font-bold uppercase tracking-[0.09em] text-[#AEADA8] mb-[6px]">{block.label}</div>
                      <div className="text-[13.5px] text-[#6B6A66] leading-[1.65]" dangerouslySetInnerHTML={{ __html: block.body }} />
                    </div>
                  ))}
                </div>
              )}

              {/* Hooks tab */}
              {activeTab === 'hooks' && (
                <>
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#AEADA8] mb-[10px]">Hook variants to test — tap to copy</div>
                  <div className="flex flex-col gap-[6px]">
                    {hooks.map((hook, i) => (
                      <button
                        key={i}
                        onClick={() => copyHook(hook)}
                        className="p-[10px_13px] bg-white rounded-[9px] text-[13px] cursor-pointer text-left transition-colors hover:bg-[#F5F3FF] border-l-[3px] border-l-[#7C3AED] border-y border-y-transparent border-r border-r-transparent"
                      >
                        {hook}
                      </button>
                    ))}
                  </div>
                  <div className="mt-[14px] p-[13px_15px] bg-[#F7F7F5] border border-[#E8E7E3] rounded-[10px] text-[13px] text-[#6B6A66] leading-[1.6]">
                    <b className="text-[#111110]">How to test:</b> Run each hook at {formatCurrency(30, currency, { fractionDigits: 0 })}–{formatCurrency(50, currency, { fractionDigits: 0 })}/day for 3 days with identical visuals. The highest hook rate wins — scale that one.
                  </div>
                </>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-[26px] py-4 border-t border-[#E8E7E3] flex gap-[10px] shrink-0">
          <button onClick={copyBrief} className="py-[10px] px-5 rounded-[10px] text-[13.5px] font-semibold cursor-pointer bg-[#F7F7F5] border border-[#E8E7E3] text-[#111110] transition-colors hover:bg-[#EFEEEB]">
            📋 Copy brief
          </button>
          {!loading && (
            <button className="py-[10px] px-5 rounded-[10px] text-[13.5px] font-semibold cursor-pointer bg-[#7C3AED] border-none text-white flex-1 transition-colors hover:bg-[#6D28D9]">
              Send to Creative Studio →
            </button>
          )}
          <button onClick={onClose} className="py-[10px] px-5 rounded-[10px] text-[13.5px] font-semibold cursor-pointer bg-[#F7F7F5] border border-[#E8E7E3] text-[#111110] transition-colors hover:bg-[#EFEEEB]">
            Close
          </button>
        </div>
      </div>
    </>
  );
};

export default CreativeAnalysisPanel;
