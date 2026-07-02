import React, { useState, useEffect } from 'react';
import { apiService } from '../services/api';
import { showToast } from './Toast';

interface CloneWinnerPanelProps {
  isOpen: boolean;
  onClose: () => void;
  agentId?: string;
  adId?: string;
  creativeId?: string;
  adName?: string;
  thumbnailUrl?: string;
  demoVideoPath?: string;
  performance?: {
    roas: number;
    hook_rate: number;
    hold_rate: number;
    top_audience?: string;
  };
}

const CloneWinnerPanel: React.FC<CloneWinnerPanelProps> = ({
  isOpen, onClose, agentId, adId, creativeId, adName, thumbnailUrl, demoVideoPath, performance,
}) => {
  const [loading, setLoading] = useState(true);
  const [loadingStep, setLoadingStep] = useState<'video' | 'concepts'>('video');
  const [geminiAnalysis, setGeminiAnalysis] = useState<any>(null);
  const [concepts, setConcepts] = useState<any>(null);
  const [winningDna, setWinningDna] = useState('');
  const [expandedConcept, setExpandedConcept] = useState<number | null>(0);
  const [selectedHook, setSelectedHook] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [fromCache, setFromCache] = useState(false);
  const [fromDemo, setFromDemo] = useState(false);
  const [demoReason, setDemoReason] = useState<string | null>(null);
  const [geminiFromDemo, setGeminiFromDemo] = useState(false);
  const [conceptsFromDemo, setConceptsFromDemo] = useState(false);
  const [sentBrief, setSentBrief] = useState<{ conceptIdx: number; text: string; copied: boolean } | null>(null);

  useEffect(() => {
    if (!isOpen || !agentId || !adId || !creativeId) return;

    let cancelled = false;
    setLoading(true);
    setLoadingStep('video');
    setError('');
    setGeminiAnalysis(null);
    setConcepts(null);
    setWinningDna('');
    setExpandedConcept(0);
    setSelectedHook(null);
    setSentBrief(null);
    setFromDemo(false);
    setDemoReason(null);
    setGeminiFromDemo(false);
    setConceptsFromDemo(false);

    const fetchData = async () => {
      try {
        // Simulate step progression for UX
        const stepTimer = setTimeout(() => {
          if (!cancelled) setLoadingStep('concepts');
        }, 4000);

        const res = await apiService.cloneWinner(
          agentId,
          adId,
          creativeId,
          performance || { roas: 0, hook_rate: 0, hold_rate: 0 },
          undefined,
          adName,
          demoVideoPath,
        );

        clearTimeout(stepTimer);

        if (!cancelled) {
          const data = res.data?.data || res.data;
          setGeminiAnalysis(data.gemini_analysis);
          setConcepts(data.concepts);
          setWinningDna(data.winning_dna || data.concepts?.winning_dna || '');
          setFromCache(data.from_cache || false);
          setFromDemo(data.from_demo || false);
          setGeminiFromDemo(data.gemini_from_demo || false);
          setConceptsFromDemo(data.concepts_from_demo || false);
          // Prefer the unified demo_reason from the backend; fall back to the
          // legacy claude_error / gemini_error fields for older responses.
          setDemoReason(data.demo_reason || data.gemini_error || data.claude_error || null);
        }
      } catch (err: any) {
        if (!cancelled) {
          const msg = err.response?.data?.detail || err.message || 'Clone Winner failed';
          setError(msg);
          // If Gemini analysis succeeded but Claude failed, still show analysis
          if (err.response?.data?.gemini_analysis) {
            setGeminiAnalysis(err.response.data.gemini_analysis);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchData();
    return () => { cancelled = true; };
  }, [isOpen, adId]);

  const buildBriefText = (concept: any): string => `CLONE WINNER BRIEF
==================
Source ad: ${adName || '—'}
Winning DNA: ${winningDna}

CONCEPT: ${concept.angle}
${concept.angle_rationale}

HOOK:
Visual: ${concept.hook?.visual}
Verbal: "${concept.hook?.verbal}"

VISUAL SCRIPT:
${(concept.visual_script || []).map((s: any) => `${s.time}: ${s.scene}`).join('\n')}

VOICEOVER:
${concept.voiceover}

TEXT OVERLAYS:
${(concept.text_overlays || []).map((o: any) => `[${o.timing}] ${o.text}`).join('\n')}

CTA: ${concept.cta}`;

  const writeClipboard = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through to textarea fallback
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const sendBrief = async () => {
    if (!concepts || selectedHook === null) {
      showToast('Select a hook first', 'info');
      return;
    }
    const concept = concepts.concepts?.[selectedHook];
    if (!concept) return;

    const text = buildBriefText(concept);
    const copied = await writeClipboard(text);
    setSentBrief({ conceptIdx: selectedHook, text, copied });
    showToast(copied ? 'Brief copied to clipboard' : 'Brief ready — use Copy below', copied ? 'success' : 'info');
  };

  const copyBrief = sendBrief;

  const copyAllBriefs = async () => {
    if (!concepts?.concepts) return;
    const all = concepts.concepts.map((c: any, i: number) => `
CONCEPT ${i + 1}: ${c.angle}
${c.angle_rationale}
Hook: "${c.hook?.verbal}"
Visual: ${c.hook?.visual}
Voiceover: ${c.voiceover}
CTA: ${c.cta}
`).join('\n---\n');

    const text = `CLONE WINNER — ${adName}\nWinning DNA: ${winningDna}\n\n${all}`;
    const copied = await writeClipboard(text);
    setSentBrief({ conceptIdx: -1, text, copied });
    showToast(copied ? 'All concepts copied to clipboard' : 'Brief ready — use Copy below', copied ? 'success' : 'info');
  };

  if (!isOpen) return null;

  const conceptList = concepts?.concepts || [];
  const analysis = geminiAnalysis;

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 bg-black/50 z-[299]" style={{ backdropFilter: 'blur(10px)' }} onClick={onClose} />

      {/* Panel */}
      <div
        className="fixed top-0 right-0 bottom-0 w-[560px] bg-white border-l border-[#E8E7E3] flex flex-col z-[300]"
        style={{ boxShadow: '-20px 0 60px rgba(0,0,0,0.12)', animation: 'slideIn 0.28s cubic-bezier(0.32,0.72,0,1)' }}
      >
        {/* Header */}
        <div className="px-[26px] py-[22px] border-b border-[#E8E7E3] flex items-start justify-between shrink-0">
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#7C3AED] mb-[5px]">✦ Clone Winner</div>
            <div className="font-display text-[20px] font-extrabold tracking-[-0.02em]">{adName || 'Analyzing...'}</div>
            {fromCache && <div className="text-[11px] text-[#AEADA8] mt-1">Loaded from cache</div>}
          </div>
          <button onClick={onClose} className="w-[30px] h-[30px] rounded-lg bg-[#F7F7F5] border border-[#E8E7E3] flex items-center justify-center text-[15px] text-[#6B6A66] cursor-pointer shrink-0">✕</button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-[26px] py-[22px]">

          {/* Creative summary */}
          <div className="bg-[#F7F7F5] border border-[#E8E7E3] rounded-xl p-[14px] mb-5 flex gap-[14px] items-center">
            <div className="w-[60px] h-[60px] rounded-[9px] overflow-hidden shrink-0 bg-[#E8E7E3]">
              {thumbnailUrl ? (
                <img src={thumbnailUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[24px] bg-[#1A1C2E]">🎥</div>
              )}
            </div>
            <div>
              <div className="text-[14px] font-bold mb-[6px]">{adName || '—'}</div>
              <div className="flex gap-3 flex-wrap">
                <div className="text-[12px] text-[#6B6A66]">ROAS <b className="text-[#111110]">{performance?.roas ? `${performance.roas.toFixed(1)}×` : '—'}</b></div>
                <div className="text-[12px] text-[#6B6A66]">Hook <b className="text-[#111110]">{performance?.hook_rate ? `${Math.round(performance.hook_rate)}%` : '—'}</b></div>
                <div className="text-[12px] text-[#6B6A66]">Hold <b className="text-[#111110]">{performance?.hold_rate ? `${Math.round(performance.hold_rate)}%` : '—'}</b></div>
              </div>
            </div>
          </div>

          {/* Loading state */}
          {loading && (
            <>
              <div className="p-4 bg-[#F7F7F5] rounded-xl mb-3">
                <div className="text-[12px] text-[#AEADA8] font-semibold mb-[10px] flex items-center gap-2">
                  <div className={`w-3 h-3 border-2 border-[#E8E7E3] border-t-[#7C3AED] rounded-full ${loadingStep === 'video' ? 'animate-spin' : ''} shrink-0`} />
                  {loadingStep === 'video' ? 'Watching video with Gemini AI...' : '✓ Video analyzed'}
                </div>
                {loadingStep === 'video' && (
                  <div className="space-y-2">
                    <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[85%]" />
                    <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[65%]" />
                    <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[75%]" />
                  </div>
                )}
              </div>
              <div className="p-4 bg-[#F7F7F5] rounded-xl">
                <div className="text-[12px] text-[#AEADA8] font-semibold mb-[10px] flex items-center gap-2">
                  <div className={`w-3 h-3 border-2 border-[#E8E7E3] border-t-[#7C3AED] rounded-full ${loadingStep === 'concepts' ? 'animate-spin' : ''} shrink-0`} />
                  {loadingStep === 'concepts' ? 'Generating 5 new concepts with Claude...' : 'Waiting for video analysis...'}
                </div>
                {loadingStep === 'concepts' && (
                  <div className="space-y-2">
                    <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[90%]" />
                    <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[55%]" />
                    <div className="h-[9px] rounded-[5px] bg-[#E8E7E3] w-[80%]" />
                  </div>
                )}
              </div>
            </>
          )}

          {/* Error */}
          {error && !loading && (
            <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-[13px] text-[#DC2626] mb-4">
              {error}
            </div>
          )}

          {/* Demo fallback banner — fires when any leg of the pipeline (Gemini
              or Claude) fell back to the pre-built skincare template. Headline
              and body must reflect WHICH leg failed so the user fixes the
              right thing. */}
          {!loading && fromDemo && (
            <div className="p-3 mb-4 rounded-xl border border-[#FDE68A] flex items-start gap-2" style={{ background: '#FFFBEB' }}>
              <div className="text-[18px] shrink-0">⚠️</div>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-bold text-[#92400E]">
                  {geminiFromDemo && conceptsFromDemo
                    ? "Showing demo data — neither Gemini nor Claude ran for this ad"
                    : geminiFromDemo
                    ? "Showing demo concepts — Gemini didn't analyze this video"
                    : "Showing demo concepts — Claude didn't run for this ad"}
                </div>
                <div className="text-[12px] text-[#92400E] mt-[2px] break-words">
                  {demoReason || 'The pipeline fell back to demo data. Re-open this panel after fixing the underlying issue to generate real concepts.'}
                </div>
              </div>
            </div>
          )}

          {/* Results */}
          {!loading && (winningDna || analysis) && (
            <>
              {/* Winning DNA */}
              {winningDna && (
                <div className="p-4 rounded-xl mb-5 border border-[#BBF7D0]" style={{ background: 'linear-gradient(135deg, #F0FDF4, #ECFDF5)' }}>
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#16A34A] mb-2">✦ Winning DNA</div>
                  <div className="text-[14px] font-semibold text-[#111110] leading-[1.5]">{winningDna}</div>
                </div>
              )}

              {/* Gemini Analysis Summary */}
              {analysis && (
                <div className="mb-5">
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#AEADA8] mb-[10px]">Video Analysis</div>
                  <div className="grid grid-cols-2 gap-2 mb-3">
                    <div className="bg-[#F7F7F5] border border-[#E8E7E3] rounded-[10px] p-[12px_14px]">
                      <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#AEADA8] mb-[5px]">Hook Type</div>
                      <div className="text-[13px] font-medium">{analysis.hook?.type || '—'}</div>
                    </div>
                    <div className="bg-[#F7F7F5] border border-[#E8E7E3] rounded-[10px] p-[12px_14px]">
                      <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#AEADA8] mb-[5px]">Format</div>
                      <div className="text-[13px] font-medium">{analysis.format?.style || '—'} · {analysis.format?.pacing || '—'}</div>
                    </div>
                    <div className="bg-[#F7F7F5] border border-[#E8E7E3] rounded-[10px] p-[12px_14px] col-span-2">
                      <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#AEADA8] mb-[5px]">Why it converts</div>
                      <div className="text-[13px] leading-[1.5]">{analysis.marketing_psychology?.winning_formula || '—'}</div>
                    </div>
                  </div>
                </div>
              )}

              {/* 5 Concept Cards */}
              {conceptList.length > 0 && (
                <div className="mb-5">
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#AEADA8] mb-[10px]">5 New Concepts</div>
                  <div className="flex flex-col gap-[10px]">
                    {conceptList.map((concept: any, i: number) => {
                      const isExpanded = expandedConcept === i;
                      return (
                        <div key={i} className="border border-[#E8E7E3] rounded-xl overflow-hidden bg-white">
                          {/* Collapsed header */}
                          <button
                            onClick={() => setExpandedConcept(isExpanded ? null : i)}
                            className="w-full flex items-center gap-3 px-4 py-[14px] text-left bg-transparent border-none cursor-pointer"
                          >
                            <div className="w-7 h-7 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] flex items-center justify-center text-[12px] font-bold text-[#7C3AED] shrink-0">
                              {i + 1}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-[14px] font-bold text-[#111110]">{concept.angle}</div>
                              <div className="text-[12px] text-[#6B6A66] truncate">{concept.angle_rationale}</div>
                            </div>
                            <span className={`text-[12px] text-[#AEADA8] transition-transform ${isExpanded ? 'rotate-180' : ''}`}>▼</span>
                          </button>

                          {/* Expanded body */}
                          {isExpanded && (
                            <div className="border-t border-[#E8E7E3] px-4 py-4 bg-[#FAFAF9]">
                              {/* Hook */}
                              <div className="mb-4">
                                <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#7C3AED] mb-2">Hook (0-3s)</div>
                                <div className="flex gap-3">
                                  <div className="flex-1 p-3 bg-white border border-[#E8E7E3] rounded-lg">
                                    <div className="text-[10px] text-[#AEADA8] mb-1">VISUAL</div>
                                    <div className="text-[13px]">{concept.hook?.visual}</div>
                                  </div>
                                  <div className="flex-1 p-3 bg-white border border-[#E8E7E3] rounded-lg">
                                    <div className="text-[10px] text-[#AEADA8] mb-1">VERBAL</div>
                                    <div className="text-[13px] font-medium">"{concept.hook?.verbal}"</div>
                                  </div>
                                </div>
                              </div>

                              {/* Visual Script */}
                              <div className="mb-4">
                                <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#AEADA8] mb-2">Visual Script</div>
                                <div className="flex flex-col gap-[6px]">
                                  {(concept.visual_script || []).map((scene: any, j: number) => (
                                    <div key={j} className="flex gap-3 items-start">
                                      <div className="text-[11px] font-bold text-[#7C3AED] w-[50px] shrink-0 pt-[2px]">{scene.time}</div>
                                      <div className="text-[13px] text-[#6B6A66] leading-[1.4]">{scene.scene}</div>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              {/* Voiceover */}
                              <div className="mb-4">
                                <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#AEADA8] mb-2">Voiceover</div>
                                <div className="p-3 bg-white border border-[#E8E7E3] rounded-lg text-[13px] text-[#6B6A66] leading-[1.6] italic">
                                  "{concept.voiceover}"
                                </div>
                              </div>

                              {/* Text Overlays */}
                              {concept.text_overlays?.length > 0 && (
                                <div className="mb-4">
                                  <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#AEADA8] mb-2">Text Overlays</div>
                                  <div className="flex flex-col gap-[4px]">
                                    {concept.text_overlays.map((overlay: any, j: number) => (
                                      <div key={j} className="flex gap-2 text-[12px]">
                                        <span className="text-[#AEADA8] shrink-0">[{overlay.timing}]</span>
                                        <span className="text-[#111110] font-medium">{overlay.text}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* CTA */}
                              <div className="p-3 bg-[#F5F3FF] border border-[#DDD6FE] rounded-lg">
                                <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#7C3AED] mb-1">Call to Action</div>
                                <div className="text-[14px] font-semibold text-[#111110]">"{concept.cta}"</div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Sent Brief confirmation — appears after clicking "Send to team" */}
              {sentBrief && (
                <div className="mb-5 rounded-xl border border-[#BBF7D0] overflow-hidden" style={{ background: 'linear-gradient(135deg, #F0FDF4, #ECFDF5)' }}>
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#BBF7D0]">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-[#16A34A] text-white flex items-center justify-center text-[12px] font-bold">✓</div>
                      <div>
                        <div className="text-[13px] font-bold text-[#111110]">
                          {sentBrief.conceptIdx >= 0 ? `Concept ${sentBrief.conceptIdx + 1} brief ready` : 'All concepts ready'}
                        </div>
                        <div className="text-[11px] text-[#15803D]">
                          {sentBrief.copied ? 'Copied to clipboard — paste into Slack, Notion, or email' : 'Use the Copy button below to copy the brief'}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => setSentBrief(null)}
                      className="text-[11px] text-[#6B6A66] bg-transparent border-none cursor-pointer px-2 py-1 hover:text-[#111110]"
                    >
                      Dismiss
                    </button>
                  </div>
                  <pre className="px-4 py-3 text-[11.5px] leading-[1.55] text-[#111110] max-h-[260px] overflow-auto whitespace-pre-wrap font-mono bg-white border-t border-[#BBF7D0]">
{sentBrief.text}
                  </pre>
                  <div className="flex gap-2 px-4 py-3 bg-white border-t border-[#BBF7D0]">
                    <button
                      onClick={async () => {
                        const ok = await writeClipboard(sentBrief.text);
                        setSentBrief({ ...sentBrief, copied: ok });
                        showToast(ok ? 'Copied' : 'Copy failed — select text above manually', ok ? 'success' : 'error');
                      }}
                      className="py-[7px] px-3 rounded-lg text-[12px] font-semibold cursor-pointer bg-[#7C3AED] border-none text-white hover:bg-[#6D28D9]"
                    >
                      📋 Copy brief
                    </button>
                    <button
                      onClick={() => {
                        const blob = new Blob([sentBrief.text], { type: 'text/plain' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `clone-winner-brief-${(adName || 'ad').replace(/\W+/g, '-')}.txt`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="py-[7px] px-3 rounded-lg text-[12px] font-semibold cursor-pointer bg-[#F7F7F5] border border-[#E8E7E3] text-[#111110] hover:bg-[#EFEEEB]"
                    >
                      ⬇ Download .txt
                    </button>
                  </div>
                </div>
              )}

              {/* Hook Selector */}
              {conceptList.length > 0 && (
                <div className="mb-5">
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#AEADA8] mb-[10px]">Select a hook to brief</div>
                  <div className="flex flex-col gap-[6px]">
                    {conceptList.map((concept: any, i: number) => (
                      <button
                        key={i}
                        onClick={() => setSelectedHook(i)}
                        className={`w-full p-3 rounded-lg text-left text-[13px] cursor-pointer transition-all border-l-[3px] ${
                          selectedHook === i
                            ? 'bg-[#F5F3FF] border-l-[#7C3AED] border border-[#DDD6FE]'
                            : 'bg-white border-l-[#E8E7E3] border border-[#E8E7E3] hover:bg-[#FAFAF9]'
                        }`}
                      >
                        <span className="font-semibold text-[#7C3AED] mr-2">{i + 1}.</span>
                        "{concept.hook?.verbal}"
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-[26px] py-4 border-t border-[#E8E7E3] flex gap-[10px] shrink-0">
          <button
            onClick={copyAllBriefs}
            disabled={loading || conceptList.length === 0}
            className="py-[10px] px-5 rounded-[10px] text-[13.5px] font-semibold cursor-pointer bg-[#F7F7F5] border border-[#E8E7E3] text-[#111110] transition-colors hover:bg-[#EFEEEB] disabled:opacity-40"
          >
            📋 Copy all
          </button>
          <button
            onClick={copyBrief}
            disabled={loading || selectedHook === null}
            className="py-[10px] px-5 rounded-[10px] text-[13.5px] font-semibold cursor-pointer bg-[#7C3AED] border-none text-white flex-1 transition-colors hover:bg-[#6D28D9] disabled:opacity-40"
          >
            {selectedHook !== null ? `Send Concept ${selectedHook + 1} to team` : 'Select a hook first'}
          </button>
          <button
            onClick={onClose}
            className="py-[10px] px-5 rounded-[10px] text-[13.5px] font-semibold cursor-pointer bg-[#F7F7F5] border border-[#E8E7E3] text-[#111110] transition-colors hover:bg-[#EFEEEB]"
          >
            Close
          </button>
        </div>
      </div>

      <style>{`
        @keyframes slideIn { from { transform: translateX(100%); } to { transform: translateX(0); } }
      `}</style>
    </>
  );
};

export default CloneWinnerPanel;
