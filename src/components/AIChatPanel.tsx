import React, { useState, useRef, useEffect } from 'react';
import { apiService } from '../services/api';

interface AIChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  agentId: string;
}

interface Message {
  id: string;
  role: 'user' | 'ai';
  content: string;
  timestamp: Date;
}

const suggestedPrompts = [
  'Why is my CPA going up?',
  'Which ad set should I scale first?',
  'Why is my checkout drop-off so high?',
  'Give me a morning briefing',
];

const AIChatPanel: React.FC<AIChatPanelProps> = ({ isOpen, onClose, agentId }) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [campaignId, setCampaignId] = useState<string>('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Fetch campaigns to get a valid campaignId for analysis
  useEffect(() => {
    if (isOpen && agentId && !campaignId) {
      apiService.getHierarchicalCampaigns(agentId, 'last_7d')
        .then(res => {
          const campaigns = res.data?.data?.campaigns || res.data?.campaigns || [];
          const active = campaigns.find((c: any) => c.effective_status === 'ACTIVE' || c.status === 'ACTIVE') || campaigns[0];
          if (active) setCampaignId(active.id);
        })
        .catch(() => { /* silently fail — will show message */ });
    }
  }, [isOpen, agentId]);

  useEffect(() => {
    if (isOpen && messages.length === 0) {
      setTimeout(() => {
        setMessages([{
          id: '1',
          role: 'ai',
          content: "Hey! I have full visibility into your ad account. I can help you analyze performance, identify waste, and find scaling opportunities.\n\nWhat do you want to dig into?",
          timestamp: new Date(),
        }]);
      }, 300);
    }
  }, [isOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = async (text?: string) => {
    const msgText = text || input.trim();
    if (!msgText || loading) return;

    setInput('');
    setShowSuggestions(false);

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: msgText,
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, userMsg]);
    setLoading(true);

    try {
      if (agentId && campaignId) {
        const res = await apiService.runOptimizationAnalysis(agentId, campaignId, ['all'], false);
        const data = res.data;
        const recs = data?.recommendations || data?.results?.recommendations || [];
        const summary = data?.summary || {};

        let response = '';
        const lowerMsg = msgText.toLowerCase();

        if (lowerMsg.includes('cpa') || lowerMsg.includes('cost')) {
          const wasteRecs = recs.filter((r: any) => r.type === 'budget_waste');
          response = wasteRecs.length > 0
            ? `I found ${wasteRecs.length} ad set(s) with cost issues:\n\n${wasteRecs.slice(0, 3).map((r: any) => `- ${r.related_entity_name}: ${r.message}`).join('\n')}`
            : 'Your cost metrics look healthy right now. No major CPA issues detected.';
        } else if (lowerMsg.includes('scale') || lowerMsg.includes('budget')) {
          const scaleRecs = recs.filter((r: any) => r.type === 'scaling_opportunity');
          response = scaleRecs.length > 0
            ? `I found ${scaleRecs.length} scaling opportunity(ies):\n\n${scaleRecs.slice(0, 3).map((r: any) => `- ${r.related_entity_name}: ${r.message}`).join('\n')}`
            : 'No immediate scaling opportunities detected. Your ad sets are within budget limits.';
        } else if (lowerMsg.includes('checkout') || lowerMsg.includes('drop') || lowerMsg.includes('funnel')) {
          response = 'Checkout drop-off is typically caused by:\n\n1. Slow page load times\n2. Unexpected shipping costs\n3. Limited payment options\n4. Complex checkout flow\n\nThis is usually a landing page issue, not an ads issue. Check your Shopify analytics for specifics.';
        } else if (lowerMsg.includes('briefing') || lowerMsg.includes('morning') || lowerMsg.includes('overview')) {
          const critCount = summary.critical_issues || recs.filter((r: any) => r.priority === 'CRITICAL').length;
          const savings = recs.reduce((s: number, r: any) => s + (r.estimated_savings || 0), 0);
          response = `Morning briefing:\n\n- ${recs.length} total recommendation(s) found\n- ${critCount} critical issue(s) need attention\n- Estimated savings opportunity: $${savings.toFixed(0)}\n\n${critCount > 0 ? 'I recommend addressing the critical issues first — check the Actions section below.' : 'No critical issues today. Focus on optimizing your best performers.'}`;
        } else {
          response = recs.length > 0
            ? `Here's what I see in your account:\n\n- ${recs.length} optimization recommendation(s)\n- ${recs.filter((r: any) => r.priority === 'CRITICAL').length} critical, ${recs.filter((r: any) => r.priority === 'HIGH').length} high priority\n\n${recs.slice(0, 2).map((r: any) => `- ${r.message}`).join('\n')}\n\nAsk me something specific and I can dig deeper.`
            : 'Your account looks good right now. No major issues detected. Ask me about specific metrics or campaigns if you want a deeper look.';
        }

        setMessages(prev => [...prev, {
          id: (Date.now() + 1).toString(),
          role: 'ai',
          content: response,
          timestamp: new Date(),
        }]);
      } else if (!agentId) {
        setMessages(prev => [...prev, {
          id: (Date.now() + 1).toString(),
          role: 'ai',
          content: 'No agent connected. Please select a store from the sidebar first.',
          timestamp: new Date(),
        }]);
      } else {
        setMessages(prev => [...prev, {
          id: (Date.now() + 1).toString(),
          role: 'ai',
          content: 'No campaigns found yet. Make sure your Meta account has active campaigns and try again.',
          timestamp: new Date(),
        }]);
      }
    } catch {
      setMessages(prev => [...prev, {
        id: (Date.now() + 1).toString(),
        role: 'ai',
        content: "Something went wrong fetching your data. Please try again.",
        timestamp: new Date(),
      }]);
    } finally {
      setLoading(false);
    }
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const formatTime = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const formatContent = (text: string) => {
    return text
      .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
      .replace(/\n\n/g, '</p><p style="margin-top:8px">')
      .replace(/\n/g, '<br>');
  };

  return (
    <div
      className={[
        'fixed top-0 right-0 bottom-0 w-[380px] bg-white border-l border-[#E8E7E3] flex flex-col z-[150] transition-transform duration-300',
        isOpen ? 'translate-x-0' : 'translate-x-full',
      ].join(' ')}
      style={{ boxShadow: isOpen ? '-12px 0 40px rgba(0,0,0,0.08)' : 'none' }}
    >
      {/* Header */}
      <div className="px-5 py-[18px] border-b border-[#E8E7E3] flex items-center gap-3 shrink-0">
        <div className="w-[34px] h-[34px] rounded-[10px] bg-[#111110] text-white flex items-center justify-center text-[15px] shrink-0">
          ✦
        </div>
        <div className="flex-1">
          <div className="font-display font-extrabold text-[15px]">ACES AI</div>
          <div className="text-[11.5px] text-[#AEADA8] mt-[1px]">Knows your account · Always in context</div>
        </div>
        <button
          onClick={onClose}
          className="w-7 h-7 rounded-lg bg-[#F7F7F5] border border-[#E8E7E3] flex items-center justify-center text-[14px] text-[#6B6A66] cursor-pointer shrink-0 hover:bg-[#EFEEEB]"
        >
          ✕
        </button>
      </div>

      {/* Suggested prompts */}
      {showSuggestions && (
        <div className="px-4 py-[14px] border-b border-[#E8E7E3] shrink-0">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#AEADA8] mb-2">Try asking</div>
          <div className="flex flex-col gap-[5px]">
            {suggestedPrompts.map((prompt, i) => (
              <button
                key={i}
                onClick={() => sendMessage(prompt)}
                className="px-3 py-2 bg-[#F7F7F5] border border-[#E8E7E3] rounded-[9px] text-[12.5px] text-[#6B6A66] cursor-pointer text-left hover:border-[#D4D3CE] hover:text-[#111110] hover:bg-white transition-all"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-3" style={{ scrollBehavior: 'smooth' }}>
        {messages.map((msg) => (
          <div key={msg.id} className={`flex flex-col gap-1 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={[
                'px-[14px] py-[10px] rounded-[14px] text-[13.5px] leading-[1.55] max-w-[88%]',
                msg.role === 'user'
                  ? 'bg-[#111110] text-white rounded-br-[4px]'
                  : 'bg-[#F7F7F5] border border-[#E8E7E3] text-[#111110] rounded-bl-[4px]',
              ].join(' ')}
              dangerouslySetInnerHTML={{ __html: formatContent(msg.content) }}
            />
            <div className="text-[10.5px] text-[#AEADA8] px-1">
              {msg.role === 'ai' ? `ACES AI · ${formatTime(msg.timestamp)}` : formatTime(msg.timestamp)}
            </div>
          </div>
        ))}

        {/* Typing indicator */}
        {loading && (
          <div className="flex items-start">
            <div className="flex items-center gap-1 px-[14px] py-3 bg-[#F7F7F5] border border-[#E8E7E3] rounded-[14px] rounded-bl-[4px]">
              <span className="w-[6px] h-[6px] rounded-full bg-[#AEADA8] animate-typing-bounce" />
              <span className="w-[6px] h-[6px] rounded-full bg-[#AEADA8] animate-typing-bounce" style={{ animationDelay: '0.2s' }} />
              <span className="w-[6px] h-[6px] rounded-full bg-[#AEADA8] animate-typing-bounce" style={{ animationDelay: '0.4s' }} />
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      <div className="px-[14px] py-3 border-t border-[#E8E7E3] shrink-0">
        <div className="flex gap-2 items-end bg-[#F7F7F5] border border-[#E8E7E3] rounded-xl px-[10px] py-2 focus-within:border-[#D4D3CE] transition-colors">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKey}
            placeholder="Ask anything about your account..."
            rows={1}
            className="flex-1 bg-transparent border-none outline-none resize-none text-[13.5px] text-[#111110] leading-[1.5] min-h-[20px] max-h-[100px] placeholder:text-[#AEADA8]"
            style={{ fontFamily: 'inherit' }}
          />
          <button
            onClick={() => sendMessage()}
            disabled={!input.trim() || loading}
            className="w-[30px] h-[30px] rounded-lg bg-[#111110] border-none cursor-pointer flex items-center justify-center text-white text-[13px] shrink-0 hover:opacity-80 disabled:opacity-30 disabled:cursor-not-allowed transition-opacity"
          >
            ↑
          </button>
        </div>
        <div className="text-[10.5px] text-[#AEADA8] text-center mt-2">
          Responses based on your live account data
        </div>
      </div>
    </div>
  );
};

export default AIChatPanel;
