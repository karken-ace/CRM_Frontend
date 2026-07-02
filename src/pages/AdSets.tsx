import React, { useState, useEffect } from 'react';
import { apiService } from '../services/api';
import { MetaCampaign } from '../types';
import { useAgent } from '../contexts/AgentContext';
import { useDateRange } from '../contexts/DateRangeContext';
import CampaignRules from '../components/CampaignRules';
import AIRuleChatbot from '../components/AIRuleChatbot';
import { showToast } from '../components/Toast';
import { Skeleton, ListRowSkeleton, repeat } from '../components/Skeleton';
import ErrorBanner from '../components/ErrorBanner';
import { useCampaigns, queryKeys } from '../hooks/queries';
import { useQueryClient } from '@tanstack/react-query';

/* ─── Helpers ────────────────────────────────────────────────────────────── */

function getActionValue(actions: any[], types: string[]): number {
  if (!actions || !Array.isArray(actions)) return 0;
  for (const t of types) {
    const found = actions.find((a: any) => a.action_type === t);
    if (found) return parseFloat(found.value) || 0;
  }
  return 0;
}

function getResults(m: any): string {
  if (!m) return '—';
  const v = getActionValue(m.actions, ['purchase', 'omni_purchase', 'lead', 'offsite_conversion.fb_pixel_purchase', 'link_click']);
  return v > 0 ? v.toLocaleString() : '—';
}

function getCostPerResult(m: any): string {
  if (!m) return '—';
  const spend = parseFloat(m.spend || '0');
  const results = getActionValue(m.actions, ['purchase', 'omni_purchase', 'lead', 'offsite_conversion.fb_pixel_purchase', 'link_click']);
  if (results === 0 || spend === 0) return '—';
  return `$${(spend / results).toFixed(2)}`;
}

/* ─── Component ──────────────────────────────────────────────────────────── */

