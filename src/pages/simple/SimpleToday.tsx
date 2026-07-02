import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAgent } from '../../contexts/AgentContext';
import { useDateRange, DatePreset } from '../../contexts/DateRangeContext';
import { useCampaigns, useNotifications, usePixelQuality, useDailyBreakdown, useAgeGenderBreakdown } from '../../hooks/queries';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { apiService } from '../../services/api';
import { showToast } from '../../components/Toast';
import {
  aggregateCampaigns,
  computeAcesScore,
  flattenAds,
  fmtMoney,
  useCountUp,
  emojiForName,
  getActionValue,
  PURCHASE_TYPES,
} from './helpers';

const DATE_OPTIONS: { label: string; value: DatePreset }[] = [
  { label: 'Today', value: 'today' },
  { label: 'Yesterday', value: 'yesterday' },
  { label: '7 Days', value: 'last_7d' },
  { label: '30 Days', value: 'last_30d' },
  { label: 'This Month', value: 'this_month' },
];

const SimpleToday: React.FC = () => {
  const navigate = useNavigate();
  const { agents, selectedAgent, setSelectedAgent } = useAgent();
  const { datePreset, setDatePreset } = useDateRange();
  const queryClient = useQueryClient();

  const campaignsQuery = useCampaigns(selectedAgent?.id, datePreset);
  const campaigns = (campaignsQuery.data || []) as any[];
  const notificationsQuery = useNotifications(selectedAgent?.id);
  const notifications: any[] = (notificationsQuery.data as any) || [];
  const pixelQuery = usePixelQuality(selectedAgent?.id);
  const pixelData: any = pixelQuery.data;

  // Pick the primary campaign for breakdown queries — first with spend, else
  // the first one we have. Mirrors ActionCenter's logic so daily/age-gender
  // numbers stay consistent across the two views.
  const primaryCampaign = useMemo(() => {
    const withData = campaigns.filter((c: any) => (c.ad_sets || []).some((as: any) => as.performance_metrics?.spend));
    return withData[0] || campaigns[0];
  }, [campaigns]);
  const dailyQuery = useDailyBreakdown(selectedAgent?.id, primaryCampaign?.id, datePreset);
  const dailyData = (dailyQuery.data || []) as any[];
  const ageGenderQuery = useAgeGenderBreakdown(selectedAgent?.id, primaryCampaign?.id, datePreset);
  const ageGenderData = (ageGenderQuery.data || []) as any[];

  // Sparkline series derived from daily breakdown
  const sparkSpend = useMemo(() => dailyData.map((d: any) => parseFloat(d.spend || '0') || 0), [dailyData]);
  const sparkRevenue = useMemo(() => dailyData.map((d: any) => getActionValue(d.action_values, PURCHASE_TYPES)), [dailyData]);
  const sparkRoas = useMemo(() => dailyData.map((d: any) => {
    const s = parseFloat(d.spend || '0') || 0;
    const r = getActionValue(d.action_values, PURCHASE_TYPES);
    return s > 0 ? r / s : 0;
  }), [dailyData]);
  const sparkCpa = useMemo(() => dailyData.map((d: any) => {
    const s = parseFloat(d.spend || '0') || 0;
    const p = getActionValue(d.actions, PURCHASE_TYPES);
    return p > 0 ? s / p : 0;
  }), [dailyData]);

  // Selected campaign (default to "all")
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(() => {
    try { return localStorage.getItem('aces_simple_campaign') || 'all'; } catch { return 'all'; }
  });
  useEffect(() => {
    try { localStorage.setItem('aces_simple_campaign', selectedCampaignId); } catch {}
  }, [selectedCampaignId]);

  const activeCampaigns = useMemo(() => (
    selectedCampaignId === 'all' ? campaigns : campaigns.filter((c: any) => c.id === selectedCampaignId)
  ), [campaigns, selectedCampaignId]);

  const agg = useMemo(() => aggregateCampaigns(activeCampaigns), [activeCampaigns]);
  const acesScore = useMemo(() => computeAcesScore(agg), [agg]);
  const flatAds = useMemo(() => flattenAds(activeCampaigns), [activeCampaigns]);

  // Sum of daily budgets across selected campaigns/ad sets (Meta returns in cents).
  const totalDailyBudget = useMemo(() => {
    return activeCampaigns.reduce((sum: number, c: any) => {
      const fromCampaign = c.daily_budget ? Number(c.daily_budget) : 0;
      if (fromCampaign > 0) return sum + (fromCampaign > 1000 ? fromCampaign / 100 : fromCampaign);
      const fromAdSets = (c.ad_sets || []).reduce((s: number, as: any) => {
        const b = as.daily_budget ? Number(as.daily_budget) : 0;
        return s + (b > 1000 ? b / 100 : b);
      }, 0);
      return sum + fromAdSets;
    }, 0);
  }, [activeCampaigns]);

  // Optimization recommendations (parallel queries per campaign)
  const campaignsWithSpend = activeCampaigns.filter((c: any) => (c.ad_sets || []).some((as: any) => as.performance_metrics?.spend));
  const optimizationQueries = useQueries({
    queries: campaignsWithSpend.map((c: any) => ({
      queryKey: ['optimization', selectedAgent?.id, c.id, 'all'],
      enabled: !!selectedAgent?.id,
      queryFn: async () => {
        const res = await apiService.runOptimizationAnalysis(selectedAgent!.id, c.id, ['all'], false);
        return res.data;
      },
    })),
  });
  const recommendations = useMemo(() => {
    const all: any[] = [];
    for (const q of optimizationQueries) {
      const data = q.data as any;
      const recs = data?.recommendations || data?.results?.recommendations || [];
      all.push(...recs);
    }
    const priority: Record<string, number> = { CRITICAL: 0, HIGH: 1, OPPORTUNITY: 2, MEDIUM: 3, LOW: 4 };
    all.sort((a, b) => (priority[a.priority] ?? 99) - (priority[b.priority] ?? 99));
    return all;
  }, [optimizationQueries.map(q => q.dataUpdatedAt).join(',')]);
  const optimizationLoading = optimizationQueries.length > 0 && optimizationQueries.some(q => q.isLoading || q.isFetching);

  // Top actions: prefer notifications-as-actions + recommendations
  // Show up to 6 to surface meaningful work the user can act on. With the
  // backend returning ~18 recommendations for an active account, capping at 3
  // was hiding most of the value.
  const importantActions = useMemo(() => {
    const merged: any[] = [];
    for (const n of notifications) merged.push({ ...n, source: 'notification' as const });
    for (const r of recommendations) merged.push({ ...r, source: 'recommendation' as const });
    const seen = new Set<string>();
    const unique = merged.filter(i => {
      const key = i.id || `${i.type || ''}:${i.related_entity_id || ''}:${(i.title || i.message || '').slice(0, 40)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return unique.slice(0, 6);
  }, [notifications, recommendations]);

  // Pixel checkout funnel for the Shopify strip
  const pixelEvents: any[] = pixelData?.events || [];
  const pixelByName = useMemo(() => {
    const map: Record<string, number> = {};
    for (const ev of pixelEvents) {
      map[(ev.event || ev.event_name || '').toLowerCase()] = parseInt(ev.count || ev.value || '0') || 0;
    }
    return map;
  }, [pixelEvents]);
  const checkoutDrop = agg.totalInitCheckout - agg.totalPurchases;
  const lostRevenue = checkoutDrop * agg.aov;

  // Account-status pills (mirrors ActionCenter's 6 cards)
  const pixelInfo = pixelData?.pixel;
  const pixelActive = pixelInfo ? !pixelInfo.is_unavailable : null;
  const learningCount = agg.allAdSets.filter((as: any) => (as.effective_status || '').includes('LEARNING')).length;
  const anyDisapproved = activeCampaigns.some((c: any) => (c.effective_status || '').includes('DISAPPROVED'));
  const allDelivering = activeCampaigns.every((c: any) => c.effective_status === 'ACTIVE' || c.status === 'ACTIVE' || c.effective_status === 'PAUSED');
  const healthCards = useMemo(() => ([
    { icon: '🔌', label: 'Tracking pixel', value: pixelActive === null ? '—' : pixelActive ? 'Working' : 'Issues', status: pixelActive === null ? 'ok' : pixelActive ? 'ok' : 'bad' },
    { icon: '🎯', label: 'Data quality', value: pixelInfo?.enable_automatic_matching ? 'Auto match on' : 'Check setup', status: pixelInfo?.enable_automatic_matching ? 'ok' : 'warn' },
    { icon: '⚖️', label: 'Policy', value: anyDisapproved ? 'Issues found' : 'No issues', status: anyDisapproved ? 'bad' : 'ok' },
    { icon: '💳', label: 'Billing', value: activeCampaigns.length > 0 ? 'Active' : '—', status: 'ok' },
    { icon: '🧪', label: 'Learning phase', value: learningCount > 0 ? `${learningCount} ad set${learningCount > 1 ? 's' : ''}` : 'None', status: learningCount > 0 ? 'warn' : 'ok', sub: learningCount > 0 ? "Don't edit yet" : undefined },
    { icon: '📡', label: 'Ad delivery', value: allDelivering ? 'Normal' : 'Check status', status: allDelivering ? 'ok' : 'warn' },
  ]), [pixelActive, pixelInfo?.enable_automatic_matching, anyDisapproved, activeCampaigns.length, learningCount, allDelivering]);

  // Audience-level performance (one row per ad set with spend)
  const audiences = useMemo(() => {
    return agg.allAdSets
      .map((as: any) => {
        const m = as.performance_metrics || {};
        const spend = parseFloat(m.spend || '0') || 0;
        const revenue = getActionValue(m.action_values, PURCHASE_TYPES);
        const purchases = getActionValue(m.actions, PURCHASE_TYPES);
        return {
          name: as.name || 'Unnamed',
          spend,
          revenue,
          roas: spend > 0 ? revenue / spend : 0,
          cpa: purchases > 0 ? spend / purchases : 0,
          freq: parseFloat(m.frequency || '0') || 0,
          ctr: parseFloat(m.ctr || '0') || 0,
        };
      })
      .filter(a => a.spend > 0)
      .sort((a, b) => b.spend - a.spend)
      .slice(0, 6);
  }, [agg.allAdSets]);
  const maxAudRoas = Math.max(...audiences.map(a => a.roas), 1);
  const hasAudRoas = audiences.some(a => a.roas > 0);

  // Age × gender breakdown — top performers across the primary campaign
  const breakdowns = useMemo(() => {
    return ageGenderData
      .map((row: any) => {
        const spend = parseFloat(row.spend || '0') || 0;
        const revenue = getActionValue(row.action_values, PURCHASE_TYPES);
        const genderLbl = row.gender === 'male' ? 'Men' : row.gender === 'female' ? 'Women' : (row.gender || '—');
        return {
          label: `${genderLbl} ${row.age || ''}`.trim(),
          spend,
          roas: spend > 0 && revenue > 0 ? revenue / spend : 0,
          ctr: parseFloat(row.ctr || '0') || 0,
        };
      })
      .filter(b => b.spend > 0)
      .sort((a, b) => (b.roas || b.ctr) - (a.roas || a.ctr))
      .slice(0, 5);
  }, [ageGenderData]);
  const hasBkRoas = breakdowns.some(b => b.roas > 0);
  const maxBkRoas = Math.max(...breakdowns.map(b => b.roas), 1);
  const maxBkCtr = Math.max(...breakdowns.map(b => b.ctr), 1);

  // Pixel event quality rows. The Meta API returns hourly buckets each
  // containing a `data` list of {value: event_name, count}. We aggregate
  // across buckets by event name, then score each by log volume.
  const pixelQualityRows = (): Array<{ event: string; count: number; score: number }> => {
    if (pixelEvents.length === 0) return [];
    const totals = new Map<string, number>();
    for (const bucket of pixelEvents) {
      // Two shapes: nested {data: [{value, count}]} OR flat {event, count}.
      if (Array.isArray(bucket?.data)) {
        for (const row of bucket.data) {
          const name = row.value || row.event || row.event_name || 'Unknown';
          const c = parseInt(row.count || '0') || 0;
          totals.set(name, (totals.get(name) || 0) + c);
        }
      } else {
        const name = bucket.event || bucket.event_name || bucket.value || 'Unknown';
        const c = parseInt(bucket.count || bucket.value || '0') || 0;
        if (name && !Number.isNaN(c)) totals.set(name, (totals.get(name) || 0) + c);
      }
    }
    return [...totals.entries()]
      .map(([event, count]) => ({
        event,
        count,
        score: Math.min(10, count > 0 ? Math.round(Math.log10(count + 1) * 2.2) : 0),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  };

  // Winning / Losing rows derived from flat ads. When the strict status
  // buckets are empty (small accounts, freshly synced data), fall back to
  // bottom-ranked and top-ranked ads by ROAS so the panels still show
  // something useful instead of vanishing.
  const losingAds = useMemo(() => {
    const strict = flatAds
      .filter(a => a.status === 'kill' || a.status === 'fading')
      .sort((a, b) => (a.roas || 0) - (b.roas || 0));
    if (strict.length >= 2) return strict.slice(0, 4);
    const fallback = flatAds
      .filter(a => a.spend > 0 && a.roas < 2)
      .sort((a, b) => (a.roas || 0) - (b.roas || 0));
    return (strict.length > 0 ? [...strict, ...fallback.filter(a => !strict.find(s => s.id === a.id))] : fallback).slice(0, 4);
  }, [flatAds]);

  const winningAds = useMemo(() => {
    const strict = flatAds
      .filter(a => a.status === 'winning' || a.status === 'new')
      .sort((a, b) => b.roas - a.roas);
    if (strict.length >= 3) return strict.slice(0, 5);
    const fallback = flatAds
      .filter(a => a.spend > 0 && a.roas >= 1)
      .sort((a, b) => b.roas - a.roas);
    return (strict.length > 0 ? [...strict, ...fallback.filter(a => !strict.find(s => s.id === a.id))] : fallback).slice(0, 5);
  }, [flatAds]);

  // ── UI state ──
  const [chatOpen, setChatOpen] = useState<boolean>(true);
  const [shopifyOpen, setShopifyOpen] = useState<boolean>(false);
  const [funnelOpen, setFunnelOpen] = useState<boolean>(false);
  const [statusOpen, setStatusOpen] = useState<boolean>(false);
  const [audiencesOpen, setAudiencesOpen] = useState<boolean>(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Array<{ role: 'ai' | 'user'; html: string; thinking?: boolean }>>([]);
  const [aiInput, setAiInput] = useState('');
  const aiMsgsRef = useRef<HTMLDivElement>(null);

  // Action card UX state — same shape as the complex ActionCenter
  const [expandedAction, setExpandedAction] = useState<string | null>(null);
  const [actionRunning, setActionRunning] = useState<Record<string, boolean>>({});
  const [confirmedActions, setConfirmedActions] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('aces_simple_confirmed') || '{}'); } catch { return {}; }
  });
  const [dismissedActions, setDismissedActions] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('aces_simple_dismissed') || '[]')); } catch { return new Set(); }
  });
  // Surfaces Meta-side blockers like "Custom audience terms not accepted"
  // with the deep link so the user can fix it in one click.
  const [actionError, setActionError] = useState<{ message: string; link?: string } | null>(null);

  useEffect(() => {
    try { localStorage.setItem('aces_simple_confirmed', JSON.stringify(confirmedActions)); } catch {}
  }, [confirmedActions]);
  useEffect(() => {
    try { localStorage.setItem('aces_simple_dismissed', JSON.stringify([...dismissedActions])); } catch {}
  }, [dismissedActions]);

  // Execute a recommendation action against Meta via the backend.
  // Surfaces success with a confirmation banner on the card, or pops a
  // dismissable error with a deep link when Meta refuses (e.g. ToS).
  const runAction = async (
    actionType:
      | 'pause'
      | 'activate'
      | 'archive'
      | 'budget'
      | 'duplicate'
      | 'set_frequency_cap'
      | 'set_bid_strategy',
    entityId: string,
    actionId: string,
    successMsg: string,
    params?: {
      daily_budget?: number;
      lifetime_budget?: number;
      max_frequency?: number;
      interval_days?: number;
      event?: 'IMPRESSIONS' | 'REACH';
      bid_strategy?: 'LOWEST_COST_WITHOUT_CAP' | 'LOWEST_COST_WITH_BID_CAP' | 'COST_CAP' | 'LOWEST_COST_WITH_MIN_ROAS';
      bid_amount?: number;
      status_option?: 'PAUSED' | 'ACTIVE';
      rename_suffix?: string;
    },
  ) => {
    if (!selectedAgent || !entityId || actionRunning[actionId]) return;
    setActionRunning(prev => ({ ...prev, [actionId]: true }));
    setActionError(null);
    try {
      await apiService.executeRecommendationAction(selectedAgent.id, actionType, entityId, params);
      setConfirmedActions(prev => ({ ...prev, [actionId]: successMsg }));
      showToast(`${successMsg} on Meta`, 'success');
      // Invalidate cached campaign data so the dashboard re-reads from Meta.
      queryClient.invalidateQueries({ queryKey: ['campaigns'] });
    } catch (err: any) {
      // Meta subcodes (the ones we need to pattern-match on) live nested
      // inside `agent_response.error_details`, not the top-level `detail`.
      // Combine every field that might carry the failure reason so the
      // humanizer can actually find the marker.
      const data = err?.response?.data || {};
      const blob: string = [
        data.detail,
        data.message,
        data.agent_response?.message,
        data.agent_response?.error_details,
        err?.message,
      ].filter(Boolean).join(' | ');
      const headline = data.detail || err?.message || 'Meta API call failed';
      const friendly = humanizeMetaError(blob || headline, actionType);
      const looksLikeToS =
        /custom audience/i.test(blob) ||
        /1870090/.test(blob) ||
        /terms not accepted/i.test(blob);
      setActionError({
        message: friendly,
        link: looksLikeToS ? 'https://business.facebook.com/ads/manage/customaudiences/tos/' : undefined,
      });
      showToast(looksLikeToS ? 'Custom Audience ToS not accepted — see banner' : `Meta refused: ${friendly.slice(0, 60)}`, 'error');
    } finally {
      setActionRunning(prev => ({ ...prev, [actionId]: false }));
    }
  };

  /** Map opaque Meta subcodes to plain-English explanations so the user
   *  doesn't have to look up Graph API error tables.
   *  Takes the full searchable error blob (top-level detail + nested
   *  error_details + message) so subcodes from any field get matched. */
  function humanizeMetaError(detail: string, actionType: string): string {
    if (/1870090|custom audience.*terms/i.test(detail)) {
      return 'Meta blocked the change because your account hasn\'t accepted the Custom Audience terms. This is a one-time click for the whole account — accept it via the link below and every action on this page will start working.';
    }
    if (/80004|too many calls|rate.?limit/i.test(detail)) {
      return 'Meta rate-limited this account. Wait ~1–2 minutes and try again — no changes were applied.';
    }
    if (/3858722|frequency_control_specs/i.test(detail)) {
      return 'Frequency caps only work on REACH-objective campaigns on the Meta API. Your campaign uses a Sales/Conversions objective — open this ad set in Ads Manager to set a frequency cap there.';
    }
    if (/1885621/.test(detail) && actionType === 'budget') {
      return 'Budget edit refused. This usually means the parent campaign has Campaign Budget Optimization (CBO) enabled, so budgets live at the campaign level — not on individual ad sets. Switch off CBO in Ads Manager first, or adjust the campaign budget instead.';
    }
    if (/1487056|bid strategy.*compatible|deleted ad set/i.test(detail)) {
      if (actionType === 'set_bid_strategy') return 'COST_CAP isn\'t compatible with this ad set\'s optimization goal. Open the ad set in Ads Manager and switch the optimization goal first, or try a Bid Cap instead.';
      if (actionType === 'pause' || actionType === 'activate') return 'This ad set is archived — Meta only allows editing the name. Duplicate it to create a new editable copy.';
    }
    if (/1885194|copy request.*too large/i.test(detail)) {
      return 'Meta can\'t deep-copy ad sets with more than 2 ads synchronously. The shallow copy (settings only, no ads) should still work — try again.';
    }
    if (/1885742|invalid bid configuration/i.test(detail)) {
      return 'The bid amount doesn\'t match this ad set\'s setup. Common fix: the target value must be > $0.01 and compatible with the optimization goal.';
    }
    if (/Unsupported post request|does not exist/i.test(detail)) {
      return 'Meta couldn\'t find this entity. It may have been archived, deleted, or the cache is stale. Refresh the dashboard and try again.';
    }
    if (/permissions error/i.test(detail)) {
      // Generic permissions error (no specific subcode matched). The most
      // likely culprit on this account is still the Custom Audience ToS.
      return 'Meta blocked the change with a permissions error. This is almost always the Custom Audience terms — accept them once at the link below and the action will go through.';
    }
    return detail;
  }

  // Welcome message changes with data — generate on first load.
  useEffect(() => {
    if (messages.length > 0) return;
    if (!selectedAgent || agg.totalSpend === 0) return;
    const topAd = winningAds[0];
    const losing = losingAds[0];
    const intro = topAd
      ? `Your <strong>${escapeHtml(topAd.name)}</strong> is driving the strongest return — <strong>${topAd.roas.toFixed(1)}× ROAS</strong> on $${Math.round(topAd.spend)} of spend. `
      : '';
    const tail = losing && losing.roas < 1.5
      ? `Meanwhile, <strong>${escapeHtml(losing.name)}</strong> is bleeding — frequency ${losing.freq.toFixed(1)} and ROAS ${losing.roas.toFixed(1)}×. Pausing it and shifting spend could recover meaningful margin.`
      : `Your account ROAS is <strong>${agg.roas.toFixed(1)}×</strong> on $${Math.round(agg.totalSpend).toLocaleString()} of spend.`;
    setMessages([{ role: 'ai', html: `I've analysed your last ${labelForPreset(datePreset)} of Meta ads. ${intro}${tail}` }]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAgent?.id, datePreset, agg.totalSpend, winningAds.length, losingAds.length]);

  useEffect(() => {
    if (aiMsgsRef.current) aiMsgsRef.current.scrollTop = aiMsgsRef.current.scrollHeight;
  }, [messages]);

  // ── Animated metric values ──
  const revenueText = useCountUp(agg.totalRevenue, v => fmtMoney(v), 1000, [agg.totalRevenue]);
  const cpaText = useCountUp(agg.cpa, v => `$${v.toFixed(2)}`, 1000, [agg.cpa]);
  const spendText = useCountUp(agg.totalSpend, v => fmtMoney(v), 1000, [agg.totalSpend]);
  const roasText = useCountUp(agg.roas, v => `${v.toFixed(1)}×`, 1000, [agg.roas]);

  // ── ACES Score ring (animated stroke-dashoffset) ──
  const ringRef = useRef<SVGCircleElement>(null);
  useEffect(() => {
    const r = 19;
    const circ = 2 * Math.PI * r; // ≈ 119.38
    if (!ringRef.current) return;
    ringRef.current.style.strokeDashoffset = String(circ);
    const t = setTimeout(() => {
      if (ringRef.current) ringRef.current.style.strokeDashoffset = String(circ - (acesScore / 100) * circ);
    }, 350);
    return () => clearTimeout(t);
  }, [acesScore]);

  // Send AI message — first try the local matcher for the curated suggestion
  // chips (instant + free); fall back to the Claude-backed /api/ai-chat/ask
  // endpoint for any free-form question so the panel actually answers
  // arbitrary prompts instead of replying with a generic catch-all.
  const sendAI = async (text: string) => {
    if (!text.trim()) return;
    setMessages(prev => [...prev, { role: 'user', html: escapeHtml(text) }, { role: 'ai', thinking: true, html: '' }]);
    setAiInput('');

    const replaceThinking = (html: string) => {
      setMessages(prev => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].thinking) { next[i] = { role: 'ai', html }; break; }
        }
        return next;
      });
    };

    // Fast path for the canned suggestion chips — keyword matcher returns
    // a confident answer (`matched=true`). If we didn't match, fall through
    // to the LLM so the user gets a real reply instead of a fallback string.
    const matched = answerForIfKnown(text, { agg, recommendations, winningAds, losingAds });
    if (matched) {
      // Tiny artificial delay keeps the typing indicator visible for a beat.
      setTimeout(() => replaceThinking(matched), 250);
      return;
    }

    try {
      const ctx = buildChatContext({ agg, recommendations, winningAds, losingAds, datePreset, agentName: selectedAgent?.name });
      const res = await apiService.aiChat(text, ctx);
      const answer = (res.data?.answer || '').trim();
      replaceThinking(answer ? sanitizeAnswerHTML(answer) : 'I couldn\'t produce a response. Try rephrasing or pick one of the suggestions.');
    } catch (err: any) {
      const status = err?.response?.status;
      const detail = err?.response?.data?.detail || err?.message || 'something went wrong';
      const friendly = status === 401
        ? 'Session expired — please refresh.'
        : status === 502 || status === 504
          ? `The AI service didn't respond in time. ${escapeHtml(String(detail))}`
          : `I hit an error: ${escapeHtml(String(detail))}.`;
      replaceThinking(friendly);
    }
  };

  const onCampaignChange = (id: string) => setSelectedCampaignId(id);

  const today = new Date();
  const todayLabel = today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  const loading = campaignsQuery.isLoading;

  return (
    <section className="screen active">
      <div className={`today-layout${chatOpen ? '' : ' chat-hidden'}`}>
        {/* LEFT */}
        <div className="today-left">
          <div className="today-header">
            <div className="ph-row">
              <div className="score-ring-wrap">
                <svg width="46" height="46" viewBox="0 0 46 46" fill="none">
                  <circle className="score-ring-track" cx="23" cy="23" r="19"/>
                  <circle ref={ringRef} className="score-ring-fill" cx="23" cy="23" r="19"/>
                  <text className="score-ring-num" x="23" y="21.5" textAnchor="middle" dominantBaseline="middle">{acesScore}</text>
                  <text className="score-ring-lbl" x="23" y="29" textAnchor="middle" dominantBaseline="middle">SCORE</text>
                </svg>
                <div>
                  <div className="ph-title">Today's Overview</div>
                  <div className="ph-sub">
                    {todayLabel} · {selectedAgent?.name || 'Your account'}
                    <span className="live-badge">Live</span>
                  </div>
                </div>
              </div>
              <div className="ph-row-right">
                <div className="time-filters" role="tablist">
                  {DATE_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`time-btn${datePreset === opt.value ? ' active' : ''}`}
                      onClick={() => setDatePreset(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button type="button" className={`chat-toggle${chatOpen ? ' active' : ''}`} onClick={() => setChatOpen(o => !o)}>
                  <svg width="15" height="15" viewBox="0 0 13 13" fill="none">
                    <path d="M1.5 2.5C1.5 1.95 1.95 1.5 2.5 1.5H10.5C11.05 1.5 11.5 1.95 11.5 2.5V8C11.5 8.55 11.05 9 10.5 9H4L1.5 11.5V2.5Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                  </svg>
                  AI chat
                </button>
              </div>
            </div>
            <div className="campaign-row">
              <div className="campaign-select-wrap">
                <button type="button" className="campaign-select" aria-label="Pick campaign">
                  <span className="campaign-select-label">
                    {selectedCampaignId === 'all' ? 'All campaigns' : (campaigns.find((c: any) => c.id === selectedCampaignId)?.name || 'Campaign')}
                  </span>
                  <span className="campaign-select-arrow">▾</span>
                </button>
                <select
                  className="campaign-select-native"
                  value={selectedCampaignId}
                  onChange={(e) => onCampaignChange(e.target.value)}
                  aria-label="Campaign"
                >
                  <option value="all">All campaigns</option>
                  {campaigns.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <span className="campaign-count">
                {selectedCampaignId === 'all'
                  ? `${campaigns.length} campaign${campaigns.length === 1 ? '' : 's'} · ${agg.allAdSets.length} ad set${agg.allAdSets.length === 1 ? '' : 's'}`
                  : `${activeCampaigns.length} campaign · ${activeCampaigns.flatMap((c: any) => c.ad_sets || []).length} ad sets`}
              </span>
              {agents.length > 1 && selectedAgent && (
                <button type="button" className="industry-pill" onClick={() => {
                  const idx = agents.findIndex(a => a.id === selectedAgent.id);
                  const next = agents[(idx + 1) % agents.length];
                  if (next) setSelectedAgent(next);
                }}>
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><circle cx="5.5" cy="5.5" r="4.5" stroke="#AAA" strokeWidth="1.1"/><path d="M5.5 3V5.5L7 7" stroke="#AAA" strokeWidth="1.1" strokeLinecap="round"/></svg>
                  Switch store ▾
                </button>
              )}
            </div>
          </div>

          {/* Metric cards */}
          <div className="metrics">
            {loading && campaigns.length === 0 ? (
              <>
                {[0, 1, 2, 3].map(i => (
                  <div key={i} className="mc">
                    <div className="sk sk-line" style={{ width: '50%', marginBottom: 10 }} />
                    <div className="sk sk-line-xl" style={{ width: '65%', marginBottom: 10 }} />
                    <div className="sk sk-line" style={{ width: '80%', marginBottom: 6 }} />
                    <div className="sk sk-line" style={{ width: '60%' }} />
                  </div>
                ))}
              </>
            ) : (
            <>
            <div className="mc mc-revenue">
              <div className="mc-label">Revenue {labelShort(datePreset)}</div>
              <div className="mc-value">{revenueText}</div>
              <div className={`mc-change ${agg.roas >= 2 ? 'up' : 'neutral'}`}>
                {agg.totalPurchases > 0 ? `${agg.totalPurchases.toLocaleString()} purchases` : 'No purchases yet'}
              </div>
              <div className="mc-bench">Total sales attributed to your Meta ads.</div>
              {sparkRevenue.length >= 2 && (
                <div style={{ marginTop: 8 }}>
                  <SimpleSpark data={sparkRevenue} color="#16A34A" fill="rgba(22,163,74,0.10)" />
                </div>
              )}
            </div>
            <div className="mc mc-cpa">
              <div className="mc-label">
                <span className="tip-wrap">Cost per purchase
                  <button type="button" className="tip-icon">i</button>
                  <span className="tip-box">How much you spend on ads to get one paying customer. Lower is better.</span>
                </span>
              </div>
              <div className="mc-value">{agg.totalPurchases > 0 ? cpaText : '—'}</div>
              <div className="mc-change neutral">
                {agg.totalPurchases > 0 ? `Across ${agg.totalPurchases.toLocaleString()} sales` : 'Waiting on conversions'}
              </div>
              <div className="mc-bench">
                {agg.cpa > 0 && agg.cpa < 40
                  ? <><span className="mc-bench-pill good">Below avg</span> Industry avg $28–38</>
                  : agg.cpa >= 40
                    ? <><span className="mc-bench-pill warn">Above avg</span> Industry avg $28–38</>
                    : <>Industry avg $28–38</>}
              </div>
              {sparkCpa.length >= 2 && (
                <div style={{ marginTop: 8 }}>
                  <SimpleSpark data={sparkCpa} color={agg.cpa > 35 ? '#D97706' : '#2563EB'} />
                </div>
              )}
            </div>
            <div className="mc mc-spend">
              <div className="mc-label">
                <span className="tip-wrap">Ad spend
                  <button type="button" className="tip-icon">i</button>
                  <span className="tip-box">Total amount spent on Meta ads in the selected period. This is your cost.</span>
                </span>
              </div>
              <div className="mc-value">{spendText}</div>
              <div className="mc-change neutral">{agg.totalImpressions > 0 ? `${(agg.totalImpressions / 1000).toFixed(1)}K impressions` : 'No delivery yet'}</div>
              <div className="mc-bench">
                {totalDailyBudget > 0
                  ? <>Daily cap <span style={{ color: '#555', fontWeight: 600 }}>${Math.round(totalDailyBudget).toLocaleString()}</span></>
                  : <>Running across {agg.allAdSets.length} ad set{agg.allAdSets.length === 1 ? '' : 's'}.</>}
              </div>
              {totalDailyBudget > 0 && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#AAA', marginBottom: 3 }}>
                    <span>{Math.min(100, Math.round((agg.totalSpend / Math.max(totalDailyBudget, 1)) * 100))}% used</span>
                    <span>${Math.round(totalDailyBudget).toLocaleString()}/day</span>
                  </div>
                  <div style={{ height: 4, background: '#F0F0F0', borderRadius: 2, overflow: 'hidden' }}>
                    <div style={{
                      height: '100%',
                      width: `${Math.min(100, (agg.totalSpend / Math.max(totalDailyBudget, 1)) * 100)}%`,
                      background: agg.totalSpend > totalDailyBudget ? '#D97706' : '#7C3AED',
                      transition: 'width 0.9s cubic-bezier(0.22,1,0.36,1)',
                    }} />
                  </div>
                </div>
              )}
              {totalDailyBudget === 0 && sparkSpend.length >= 2 && (
                <div style={{ marginTop: 8 }}>
                  <SimpleSpark data={sparkSpend} color="#7C3AED" />
                </div>
              )}
            </div>
            <div className="mc mc-roas">
              <div className="mc-label">
                <span className="tip-wrap">Return on ad spend
                  <button type="button" className="tip-icon">i</button>
                  <span className="tip-box">For every $1 you spend on ads, you earn this much back in sales. <em>Above 3× is strong.</em></span>
                </span>
              </div>
              <div className="mc-value">{agg.totalSpend > 0 ? roasText : '—'}</div>
              <div className={`mc-change ${agg.roas >= 3 ? 'up' : agg.roas >= 2 ? 'neutral' : 'down'}`}>
                {agg.totalRevenue > 0 ? `${fmtMoney(agg.totalRevenue - agg.totalSpend)} profit` : 'Waiting on revenue'}
              </div>
              <div className="mc-bench">
                {agg.roas >= 3
                  ? <><span className="mc-bench-pill good">Above avg</span> Industry avg 2.5–3.5×</>
                  : agg.roas >= 2
                    ? <>Industry avg 2.5–3.5×</>
                    : <><span className="mc-bench-pill warn">Below avg</span> Industry avg 2.5–3.5×</>}
              </div>
              {sparkRoas.length >= 2 && (
                <div style={{ marginTop: 8 }}>
                  <SimpleSpark data={sparkRoas} color={agg.roas >= 3 ? '#16A34A' : agg.roas >= 2 ? '#D97706' : '#DC2626'} />
                </div>
              )}
            </div>
            </>
            )}
          </div>

          {/* Shopify strip */}
          <div className="shopify-strip">
            <div className="shopify-strip-hd" onClick={() => setShopifyOpen(o => !o)}>
              <div className="shopify-strip-left">
                <span className="shopify-badge">Pixel</span>
                <div className="ss-hd-stats">
                  <div className="ss-hd-item">
                    <div className="ss-hd-icon">
                      <svg width="15" height="15" viewBox="0 0 13 13" fill="none"><path d="M2.5 4H10.5L9.3 9.5H3.7L2.5 4Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><path d="M4.5 4C4.5 2.6 5.4 1.5 6.5 1.5C7.6 1.5 8.5 2.6 8.5 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
                    </div>
                    <span className="ss-hd-val">{agg.totalPurchases.toLocaleString()}</span>
                    <span className="ss-hd-lbl">Purchases</span>
                  </div>
                  <div className="ss-hd-item">
                    <div className="ss-hd-icon">
                      <svg width="15" height="15" viewBox="0 0 13 13" fill="none"><circle cx="6.5" cy="6.5" r="5" stroke="currentColor" strokeWidth="1.2"/><path d="M6.5 3.5V9.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/></svg>
                    </div>
                    <span className="ss-hd-val">${agg.aov.toFixed(2)}</span>
                    <span className="ss-hd-lbl">Avg. order</span>
                  </div>
                  <div className="ss-hd-item">
                    <div className={`ss-hd-icon${checkoutDrop > 0 ? ' warn' : ''}`}>
                      <svg width="15" height="15" viewBox="0 0 13 13" fill="none"><path d="M6.5 1.5L12 11H1L6.5 1.5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><path d="M6.5 5.5V7.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><circle cx="6.5" cy="9.2" r="0.6" fill="currentColor"/></svg>
                    </div>
                    <span className={`ss-hd-val${checkoutDrop > 0 ? ' warn' : ''}`}>{Math.max(0, checkoutDrop).toLocaleString()}</span>
                    <span className="ss-hd-lbl">Abandoned</span>
                  </div>
                  <div className="ss-hd-item">
                    <div className="ss-hd-icon">
                      <svg width="15" height="15" viewBox="0 0 13 13" fill="none"><path d="M2 2L11 6.5L6.5 7L5 11.5L2 2Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/></svg>
                    </div>
                    <span className="ss-hd-val">{agg.totalClicks > 0 ? `${((agg.totalPurchases / agg.totalClicks) * 100).toFixed(1)}%` : '—'}</span>
                    <span className="ss-hd-lbl">Click → purchase</span>
                  </div>
                </div>
              </div>
              <span className={`shopify-chevron${shopifyOpen ? ' open' : ''}`}>▾</span>
            </div>
            <div className={`shopify-strip-body${shopifyOpen ? ' open' : ''}`}>
              <div className="ss-item">
                <div className="ss-val">{agg.totalPurchases.toLocaleString()}</div>
                <div className="ss-lbl">Purchases this period</div>
                <div className="ss-change up">{agg.totalRevenue > 0 ? `${fmtMoney(agg.totalRevenue)} revenue` : 'No revenue yet'}</div>
              </div>
              <div className="ss-item">
                <div className="ss-val">${agg.aov.toFixed(2)}</div>
                <div className="ss-lbl">Avg. order value</div>
                <div className="ss-change">{agg.totalPurchases > 0 ? `over ${agg.totalPurchases.toLocaleString()} orders` : '—'}</div>
              </div>
              <div className="ss-item">
                <div className="ss-val" style={{ color: '#D97706' }}>{Math.max(0, checkoutDrop).toLocaleString()}</div>
                <div className="ss-lbl">Abandoned checkout</div>
                <div className="ss-change warn">{lostRevenue > 0 ? `~${fmtMoney(lostRevenue)} lost revenue` : ' '}</div>
              </div>
              <div className="ss-item">
                <div className="ss-val">{agg.totalClicks > 0 ? `${((agg.totalPurchases / agg.totalClicks) * 100).toFixed(1)}%` : '—'}</div>
                <div className="ss-lbl">Click → purchase rate</div>
                <div className="ss-change">{agg.ctr > 0 ? `CTR ${agg.ctr.toFixed(2)}%` : ' '}</div>
              </div>
            </div>
          </div>

          {/* Account Status — 6 health pills (collapsible like Shopify) */}
          <div className="shopify-strip">
            <div className="shopify-strip-hd" onClick={() => setStatusOpen(o => !o)}>
              <div className="shopify-strip-left">
                <span className="shopify-badge" style={{ color: '#2563EB', background: '#EFF6FF' }}>Account Status</span>
                <div className="ss-hd-stats">
                  {healthCards.slice(0, 4).map((card, i) => (
                    <div key={i} className="ss-hd-item">
                      <div className="ss-hd-icon" style={{ color: card.status === 'ok' ? '#16A34A' : card.status === 'warn' ? '#D97706' : '#DC2626' }}>
                        <span style={{ fontSize: 14 }}>{card.icon}</span>
                      </div>
                      <span className="ss-hd-val" style={{ color: card.status === 'ok' ? '#15803D' : card.status === 'warn' ? '#D97706' : '#DC2626' }}>
                        {card.value}
                      </span>
                      <span className="ss-hd-lbl">{card.label}</span>
                    </div>
                  ))}
                </div>
              </div>
              <span className={`shopify-chevron${statusOpen ? ' open' : ''}`}>▾</span>
            </div>
            <div className={`shopify-strip-body${statusOpen ? ' open' : ''}`} style={{ gridTemplateColumns: 'repeat(6, 1fr)', maxHeight: statusOpen ? 140 : 0 }}>
              {healthCards.map((card, i) => (
                <div key={i} className="ss-item">
                  <div className="ss-val" style={{ color: card.status === 'ok' ? '#15803D' : card.status === 'warn' ? '#D97706' : '#DC2626', fontSize: 15 }}>
                    {card.icon} {card.value}
                  </div>
                  <div className="ss-lbl">{card.label}</div>
                  {card.sub && <div className="ss-change warn">{card.sub}</div>}
                </div>
              ))}
            </div>
          </div>

          {/* Store funnel */}
          <div className="funnel-section">
            <div className="funnel-hd" onClick={() => setFunnelOpen(o => !o)}>
              <div className="funnel-hd-left">
                <span className="funnel-hd-title">Store funnel</span>
                <div className="funnel-hd-stats">
                  <div className="fh-item">
                    <div className="fh-icon">
                      <svg width="15" height="15" viewBox="0 0 13 13" fill="none"><path d="M2 2L11 6.5L6.5 7L5 11.5L2 2Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/></svg>
                    </div>
                    <span className="fh-val">{agg.totalClicks.toLocaleString()}</span>
                    <span className="fh-lbl">Clicks</span>
                  </div>
                  <span className="fh-arrow">→</span>
                  <div className="fh-item">
                    <div className="fh-icon">
                      <svg width="15" height="15" viewBox="0 0 13 13" fill="none"><path d="M1.5 2H2.8L4.5 8H9.5L11 4H3.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/><circle cx="5" cy="10" r="1" fill="currentColor"/><circle cx="9" cy="10" r="1" fill="currentColor"/></svg>
                    </div>
                    <span className="fh-val">{agg.totalAddToCart.toLocaleString()}</span>
                    <span className="fh-lbl">Add to cart</span>
                  </div>
                  <span className="fh-arrow">→</span>
                  <div className="fh-item">
                    <div className="fh-icon green">
                      <svg width="15" height="15" viewBox="0 0 13 13" fill="none"><circle cx="6.5" cy="6.5" r="5" stroke="currentColor" strokeWidth="1.2"/><path d="M4 6.5L5.8 8.3L9 5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                    </div>
                    <span className="fh-val green">{agg.totalPurchases.toLocaleString()}</span>
                    <span className="fh-lbl">Purchased</span>
                  </div>
                  <span className="fh-arrow" style={{ color: '#E8E8E8' }}>|</span>
                  <div className="fh-item">
                    <div className="fh-icon warn">
                      <svg width="15" height="15" viewBox="0 0 13 13" fill="none"><path d="M6.5 1.5L12 11H1L6.5 1.5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/><path d="M6.5 5.5V7.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><circle cx="6.5" cy="9.2" r="0.6" fill="currentColor"/></svg>
                    </div>
                    <span className="fh-val warn">{Math.max(0, checkoutDrop).toLocaleString()}</span>
                    <span className="fh-lbl">Abandoned</span>
                  </div>
                </div>
              </div>
              <span className={`funnel-chevron${funnelOpen ? ' open' : ''}`}>▾</span>
            </div>
            <div className={`funnel-body${funnelOpen ? ' open' : ''}`}>
              {(() => {
                const steps = [
                  { val: agg.totalClicks, lbl: 'Clicked ad', cls: 'fd-green', drop: 'Start' },
                  { val: agg.totalViewContent || agg.totalLandingViews, lbl: 'Viewed product', cls: 'fd-amber', drop: agg.totalClicks > 0 ? `−${Math.round((1 - (agg.totalViewContent || agg.totalLandingViews) / agg.totalClicks) * 100)}%` : '—' },
                  { val: agg.totalAddToCart, lbl: 'Added to cart', cls: 'fd-amber', drop: (agg.totalViewContent || agg.totalLandingViews) > 0 ? `−${Math.round((1 - agg.totalAddToCart / (agg.totalViewContent || agg.totalLandingViews)) * 100)}%` : '—' },
                  { val: agg.totalInitCheckout, lbl: 'Reached checkout', cls: 'fd-amber', drop: agg.totalAddToCart > 0 ? `−${Math.round((1 - agg.totalInitCheckout / agg.totalAddToCart) * 100)}%` : '—' },
                  { val: agg.totalPurchases, lbl: 'Purchased', cls: 'fd-green', drop: agg.totalClicks > 0 ? `${((agg.totalPurchases / agg.totalClicks) * 100).toFixed(1)}%` : '—' },
                ];
                return steps.map((s, i) => (
                  <div className="funnel-step" key={i}>
                    {i > 0 && <div className="funnel-arrow">›</div>}
                    <div className="funnel-step-val" style={i === steps.length - 1 ? { color: '#15803D' } : undefined}>
                      {s.val.toLocaleString()}
                    </div>
                    <div className="funnel-step-lbl">{s.lbl}</div>
                    <div className={`funnel-drop ${s.cls}`}>{s.drop}</div>
                  </div>
                ));
              })()}
            </div>
          </div>

          {/* Important actions — always render the section so the user knows
              the system is monitoring, even when there's nothing to do. */}
          <div className="actions-section">
            <div className="actions-hd">
              <span className="actions-title">Important actions</span>
              {importantActions.length > 0 && <span className="actions-count">{importantActions.length}</span>}
            </div>
            <div className="action-cards">
              {importantActions.length === 0 ? (
                optimizationLoading || loading ? (
                  <>
                    {[0, 1, 2].map(i => (
                      <div key={i} className="sk-row">
                        <div className="sk sk-thumb-square" />
                        <div className="sk-col">
                          <div className="sk sk-line-l" style={{ width: `${60 + i * 5}%` }} />
                          <div className="sk sk-line" style={{ width: `${75 - i * 4}%` }} />
                        </div>
                        <div className="sk sk-pill" />
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="action-card priority-green">
                    <div className="action-icon green">✓</div>
                    <div className="action-info">
                      <div className="action-name">All clear — no urgent actions right now</div>
                      <div className="action-desc">Your account looks healthy. ROAS at <strong>{agg.roas.toFixed(1)}×</strong> across {agg.allAdSets.length} ad set{agg.allAdSets.length === 1 ? '' : 's'}. Check back after the next sync.</div>
                    </div>
                    <button type="button" className="action-btn" onClick={() => navigate('/your-ads')}>See ads →</button>
                  </div>
                )
              ) : (
                importantActions
                  .filter((a) => !dismissedActions.has(a.id))
                  .map((a, i) => {
                    const sev = severityOf(a);
                    const tone = TONE[sev];
                    const title = a.title || a.message || a.recommendation || a.type || 'Recommendation';
                    const detail = a.detail || a.description || a.reason || a.detected_value || '';
                    const entityId = a.related_entity_id;
                    const entityName = a.related_entity_name || a.entity_name || 'Ad set';
                    const isOpen = expandedAction === a.id;
                    const isConfirmed = confirmedActions[a.id];
                    const running = !!actionRunning[a.id];
                    const recType = (a.type || '').toLowerCase();
                    const isCreativeOnly = recType.includes('creative') || recType.includes('fatigue') || recType.includes('hook');

                    return (
                      <div key={a.id || i} className={`action-card ${tone.cardCls}`} style={{ display: 'block', padding: 0 }}>
                        <div
                          style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '13px 16px', cursor: 'pointer' }}
                          onClick={() => setExpandedAction(isOpen ? null : a.id)}
                        >
                          <div className={`action-icon ${tone.iconCls}`}>{tone.icon}</div>
                          <div className="action-info">
                            <div className="action-name">{String(title)}</div>
                            <div className="action-desc" dangerouslySetInnerHTML={{ __html: formatActionDesc(detail, a) }} />
                          </div>
                          <span style={{ fontSize: 11, color: '#BBB', transition: 'transform 0.18s', transform: isOpen ? 'rotate(180deg)' : 'rotate(0)', flexShrink: 0 }}>▾</span>
                        </div>

                        {isOpen && (
                          <div style={{ borderTop: '1px solid #F2F2F2', padding: '14px 16px', background: '#FAFAFA' }}>
                            {/* Info chips */}
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
                              {entityName && <DetailChip label="Entity" value={String(entityName)} />}
                              {a.detected_value !== undefined && <DetailChip label="Detected" value={String(a.detected_value)} />}
                              {a.benchmark_value !== undefined && <DetailChip label="Benchmark" value={String(a.benchmark_value)} />}
                              {a.confidence != null && <DetailChip label="Confidence" value={`${a.confidence}%`} />}
                              {a.estimated_savings > 0 && <DetailChip label="Could save" value={`$${Math.round(a.estimated_savings)}/day`} good />}
                              {a.estimated_revenue_increase > 0 && <DetailChip label="Could add" value={`$${Math.round(a.estimated_revenue_increase)}/day`} good />}
                              {a.priority && <DetailChip label="Priority" value={String(a.priority)} />}
                            </div>

                            {isConfirmed ? (
                              <div style={{ padding: '10px 14px', background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 9, fontSize: 12.5, fontWeight: 600, color: '#15803D' }}>
                                ✓ {isConfirmed} — change pushed to Meta.
                              </div>
                            ) : (
                              <>
                                <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#BBB', marginBottom: 8 }}>What do you want to do?</div>
                                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                  {/* Severity → action button mapping. Each runs against Meta. */}
                                  {(sev === 'critical' || sev === 'warning') && entityId && !isCreativeOnly && (
                                    <>
                                      <ChoiceBtn
                                        tone="dark"
                                        label="Pause this ad set"
                                        sub="Stop spending immediately. Reversible."
                                        eyebrow="Recommended"
                                        disabled={running}
                                        onClick={() => runAction('pause', entityId, a.id, `Paused ${entityName}`)}
                                      />
                                      <ChoiceBtn
                                        tone="amber"
                                        label="Cut budget in half"
                                        sub="Reduce daily spend while you investigate."
                                        eyebrow="Conservative"
                                        disabled={running}
                                        onClick={() => {
                                          const budget = guessHalfBudget(activeCampaigns, entityId);
                                          if (!budget) {
                                            setActionError({ message: 'Could not read this ad set\'s daily budget. Open it in Ads Manager to adjust.' });
                                            return;
                                          }
                                          runAction('budget', entityId, a.id, `Reduced ${entityName} budget by 50%`, { daily_budget: budget });
                                        }}
                                      />
                                      {/* Cost-efficiency / CPA-driven recs → switch to COST_CAP bid strategy
                                          with the campaign's current CPA as the target. Meta then optimizes
                                          to stay at or below that cost-per-result. */}
                                      {(recType.includes('cost') || recType.includes('efficiency') || recType.includes('cpa') || recType.includes('budget_waste')) && (
                                        <ChoiceBtn
                                          tone="amber"
                                          label="Switch to Cost Cap bid"
                                          sub={`Target $${Math.max(5, Math.round(agg.cpa || 30))} per purchase — Meta will throttle to stay below it.`}
                                          eyebrow="Auto-bid"
                                          disabled={running}
                                          onClick={() => {
                                            const targetDollars = Math.max(5, Math.round(agg.cpa || 30));
                                            runAction('set_bid_strategy', entityId, a.id, `Switched ${entityName} to Cost Cap @ $${targetDollars}`, {
                                              bid_strategy: 'COST_CAP',
                                              bid_amount: targetDollars * 100,
                                            });
                                          }}
                                        />
                                      )}
                                    </>
                                  )}

                                  {/* Creative fatigue / high frequency — let user cap impressions
                                      per viewer before reaching for pause. */}
                                  {isCreativeOnly && entityId && (
                                    <ChoiceBtn
                                      tone="dark"
                                      label="Cap to 2 views/week"
                                      sub="Stop showing the same ad to the same person more than twice every 7 days."
                                      eyebrow="Recommended"
                                      disabled={running}
                                      onClick={() => runAction('set_frequency_cap', entityId, a.id, `Frequency cap applied to ${entityName}`, {
                                        max_frequency: 2,
                                        interval_days: 7,
                                        event: 'IMPRESSIONS',
                                      })}
                                    />
                                  )}

                                  {sev === 'opportunity' && entityId && (
                                    <>
                                      <ChoiceBtn
                                        tone="green"
                                        label="Increase 40%"
                                        sub="Safe scale that won't reset learning."
                                        eyebrow="Recommended"
                                        disabled={running}
                                        onClick={() => {
                                          const budget = guessScaledBudget(activeCampaigns, entityId, 1.4);
                                          if (!budget) {
                                            setActionError({ message: 'Could not read this ad set\'s daily budget. Open it in Ads Manager to adjust.' });
                                            return;
                                          }
                                          runAction('budget', entityId, a.id, `Increased ${entityName} budget by 40%`, { daily_budget: budget });
                                        }}
                                      />
                                      <ChoiceBtn
                                        tone="amber"
                                        label="Double the budget"
                                        sub="Aggressive — higher upside, may impact delivery."
                                        eyebrow="Aggressive"
                                        disabled={running}
                                        onClick={() => {
                                          const budget = guessScaledBudget(activeCampaigns, entityId, 2.0);
                                          if (!budget) {
                                            setActionError({ message: 'Could not read this ad set\'s daily budget. Open it in Ads Manager to adjust.' });
                                            return;
                                          }
                                          runAction('budget', entityId, a.id, `Doubled ${entityName} budget`, { daily_budget: budget });
                                        }}
                                      />
                                      {/* Duplicate the winner so the user can iterate on a copy without
                                          disturbing the production ad set. */}
                                      <ChoiceBtn
                                        tone="light"
                                        label="Duplicate to test"
                                        sub="Creates a paused copy of this ad set. You'll edit & launch it from Ads Manager."
                                        eyebrow="Iterate"
                                        disabled={running}
                                        onClick={() => runAction('duplicate', entityId, a.id, `Duplicated ${entityName}`, {
                                          status_option: 'PAUSED',
                                          rename_suffix: ' (Scale test)',
                                        })}
                                      />
                                    </>
                                  )}

                                  {/* Archive is always available as a "permanent stop" alternative
                                      to pause. Different Meta state: archived adsets can't be re-activated. */}
                                  {entityId && (sev === 'critical' || sev === 'warning') && !isCreativeOnly && (
                                    <ChoiceBtn
                                      tone="light"
                                      label="Archive this ad set"
                                      sub="Permanent stop. Use when you're sure you won't relaunch this exact setup."
                                      eyebrow="Permanent"
                                      disabled={running}
                                      onClick={() => {
                                        if (!confirm(`Archive ${entityName}? This is permanent — archived ad sets can't be reactivated.`)) return;
                                        runAction('archive', entityId, a.id, `Archived ${entityName}`);
                                      }}
                                    />
                                  )}

                                  {/* Improving option — always available */}
                                  <ChoiceBtn
                                    tone="light"
                                    label={isCreativeOnly ? 'Clone the winning pattern' : 'Make an improved version'}
                                    sub={isCreativeOnly ? 'Open the Make More flow with the strongest ad as the source.' : 'Open the editor brief to generate a fresh creative angle.'}
                                    eyebrow="Improve"
                                    disabled={running}
                                    onClick={() => navigate('/make-more')}
                                  />

                                  <ChoiceBtn
                                    tone="light"
                                    label="Review in Ads Manager"
                                    sub={entityId ? 'Open the ad set on Meta to dig in yourself.' : 'Open this account on Meta.'}
                                    eyebrow="Manual"
                                    disabled={running}
                                    onClick={() => {
                                      const url = entityId
                                        ? `https://business.facebook.com/adsmanager/manage/adsets/edit?act=${getAdAccountIdHint(activeCampaigns) || ''}&selected_adset_ids=${entityId}`
                                        : 'https://business.facebook.com/adsmanager/';
                                      window.open(url, '_blank', 'noopener');
                                    }}
                                  />
                                </div>
                                {running && <div style={{ marginTop: 10, fontSize: 12, color: '#888' }}>Pushing change to Meta…</div>}
                              </>
                            )}

                            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #EEE', display: 'flex', gap: 12, fontSize: 11.5, color: '#AAA' }}>
                              <button
                                type="button"
                                onClick={() => setDismissedActions(prev => new Set([...prev, a.id]))}
                                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#AAA', padding: 0, fontFamily: 'inherit', fontSize: 11.5 }}
                              >
                                Dismiss this alert
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
              )}
            </div>

            {/* Meta error banner — surfaces ToS / permission blockers with a deep link */}
            {actionError && (
              <div style={{ marginTop: 10, padding: '12px 14px', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10, display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <div style={{ fontSize: 16 }}>⚠️</div>
                <div style={{ flex: 1, fontSize: 12.5, color: '#7F1D1D', lineHeight: 1.55 }}>
                  <div style={{ fontWeight: 700, marginBottom: 2 }}>Meta refused the change</div>
                  <div>{actionError.message}</div>
                  {actionError.link && (
                    <div style={{ marginTop: 6 }}>
                      <a href={actionError.link} target="_blank" rel="noopener noreferrer" style={{ color: '#DC2626', fontWeight: 600, textDecoration: 'underline' }}>
                        Open Meta to accept Custom Audience terms →
                      </a>
                    </div>
                  )}
                </div>
                <button type="button" onClick={() => setActionError(null)} style={{ background: 'transparent', border: 'none', color: '#7F1D1D', cursor: 'pointer', fontSize: 16, padding: 0 }}>✕</button>
              </div>
            )}
          </div>

          {/* Two col — losing / winning */}
          <div className="two-col">
            <div className="panel panel-lose">
              <div className="panel-hd">
                <span className="panel-title">Losing ads</span>
                <button type="button" className="panel-action" onClick={() => navigate('/your-ads')}>See all →</button>
              </div>
              {loading && losingAds.length === 0 ? (
                <>
                  {[0, 1].map(i => (
                    <div key={i} className="sk-row-inline">
                      <div className="sk sk-circle" style={{ width: 7, height: 7 }} />
                      <div className="sk sk-thumb-square" />
                      <div className="sk-col">
                        <div className="sk sk-line-l" style={{ width: `${55 + i * 6}%` }} />
                        <div className="sk sk-line" style={{ width: `${40 + i * 4}%` }} />
                      </div>
                      <div className="sk sk-line-xl" style={{ width: 40 }} />
                      <div className="sk sk-pill" style={{ width: 44 }} />
                    </div>
                  ))}
                </>
              ) : losingAds.length === 0 ? (
                <div style={{ padding: 18, fontSize: 12.5, color: '#999' }}>
                  {flatAds.length === 0
                    ? 'No ad data yet for this date range — pick a longer window or trigger a refresh.'
                    : 'No losing ads right now. Nice work — every ad is at or above 2× ROAS.'}
                </div>
              ) : losingAds.map(ad => {
                const adsetId = ad.adSetId;
                const actionKey = `ad-${ad.id}`;
                return (
                  <AdRowWithExpand
                    key={ad.id}
                    ad={ad}
                    variant="losing"
                    expanded={!!expanded[ad.id]}
                    onToggle={() => setExpanded(e => ({ ...e, [ad.id]: !e[ad.id] }))}
                    confirmed={confirmedActions[actionKey]}
                    running={!!actionRunning[actionKey]}
                    onPause={adsetId ? () => runAction('pause', adsetId, actionKey, `Paused ${ad.name}`) : undefined}
                    onFreqCap={adsetId ? () => runAction('set_frequency_cap', adsetId, actionKey, `Frequency cap on ${ad.name}`, { max_frequency: 2, interval_days: 7, event: 'IMPRESSIONS' }) : undefined}
                    onCostCap={adsetId ? () => {
                      const target = Math.max(5, Math.round(agg.cpa || 30));
                      runAction('set_bid_strategy', adsetId, actionKey, `${ad.name} → Cost Cap $${target}`, { bid_strategy: 'COST_CAP', bid_amount: target * 100 });
                    } : undefined}
                    onArchive={adsetId ? () => {
                      if (!confirm(`Archive ad set for "${ad.name}"? Permanent — archived ad sets can't be reactivated.`)) return;
                      runAction('archive', adsetId, actionKey, `Archived ${ad.name}`);
                    } : undefined}
                  />
                );
              })}
            </div>

            <div className="panel panel-win">
              <div className="panel-hd">
                <span className="panel-title">Winning ads</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {winningAds.length >= 3 && <span className="streak-badge">🔥 {winningAds.length}-win streak</span>}
                  <button type="button" className="panel-action" onClick={() => navigate('/make-more')}>Clone a winner →</button>
                </div>
              </div>
              {loading && winningAds.length === 0 ? (
                <>
                  {[0, 1, 2].map(i => (
                    <div key={i} className="sk-row-inline">
                      <div className="sk sk-circle" style={{ width: 7, height: 7 }} />
                      <div className="sk sk-thumb-square" />
                      <div className="sk-col">
                        <div className="sk sk-line-l" style={{ width: `${50 + i * 7}%` }} />
                        <div className="sk sk-line" style={{ width: `${35 + i * 5}%` }} />
                      </div>
                      <div className="sk sk-line-xl" style={{ width: 40 }} />
                      <div className="sk sk-pill" style={{ width: 50 }} />
                      <div className="sk sk-pill" style={{ width: 44 }} />
                    </div>
                  ))}
                </>
              ) : winningAds.length === 0 ? (
                <div style={{ padding: 18, fontSize: 12.5, color: '#999' }}>
                  {flatAds.length === 0
                    ? 'Nothing to score yet — your ads need a bit more delivery before a winner emerges.'
                    : 'No clear winners yet for this date range. Try a longer window.'}
                </div>
              ) : winningAds.map(ad => {
                const adsetId = ad.adSetId;
                const actionKey = `ad-${ad.id}`;
                return (
                  <AdRowWithExpand
                    key={ad.id}
                    ad={ad}
                    variant="winning"
                    expanded={!!expanded[ad.id]}
                    onToggle={() => setExpanded(e => ({ ...e, [ad.id]: !e[ad.id] }))}
                    onClone={() => navigate('/make-more')}
                    confirmed={confirmedActions[actionKey]}
                    running={!!actionRunning[actionKey]}
                    onScale={adsetId ? () => {
                      const budget = guessScaledBudget(activeCampaigns, adsetId, 1.4);
                      if (!budget) {
                        setActionError({ message: 'No daily budget found on this ad set — set one in Ads Manager first.' });
                        return;
                      }
                      runAction('budget', adsetId, actionKey, `Scaled ${ad.name} +40%`, { daily_budget: budget });
                    } : undefined}
                  />
                );
              })}
            </div>
          </div>

          {/* Audiences & demographics — collapsible, mirrors Section 5 of ActionCenter */}
          <div className="shopify-strip" style={{ marginBottom: 20 }}>
            <div className="shopify-strip-hd" onClick={() => setAudiencesOpen(o => !o)}>
              <div className="shopify-strip-left">
                <span className="shopify-badge" style={{ color: '#7C3AED', background: '#F5F3FF' }}>Audiences</span>
                <div className="ss-hd-stats">
                  <div className="ss-hd-item">
                    <div className="ss-hd-icon"><span style={{ fontSize: 14 }}>👥</span></div>
                    <span className="ss-hd-val">{audiences.length}</span>
                    <span className="ss-hd-lbl">Active audiences</span>
                  </div>
                  {audiences[0] && (
                    <div className="ss-hd-item">
                      <div className="ss-hd-icon green"><span style={{ fontSize: 14 }}>🏆</span></div>
                      <span className="ss-hd-val green">{audiences[0].roas > 0 ? `${audiences[0].roas.toFixed(1)}×` : `${audiences[0].ctr.toFixed(1)}% CTR`}</span>
                      <span className="ss-hd-lbl">Best — {audiences[0].name.slice(0, 18)}{audiences[0].name.length > 18 ? '…' : ''}</span>
                    </div>
                  )}
                  {breakdowns[0] && (
                    <div className="ss-hd-item">
                      <div className="ss-hd-icon"><span style={{ fontSize: 14 }}>🎯</span></div>
                      <span className="ss-hd-val">{breakdowns[0].label}</span>
                      <span className="ss-hd-lbl">Top demographic</span>
                    </div>
                  )}
                  <div className="ss-hd-item">
                    <div className="ss-hd-icon" style={{ color: '#16A34A' }}><span style={{ fontSize: 14 }}>📊</span></div>
                    <span className="ss-hd-val">{pixelQualityRows().length}</span>
                    <span className="ss-hd-lbl">Tracked events</span>
                  </div>
                </div>
              </div>
              <span className={`shopify-chevron${audiencesOpen ? ' open' : ''}`}>▾</span>
            </div>
            <div className={`shopify-strip-body${audiencesOpen ? ' open' : ''}`} style={{ gridTemplateColumns: '1fr 1fr 1fr', maxHeight: audiencesOpen ? 360 : 0, padding: audiencesOpen ? '12px 0' : 0 }}>
              {/* Who's buying — ad set audiences */}
              <div style={{ padding: '0 18px', borderRight: '1px solid #F4F4F4' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#888', marginBottom: 10, letterSpacing: '0.03em' }}>Who's buying</div>
                {audiences.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: '#AAA' }}>No audience data yet.</div>
                ) : audiences.slice(0, 5).map((aud, i) => {
                  const bar = hasAudRoas ? (aud.roas / maxAudRoas) * 100 : Math.min(100, (aud.spend / Math.max(...audiences.map(a => a.spend))) * 100);
                  const color = aud.roas >= 3 ? '#16A34A' : aud.roas >= 1.5 ? '#D97706' : aud.roas > 0 ? '#DC2626' : '#7C3AED';
                  return (
                    <div key={i} style={{ marginBottom: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 4 }}>
                        <span style={{ color: '#444', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, marginRight: 8 }}>{aud.name}</span>
                        <span style={{ color, fontWeight: 700, flexShrink: 0 }}>{aud.roas > 0 ? `${aud.roas.toFixed(1)}×` : `${aud.ctr.toFixed(1)}% CTR`}</span>
                      </div>
                      <div style={{ height: 3, background: '#F0F0F0', borderRadius: 2, overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${bar}%`, background: color, transition: 'width 0.7s ease' }} />
                      </div>
                      <div style={{ fontSize: 10.5, color: '#AAA', marginTop: 2 }}>
                        ${aud.spend.toFixed(0)} spent · freq {aud.freq.toFixed(1)}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Best-performing demographic groups */}
              <div style={{ padding: '0 18px', borderRight: '1px solid #F4F4F4' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#888', marginBottom: 10, letterSpacing: '0.03em' }}>Best demographics</div>
                {breakdowns.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: '#AAA' }}>No demographic data yet.</div>
                ) : breakdowns.map((bk, i) => {
                  const metric = hasBkRoas ? bk.roas : bk.ctr;
                  const max = hasBkRoas ? maxBkRoas : maxBkCtr;
                  const bar = max > 0 ? (metric / max) * 100 : 0;
                  const color = hasBkRoas
                    ? (bk.roas >= 3 ? '#16A34A' : bk.roas >= 1.5 ? '#D97706' : '#DC2626')
                    : (bk.ctr >= 3 ? '#16A34A' : bk.ctr >= 1.5 ? '#D97706' : '#DC2626');
                  return (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: i < breakdowns.length - 1 ? '1px solid #F4F4F4' : 'none' }}>
                      <div style={{ fontSize: 11, color: '#555', width: 70, flexShrink: 0 }}>{bk.label}</div>
                      <div style={{ flex: 1, height: 3, background: '#F0F0F0', borderRadius: 2, overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${bar}%`, background: color }} />
                      </div>
                      <div style={{ fontSize: 11.5, fontWeight: 700, color, width: 38, textAlign: 'right' }}>
                        {hasBkRoas ? `${bk.roas.toFixed(1)}×` : `${bk.ctr.toFixed(1)}%`}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pixel tracking events */}
              <div style={{ padding: '0 18px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#888', marginBottom: 10, letterSpacing: '0.03em' }}>Tracking quality</div>
                {pixelQualityRows().length === 0 ? (
                  <div style={{ fontSize: 11.5, color: '#AAA' }}>{pixelInfo ? 'No event stats yet.' : 'Connect a pixel to track events.'}</div>
                ) : pixelQualityRows().map((px, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: i < pixelQualityRows().length - 1 ? '1px solid #F4F4F4' : 'none' }}>
                    <div style={{ fontSize: 11, color: '#444', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{px.event}</div>
                    <div style={{ width: 50, height: 3, background: '#F0F0F0', borderRadius: 2, overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${px.score * 10}%`, background: px.score >= 7 ? '#16A34A' : px.score >= 5 ? '#D97706' : '#DC2626' }} />
                    </div>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: px.score >= 7 ? '#15803D' : px.score >= 5 ? '#D97706' : '#DC2626', width: 18, textAlign: 'right' }}>
                      {px.score}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT — AI panel */}
        <div className="today-right">
          <div className="ai-panel-hd">
            <div className="ai-badge">AI</div>
            <span className="ai-panel-title">ACES insight</span>
          </div>
          <div className="ai-messages" ref={aiMsgsRef}>
            {messages.length === 0 && (
              <div className="ai-msg">
                <div className="ai-msg-role">ACES</div>
                <div className="ai-msg-bubble">
                  {loading
                    ? 'Loading your account…'
                    : 'Pick a campaign and I\'ll explain what\'s working, what\'s not, and what to do next.'}
                </div>
              </div>
            )}
            {messages.map((m, i) =>
              m.thinking ? (
                <div key={i} className="ai-msg">
                  <div className="ai-msg-role">ACES</div>
                  <div className="ai-thinking">Checking your account…</div>
                </div>
              ) : m.role === 'user' ? (
                <div key={i} className="ai-msg user">
                  <div className="ai-msg-role user-role">You</div>
                  <div className="ai-msg-bubble user-bubble" dangerouslySetInnerHTML={{ __html: m.html }} />
                </div>
              ) : (
                <div key={i} className="ai-msg">
                  <div className="ai-msg-role">ACES</div>
                  <div className="ai-msg-bubble" dangerouslySetInnerHTML={{ __html: m.html }} />
                </div>
              )
            )}
          </div>
          <div className="ai-panel-bottom">
            <div className="ai-suggestions">
              {[
                'Which ad should I pause?',
                'Where am I wasting budget?',
                'Why did my ROAS drop?',
                'What should I test next?',
                'Best ad format right now?',
                'How do I lower cost per purchase?',
              ].map(s => (
                <div key={s} className="ai-suggestion" onClick={() => sendAI(s)}>{s}</div>
              ))}
            </div>
            <div className="ai-input-row">
              <input
                className="ai-input"
                type="text"
                placeholder="Ask anything about your ads…"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendAI(aiInput)}
              />
              <button type="button" className="ai-send" onClick={() => sendAI(aiInput)}>
                <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
                  <path d="M2 7.5H13M13 7.5L9 3.5M13 7.5L9 11.5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

/* ── Ad row with expand ───────────────────────────────────── */

const AdRowWithExpand: React.FC<{
  ad: ReturnType<typeof flattenAds>[number];
  variant: 'winning' | 'losing';
  expanded: boolean;
  onToggle: () => void;
  onClone?: () => void;
  onPause?: () => void;
  onScale?: () => void;
  onCostCap?: () => void;
  onFreqCap?: () => void;
  onArchive?: () => void;
  confirmed?: string;
  running?: boolean;
}> = ({ ad, variant, expanded, onToggle, onClone, onPause, onScale, onCostCap, onFreqCap, onArchive, confirmed, running }) => {
  const dotCls = variant === 'losing'
    ? (ad.status === 'kill' ? 'dot-red' : 'dot-amber')
    : 'dot-green';
  const roasCls = variant === 'losing'
    ? (ad.status === 'kill' ? 'val-red' : 'val-amber')
    : 'val-green';
  const why = variant === 'losing'
    ? buildLosingWhy(ad)
    : buildWinningWhy(ad);

  // Fatigue dots — visual 5-segment scale matching ActionCenter's design
  const fatigueLevel = Math.max(1, Math.min(5, Math.round(ad.freq)));
  const fatigueColor = fatigueLevel >= 4 ? '#DC2626' : fatigueLevel >= 2 ? '#D97706' : '#16A34A';

  return (
    <div className="ad-row-wrap">
      <div className="ad-row">
        <div className={`status-dot ${dotCls}`}></div>
        <div className="ad-thumb">{emojiForName(ad.name)}</div>
        <div className="ad-info">
          <div className="ad-name">{ad.name}</div>
          <div className="ad-meta">
            <span className="row-type-tag">AD</span>{' '}
            <span className="tip-wrap">
              {variant === 'winning' ? `Score ${ad.creativeScore}` : `Freq ${ad.freq.toFixed(1)}`}
              <button type="button" className="tip-icon">i</button>
              <span className="tip-box">
                {variant === 'winning'
                  ? <>Creative Score combines ROAS, hook rate, and fatigue. <em>80+ is excellent.</em></>
                  : <>Frequency = how many times the same person has seen this ad. Above 3.0 means people are tired of it.</>}
              </span>
            </span>{' '}
            {ad.hookRate != null && <>· Hook {Math.round(ad.hookRate)}% </>}
            · {variant === 'winning' ? `Freq ${ad.freq.toFixed(1)}` : `${ad.daysLive} day${ad.daysLive === 1 ? '' : 's'}`}
          </div>
        </div>
        {/* Fatigue dots — quick visual for the ad's frequency band */}
        <div style={{ display: 'flex', gap: 2, marginRight: 8 }}>
          {[1, 2, 3, 4, 5].map(n => (
            <div key={n} style={{ width: 6, height: 6, borderRadius: 2, background: n <= fatigueLevel ? fatigueColor : '#E8E8E8' }} />
          ))}
        </div>
        <div className="ad-stat" style={{ marginRight: 8 }}>
          <div className={`ad-stat-val ${roasCls}`}>{ad.roas.toFixed(1)}×</div>
          <div className="ad-stat-lbl">ROAS</div>
        </div>
        {variant === 'winning' && onClone && (
          <button type="button" className="clone-row-btn" onClick={onClone}>Clone</button>
        )}
        <button type="button" className={`see-more-btn${expanded ? ' open' : ''}`} onClick={onToggle}>
          {expanded ? 'Close' : 'Act'}
        </button>
      </div>
      {expanded && (
        <div className="ad-expand open">
          <div dangerouslySetInnerHTML={{ __html: why }} />
          {confirmed ? (
            <div style={{ marginTop: 10, padding: '8px 12px', background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, fontSize: 12, color: '#15803D', fontWeight: 600 }}>
              ✓ {confirmed} — change pushed to Meta.
            </div>
          ) : (
            <>
              <div style={{ marginTop: 12, fontSize: 10, fontWeight: 700, color: '#BBB', letterSpacing: '0.06em', textTransform: 'uppercase' }}>Quick actions</div>
              <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {variant === 'losing' && onPause && (
                  <button
                    type="button"
                    disabled={running}
                    onClick={onPause}
                    style={inlineBtn('#DC2626', '#fff', running)}
                  >
                    Pause ad set
                  </button>
                )}
                {variant === 'losing' && onFreqCap && (
                  <button
                    type="button"
                    disabled={running}
                    onClick={onFreqCap}
                    style={inlineBtn('#FEF3C7', '#92400E', running, '#FDE68A')}
                  >
                    Cap to 2 views/week
                  </button>
                )}
                {variant === 'losing' && onCostCap && (
                  <button
                    type="button"
                    disabled={running}
                    onClick={onCostCap}
                    style={inlineBtn('#FFFBEB', '#92400E', running, '#FDE68A')}
                  >
                    Switch to Cost Cap
                  </button>
                )}
                {variant === 'losing' && onArchive && (
                  <button
                    type="button"
                    disabled={running}
                    onClick={onArchive}
                    style={inlineBtn('#fff', '#111', running, '#E8E8E8')}
                  >
                    Archive (permanent)
                  </button>
                )}
                {variant === 'winning' && onScale && (
                  <button
                    type="button"
                    disabled={running}
                    onClick={onScale}
                    style={inlineBtn('#F0FDF4', '#15803D', running, '#BBF7D0')}
                  >
                    Increase 40%
                  </button>
                )}
                {variant === 'winning' && onClone && (
                  <button
                    type="button"
                    disabled={running}
                    onClick={onClone}
                    style={inlineBtn('#111', '#fff', running)}
                  >
                    Clone to a new variant
                  </button>
                )}
              </div>
              {running && <div style={{ marginTop: 8, fontSize: 11.5, color: '#888' }}>Pushing to Meta…</div>}
            </>
          )}
        </div>
      )}
    </div>
  );
};

function inlineBtn(bg: string, fg: string, disabled?: boolean, border?: string): React.CSSProperties {
  return {
    fontSize: 11.5,
    fontWeight: 600,
    padding: '6px 12px',
    background: bg,
    color: fg,
    border: `1px solid ${border || bg}`,
    borderRadius: 7,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
    fontFamily: 'inherit',
    transition: 'transform 0.13s, box-shadow 0.13s',
    whiteSpace: 'nowrap',
  };
}

/* ── helpers ─────────────────────────────────────────────── */

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

function labelForPreset(p: DatePreset): string {
  switch (p) {
    case 'today': return 'day';
    case 'yesterday': return 'day';
    case 'last_7d': return '7 days';
    case 'last_30d': return '30 days';
    case 'this_month': return 'month';
  }
}

function labelShort(p: DatePreset): string {
  switch (p) {
    case 'today': return 'today';
    case 'yesterday': return 'yesterday';
    case 'last_7d': return 'last 7 days';
    case 'last_30d': return 'last 30 days';
    case 'this_month': return 'this month';
  }
}

function formatActionDesc(detail: any, a: any): string {
  const parts: string[] = [];
  if (a.detected_value) parts.push(`<strong>${escapeHtml(String(a.detected_value))}</strong>`);
  if (a.estimated_savings && a.estimated_savings > 0) parts.push(`Could save <strong>$${Math.round(a.estimated_savings)}/day</strong>`);
  if (a.estimated_revenue_increase && a.estimated_revenue_increase > 0) parts.push(`Could add <strong>$${Math.round(a.estimated_revenue_increase)}/day</strong>`);
  if (detail && typeof detail === 'string') parts.unshift(escapeHtml(detail.slice(0, 200)));
  return parts.join('. ') || 'Review this opportunity in the detailed view.';
}

function buildLosingWhy(ad: ReturnType<typeof flattenAds>[number]): string {
  if (ad.status === 'kill') {
    return `<strong>Why it's losing:</strong> Frequency ${ad.freq.toFixed(1)} — your audience has seen this ad too many times and stopped responding. ROAS at ${ad.roas.toFixed(1)}×. At <strong>$${ad.cpa.toFixed(2)} per purchase</strong>, every day it runs costs you money. Pause now and move the budget to your top reel.`;
  }
  return `<strong>Why it's fading:</strong> Frequency at ${ad.freq.toFixed(1)} and ROAS down to ${ad.roas.toFixed(1)}×. Days live: ${ad.daysLive}. Refresh the creative with a faster open before it falls below break-even.`;
}

function buildWinningWhy(ad: ReturnType<typeof flattenAds>[number]): string {
  const hook = ad.hookRate != null ? `Hook rate ${ad.hookRate.toFixed(0)}%. ` : '';
  const headroom = ad.freq < 2 ? 'Low frequency (' + ad.freq.toFixed(1) + ') means the audience is still fresh.' : 'Frequency at ' + ad.freq.toFixed(1) + '.';
  return `<strong>Why it's winning:</strong> ${hook}${headroom} At <strong>$${ad.cpa > 0 ? ad.cpa.toFixed(2) : '—'} per purchase</strong> and ${ad.roas.toFixed(1)}× ROAS, this has room to scale.`;
}

/** Keyword matcher for the curated suggestion chips. Returns null when the
 *  question doesn't match a known pattern — the caller then routes the
 *  prompt to the LLM endpoint instead of falling back to a generic stub. */
function answerForIfKnown(text: string, ctx: { agg: any; recommendations: any[]; winningAds: any[]; losingAds: any[] }): string | null {
  const q = text.toLowerCase();
  const { agg, winningAds, losingAds } = ctx;
  const losing = losingAds[0];
  const winning = winningAds[0];

  // Map matches the curated suggestion chips exactly so they answer
  // instantly. Anything else returns null → goes to Claude.
  if (q.includes('which ad') && q.includes('pause')) {
    if (losing && losing.roas < 1.8) {
      return `Pause <strong>${escapeHtml(losing.name)}</strong>. Frequency ${losing.freq.toFixed(1)}, ROAS ${losing.roas.toFixed(1)}×, $${losing.cpa.toFixed(2)} per purchase. Every day it runs costs about <strong>$${Math.round(losing.spend / Math.max(losing.daysLive, 1))} in wasted spend</strong>. Shift that budget to ${winning ? escapeHtml(winning.name) : 'your top reel'}.`;
    }
    return 'No ad is below the pause threshold right now. Keep monitoring frequency on anything past 7 days.';
  }
  if (q.includes('wasting') && q.includes('budget')) {
    const wasted = losingAds.reduce((s, a) => s + a.spend, 0);
    return wasted > 0
      ? `<strong>${fmtMoney(wasted)}</strong> is going to ads with weak returns — about <strong>${Math.round((wasted / Math.max(agg.totalSpend, 1)) * 100)}% of your total spend</strong> at below-average ROAS. Pause or refresh those creatives.`
      : 'Nothing meaningfully wasted right now. Your spend is going to ads with acceptable returns.';
  }
  if (q.includes('roas') && (q.includes('drop') || q.includes('lower'))) {
    return losing
      ? `The drag is on <strong>${escapeHtml(losing.name)}</strong> — frequency ${losing.freq.toFixed(1)} means the audience has already seen the ad. CTR and ROAS follow when frequency runs hot. Fix is a fresh creative, not a budget change.`
      : `Your account ROAS is ${agg.roas.toFixed(1)}×. Without a clear loser, the lever is testing new creative angles rather than re-allocating budget.`;
  }
  if (q.includes('test next')) {
    return winning
      ? `Your <strong>${escapeHtml(winning.name)}</strong> pattern is working at ${winning.roas.toFixed(1)}× ROAS. Test a variation using a different angle with the same structure — highest-probability next winner based on what's already converting.`
      : 'Without an established winner yet, test 3 different hook formats (problem-first, social proof, founder POV) at small budget and let the data pick.';
  }
  if (q.includes('best ad format')) {
    return winning
      ? `<strong>${escapeHtml(winning.name)}</strong> is your top performer at ${winning.roas.toFixed(1)}× ROAS — that format is outperforming everything else right now. Lean in.`
      : 'Try short-form video under 30 seconds — that format is leading across most accounts in the platform.';
  }
  if ((q.includes('lower') || q.includes('reduce')) && (q.includes('cost per') || q.includes('cpa'))) {
    const moves: string[] = [];
    if (losing) moves.push(`<strong>(1)</strong> Pause ${escapeHtml(losing.name)} ($${losing.cpa.toFixed(2)}/purchase) and reallocate`);
    if (winning) moves.push(`<strong>(${moves.length + 1})</strong> Increase budget on ${escapeHtml(winning.name)} — $${winning.cpa.toFixed(2)}/purchase with low fatigue`);
    if (moves.length === 0) return 'CPA is healthy right now. Focus on growing top-of-funnel reach rather than cutting costs.';
    return moves.join('. ') + `. Together these should bring your blended CPA closer to your top performer's ${winning ? '$' + winning.cpa.toFixed(2) : 'best level'}.`;
  }
  return null;
}

/** Build the JSON context payload sent to /api/ai-chat/ask so Claude can
 *  ground its reply in the same data the user is looking at. */
function buildChatContext(args: { agg: any; recommendations: any[]; winningAds: any[]; losingAds: any[]; datePreset: DatePreset; agentName?: string }) {
  const { agg, recommendations, winningAds, losingAds, datePreset, agentName } = args;
  return {
    date_range: datePreset,
    account: { name: agentName, ad_set_count: agg.allAdSets.length },
    totals: {
      spend: agg.totalSpend,
      revenue: agg.totalRevenue,
      roas: agg.roas,
      cpa: agg.cpa,
      purchases: agg.totalPurchases,
      impressions: agg.totalImpressions,
      clicks: agg.totalClicks,
      weighted_frequency: agg.weightedFreq,
    },
    top_winners: winningAds.slice(0, 5).map((a: any) => ({
      name: a.name, roas: a.roas, cpa: a.cpa, freq: a.freq, spend: a.spend,
    })),
    top_losers: losingAds.slice(0, 5).map((a: any) => ({
      name: a.name, roas: a.roas, cpa: a.cpa, freq: a.freq, spend: a.spend,
    })),
    recommendations: recommendations.slice(0, 6).map((r: any) => ({
      title: r.title || r.message || r.recommendation || r.type,
      priority: r.priority,
      type: r.type,
    })),
  };
}

/* ── Inline sparkline (matches ActionCenter's shape but scoped to simple-mode tokens) ─ */
const SimpleSpark: React.FC<{ data: number[]; color: string; fill?: string; width?: number; height?: number }> = ({ data, color, fill, width = 110, height = 22 }) => {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - ((v - min) / range) * (height - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ overflow: 'visible', display: 'block' }}>
      {fill && (
        <path d={`M${points.join(' L')} L${width},${height} L0,${height}Z`} fill={fill} />
      )}
      <polyline points={points.join(' ')} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

/* ── Action card helpers ────────────────────────────────────── */

type ActionSeverity = 'critical' | 'warning' | 'opportunity' | 'info';

function severityOf(a: any): ActionSeverity {
  const p = (a.priority || '').toUpperCase();
  if (p === 'CRITICAL') return 'critical';
  if (a.type === 'scaling_opportunity' || p === 'OPPORTUNITY') return 'opportunity';
  if (p === 'HIGH') return 'warning';
  return 'info';
}

const TONE: Record<ActionSeverity, { cardCls: string; iconCls: string; icon: string }> = {
  critical:    { cardCls: 'priority-red',   iconCls: 'red',   icon: '🔴' },
  warning:     { cardCls: 'priority-amber', iconCls: 'amber', icon: '🌅' },
  opportunity: { cardCls: 'priority-green', iconCls: 'green', icon: '✨' },
  info:        { cardCls: 'priority-amber', iconCls: 'amber', icon: '💡' },
};

const DetailChip: React.FC<{ label: string; value: string; good?: boolean }> = ({ label, value, good }) => (
  <div style={{
    fontSize: 11.5,
    padding: '4px 9px',
    background: good ? '#F0FDF4' : '#fff',
    border: `1px solid ${good ? '#BBF7D0' : '#EBEBEB'}`,
    borderRadius: 7,
    color: '#666',
  }}>
    {label} <strong style={{ color: good ? '#15803D' : '#111', fontWeight: 600 }}>{value}</strong>
  </div>
);

const ChoiceBtn: React.FC<{
  tone: 'dark' | 'green' | 'amber' | 'light';
  label: string;
  sub: string;
  eyebrow: string;
  disabled?: boolean;
  onClick: () => void;
}> = ({ tone, label, sub, eyebrow, disabled, onClick }) => {
  const palette = {
    dark:  { bg: '#111', fg: '#fff', subFg: 'rgba(255,255,255,0.55)', border: '#111', eyeFg: 'rgba(255,255,255,0.55)' },
    green: { bg: '#F0FDF4', fg: '#15803D', subFg: '#4D7C5C', border: '#BBF7D0', eyeFg: '#16A34A' },
    amber: { bg: '#FFFBEB', fg: '#92400E', subFg: '#A1843A', border: '#FDE68A', eyeFg: '#D97706' },
    light: { bg: '#fff', fg: '#111', subFg: '#888', border: '#E8E8E8', eyeFg: '#AAA' },
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        display: 'flex', flexDirection: 'column', textAlign: 'left',
        padding: '12px 14px',
        background: palette.bg, color: palette.fg,
        border: `1.5px solid ${palette.border}`,
        borderRadius: 10,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        minWidth: 175, maxWidth: 235,
        fontFamily: 'inherit',
        transition: 'transform 0.13s, box-shadow 0.13s',
      }}
      onMouseEnter={(e) => { if (!disabled) (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)'; }}
      onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(0)'; }}
    >
      <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: palette.eyeFg, marginBottom: 5 }}>{eyebrow}</div>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 3, lineHeight: 1.25 }}>{label}</div>
      <div style={{ fontSize: 11.5, lineHeight: 1.4, color: palette.subFg }}>{sub}</div>
    </button>
  );
};

/** Walk the cached campaigns to find this ad set's daily budget in cents,
 *  then return half (rounded to the nearest dollar). */
function guessHalfBudget(campaigns: any[], adsetId: string): number | null {
  for (const c of campaigns) {
    for (const as of (c.ad_sets || [])) {
      if (as.id === adsetId) {
        const raw = parseFloat(String(as.daily_budget || '0'));
        if (raw <= 0) return null;
        return Math.max(100, Math.round(raw * 0.5)); // Meta requires min $1.00/day
      }
    }
  }
  return null;
}

function guessScaledBudget(campaigns: any[], adsetId: string, multiplier: number): number | null {
  for (const c of campaigns) {
    for (const as of (c.ad_sets || [])) {
      if (as.id === adsetId) {
        const raw = parseFloat(String(as.daily_budget || '0'));
        if (raw <= 0) return null;
        return Math.round(raw * multiplier);
      }
    }
  }
  return null;
}

/** Pull the ad account ID from any ad set's identifiers so we can deep-link
 *  to the right Ads Manager workspace. Falls back to '' if we can't find one. */
function getAdAccountIdHint(campaigns: any[]): string {
  for (const c of campaigns) {
    if (c.ad_account_id) return String(c.ad_account_id).replace('act_', '');
  }
  return '';
}

/** Trust the small HTML subset the prompt asks Claude for (<strong>, <em>).
 *  Strip everything else defensively so a tagging mishap can't inject script. */
function sanitizeAnswerHTML(raw: string): string {
  // Escape the whole string, then re-allow <strong>, <em>, and <br>.
  const escaped = escapeHtml(raw);
  return escaped
    .replace(/&lt;(\/?)(strong|em|br)\s*\/?&gt;/g, '<$1$2>')
    .replace(/\n\n+/g, '<br/><br/>')
    .replace(/\n/g, ' ');
}

export default SimpleToday;
