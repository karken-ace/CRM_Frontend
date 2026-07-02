import React, { useState, useEffect } from 'react';
import { apiService } from '../services/api';
import { MetaCampaign } from '../types';
import { useAgent } from '../contexts/AgentContext';
import { useDateRange } from '../contexts/DateRangeContext';
import CampaignHealthDashboard from '../components/CampaignHealthDashboard';
import OptimizationInsightsDashboard from '../components/OptimizationInsightsDashboard';
import AIRuleChatbot from '../components/AIRuleChatbot';

const Performance: React.FC = () => {
  const { selectedAgent } = useAgent();
  const { datePreset } = useDateRange();
  const [campaigns, setCampaigns] = useState<MetaCampaign[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState<MetaCampaign | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'health' | 'optimization'>('health');
  const [showChatbot, setShowChatbot] = useState(false);

  useEffect(() => {
    if (!selectedAgent) { setLoading(false); return; }
    setLoading(true);
    apiService.getHierarchicalCampaigns(selectedAgent.id, datePreset)
      .then(res => {
        const list = res.data?.data?.campaigns || res.data?.campaigns || [];
        setCampaigns(list);
        const active = list.find((c: any) => c.effective_status === 'ACTIVE' || c.status === 'ACTIVE') || list[0];
        if (active) setSelectedCampaign(active);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [selectedAgent, datePreset]);

  if (loading) {
    return <div className="flex justify-center items-center min-h-[300px]"><div className="w-8 h-8 rounded-full border-2 border-[#111110] border-t-transparent animate-spin" /></div>;
  }

  return (
    <div className={showChatbot ? 'pr-96' : ''}>
      {/* Campaign selector */}
      {campaigns.length > 0 && (
        <div className="flex items-center gap-2 mb-5 flex-wrap">
          {campaigns.map(c => (
            <button
              key={c.id}
              onClick={() => setSelectedCampaign(c)}
              className={`py-[7px] px-[14px] rounded-[9px] text-[13px] font-medium cursor-pointer border transition-all ${
                selectedCampaign?.id === c.id
                  ? 'bg-[#111110] text-white border-[#111110]'
                  : 'bg-white text-[#6B6A66] border-[#E8E7E3] hover:border-[#D4D3CE]'
              }`}
            >
              {c.name}
            </button>
          ))}
          <button
            onClick={() => setShowChatbot(true)}
            className="ml-auto py-[9px] px-4 rounded-[10px] text-[13px] font-semibold cursor-pointer border-none text-white transition-opacity hover:opacity-[0.85]"
            style={{ background: 'linear-gradient(135deg, #7C3AED, #6D28D9)' }}
          >
            ✦ Create Rule with AI
          </button>
        </div>
      )}

      {/* Tabs */}
      {selectedCampaign && (
        <>
          <div className="flex gap-1 bg-white border border-[#E8E7E3] rounded-[10px] p-[3px] mb-5 w-fit">
            <button
              onClick={() => setActiveTab('health')}
              className={`px-[14px] py-[6px] rounded-[7px] text-[13px] font-medium cursor-pointer border-none transition-all ${
                activeTab === 'health' ? 'bg-[#111110] text-white' : 'bg-transparent text-[#6B6A66]'
              }`}
            >
              📊 Campaign Health
            </button>
            <button
              onClick={() => setActiveTab('optimization')}
              className={`px-[14px] py-[6px] rounded-[7px] text-[13px] font-medium cursor-pointer border-none transition-all ${
                activeTab === 'optimization' ? 'bg-[#111110] text-white' : 'bg-transparent text-[#6B6A66]'
              }`}
            >
              🎯 AI Insights
            </button>
          </div>

          {activeTab === 'health' && selectedAgent && (
            <CampaignHealthDashboard
              agentId={selectedAgent.id}
              campaignId={selectedCampaign.id}
              campaignName={selectedCampaign.name}
            />
          )}

          {activeTab === 'optimization' && selectedAgent && (
            <OptimizationInsightsDashboard
              agentId={selectedAgent.id}
              campaignId={selectedCampaign.id}
              campaignName={selectedCampaign.name}
            />
          )}
        </>
      )}

      {!selectedCampaign && campaigns.length === 0 && (
        <div className="card p-12 text-center text-[#AEADA8]">No campaigns found. Connect your Meta account to get started.</div>
      )}

      {/* AI Rule Chatbot */}
      {showChatbot && selectedCampaign && selectedAgent && (
        <AIRuleChatbot
          isOpen={showChatbot}
          onClose={() => setShowChatbot(false)}
          agentId={selectedAgent.id}
          campaignId={selectedCampaign.id}
          campaignName={selectedCampaign.name}
        />
      )}
    </div>
  );
};

export default Performance;