const AdSets: React.FC = () => {
  const { selectedAgent } = useAgent();
  const { datePreset } = useDateRange();
  const queryClient = useQueryClient();

  // Shared cache — same hook is used by Action Center, Campaigns, Ads,
  // Top Creatives. One fetch per session per (agent, datePreset).
  const campaignsQuery = useCampaigns(selectedAgent?.id, datePreset);
  const campaigns = (campaignsQuery.data || []) as MetaCampaign[];
  const loading = campaignsQuery.isLoading;

  const [campaignFilter, setCampaignFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [updatingAdSets, setUpdatingAdSets] = useState<Set<string>>(new Set());
  const [showChatbot, setShowChatbot] = useState(false);
  const [chatbotCampaign, setChatbotCampaign] = useState<any>(null);
  const [rulesRefreshToken, setRulesRefreshToken] = useState(0);

  // Patch the shared cache when an ad set mutates so every page that reads
  // useCampaigns reflects the new status without a refetch.
  const patchCampaignsCache = (updater: (prev: any[]) => any[]) => {
    if (!selectedAgent?.id) return;
    queryClient.setQueryData(queryKeys.campaigns(selectedAgent.id, datePreset), (prev: any) => {
      // The query's cached data is the campaigns array directly.
      const arr = Array.isArray(prev) ? prev : [];
      return updater(arr);
    });
  };

  const allAdSets = campaigns.flatMap(c =>
    (c.ad_sets || []).map((as: any) => ({ ...as, campaignName: c.name, campaignId: c.id }))
  );

  const filtered = allAdSets.filter(as => {
    if (campaignFilter !== 'all' && as.campaignId !== campaignFilter) return false;
    if (search && !as.name.toLowerCase().includes(search.toLowerCase()) && !as.campaignName.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  // Optimistic toggle: flip the cache first so the UI updates instantly,
  // then fire the mutation. If Meta rejects, roll back the cache and toast.
  // Per Q1 (a) of the Layer 3 plan: optimistic UI > confirmed UI for this app.
  const handleStatusToggle = async (adSet: any) => {
    if (!selectedAgent || updatingAdSets.has(adSet.id)) return;
    const prevStatus = adSet.status;
    const prevEffective = adSet.effective_status;
    const newStatus = prevStatus === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    setUpdatingAdSets(prev => new Set([...prev, adSet.id]));

    // 1. Optimistic write — UI flips immediately.
    patchCampaignsCache(prev => prev.map((c: any) => ({
      ...c,
      ad_sets: (c.ad_sets || []).map((as: any) => as.id === adSet.id
        ? { ...as, status: newStatus, effective_status: newStatus }
        : as),
    })));

    // 2. Send to Meta. On failure, roll back to the previous status.
    try {
      await apiService.updateAdSetStatus(selectedAgent.id, adSet.id, newStatus);
      showToast(`${adSet.name} ${newStatus === 'ACTIVE' ? 'activated' : 'paused'}`, 'success');
    } catch {
      patchCampaignsCache(prev => prev.map((c: any) => ({
        ...c,
        ad_sets: (c.ad_sets || []).map((as: any) => as.id === adSet.id
          ? { ...as, status: prevStatus, effective_status: prevEffective }
          : as),
      })));
      showToast('Failed to update status — reverted', 'error');
    } finally {
      setUpdatingAdSets(prev => { const s = new Set(prev); s.delete(adSet.id); return s; });
    }
  };

  const openChatbot = () => {
    const c = campaignFilter !== 'all' ? campaigns.find(c => c.id === campaignFilter) : campaigns[0];
    if (c) { setChatbotCampaign(c); setShowChatbot(true); }
  };

  if (loading) {
    return (
      <div>
        <div className="flex items-center gap-3 mb-5">
          <Skeleton width={280} height={38} rounded="10px" />
          <Skeleton width={180} height={38} rounded="10px" />
          <Skeleton width={120} height={38} rounded="10px" />
        </div>
        <div className="flex flex-col gap-[10px]">
          {repeat(6, i => <ListRowSkeleton key={i} />)}
        </div>
      </div>
    );
  }

  return (
    <div className={showChatbot ? 'pr-96' : ''}>
      {campaignsQuery.isError && (
        <ErrorBanner
          message="Couldn't load ad sets. Check that the agent is online or try Refresh."
          onRetry={() => campaignsQuery.refetch()}
        />
      )}
      {/* Toolbar */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="flex items-center gap-2 py-[9px] px-[14px] bg-white border border-[#E8E7E3] rounded-[10px] flex-1 max-w-[280px]">
          <span className="text-[#AEADA8]">🔍</span>
          <input type="text" placeholder="Search ad sets…" value={search} onChange={e => setSearch(e.target.value)}
            className="border-none outline-none text-[13.5px] text-[#111110] bg-transparent w-full placeholder:text-[#AEADA8]" />
        </div>
        <select value={campaignFilter} onChange={e => setCampaignFilter(e.target.value)}
          className="py-[7px] px-[14px] bg-white border border-[#E8E7E3] rounded-[9px] text-[13px] text-[#6B6A66] cursor-pointer outline-none max-w-[220px]">
          <option value="all">All Campaigns</option>
          {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button onClick={openChatbot}
          className="ml-auto py-[9px] px-4 rounded-[10px] text-[13px] font-semibold cursor-pointer border-none text-white transition-opacity hover:opacity-[0.85]"
          style={{ background: 'linear-gradient(135deg, #7C3AED, #6D28D9)' }}>
          ✦ Create Rule with AI
        </button>
        <div className="text-[13px] text-[#AEADA8]">{filtered.length} ad set{filtered.length !== 1 ? 's' : ''}</div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden mb-6">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[#E8E7E3]">
                {['Ad Set', 'Campaign', 'Status', 'Budget', 'Results', 'Impressions', 'Cost/Result', 'Amount Spent'].map(h => (
                  <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.07em] text-[#AEADA8] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={8} className="px-5 py-12 text-center text-[#AEADA8] text-[13px]">No ad sets found</td></tr>
              ) : filtered.map(as => {
                const m = as.performance_metrics;
                const isUpdating = updatingAdSets.has(as.id);
                const isActive = as.status === 'ACTIVE';
                const budget = as.daily_budget ? `$${(parseFloat(String(as.daily_budget)) > 1000 ? parseFloat(String(as.daily_budget)) / 100 : parseFloat(String(as.daily_budget))).toFixed(0)}/day` : '—';
                return (
                  <tr key={as.id} className="border-b border-[#E8E7E3] hover:bg-[#FAFAF9] transition-colors">
                    <td className="px-5 py-[14px]">
                      <div className="text-[13.5px] font-semibold text-[#111110]">{as.name}</div>
                      <div className="text-[11.5px] text-[#AEADA8] mt-[2px]">{as.optimization_goal || '—'}</div>
                    </td>
                    <td className="px-5 py-[14px] text-[12px] text-[#6B6A66] max-w-[140px] truncate">{as.campaignName}</td>
                    <td className="px-5 py-[14px]">
                      <button onClick={() => handleStatusToggle(as)} disabled={isUpdating}
                        className={`relative w-[42px] h-[22px] rounded-full transition-colors cursor-pointer border-none ${isActive ? 'bg-[#16A34A]' : 'bg-[#D4D3CE]'} ${isUpdating ? 'opacity-50' : ''}`}>
                        <span className={`absolute top-[2px] w-[18px] h-[18px] rounded-full bg-white shadow-sm transition-transform ${isActive ? 'left-[22px]' : 'left-[2px]'}`} />
                      </button>
                    </td>
                    <td className="px-5 py-[14px] text-[13px] font-medium">{budget}</td>
                    <td className="px-5 py-[14px] text-[13.5px] font-semibold">{getResults(m)}</td>
                    <td className="px-5 py-[14px] text-[13px] text-[#6B6A66]">{m?.impressions ? parseInt(m.impressions).toLocaleString() : '—'}</td>
                    <td className="px-5 py-[14px] text-[13.5px] font-semibold">{getCostPerResult(m)}</td>
                    <td className="px-5 py-[14px] text-[13.5px] font-semibold">{m?.spend ? `$${parseFloat(m.spend).toFixed(2)}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rules Section */}
      <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#AEADA8] mb-3 mt-8">Automation Rules</div>
      <div className="card p-5">
        {selectedAgent && <CampaignRules agentId={selectedAgent.id} campaigns={campaigns} refreshToken={rulesRefreshToken} />}
      </div>

      {/* AI Rule Chatbot */}
      {showChatbot && chatbotCampaign && selectedAgent && (
        <AIRuleChatbot isOpen={showChatbot} onClose={() => setShowChatbot(false)} agentId={selectedAgent.id}
          campaignId={chatbotCampaign.id} campaignName={chatbotCampaign.name} onRuleCreated={() => setRulesRefreshToken(t => t + 1)} />
      )}
    </div>
  );
};

export default AdSets;
