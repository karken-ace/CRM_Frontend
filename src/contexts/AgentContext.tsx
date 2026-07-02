import React, { createContext, useContext, useState, useEffect } from 'react';
import { apiService } from '../services/api';
import { Agent } from '../types';

const STORAGE_KEY = 'aces_selected_agent_id';

interface AgentContextValue {
  agents: Agent[];
  selectedAgent: Agent | null;
  setSelectedAgent: (agent: Agent) => void;
  loading: boolean;
}

const AgentContext = createContext<AgentContextValue>({
  agents: [],
  selectedAgent: null,
  setSelectedAgent: () => {},
  loading: true,
});

export const useAgent = () => useContext(AgentContext);

export const AgentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [selectedAgent, setSelectedAgentState] = useState<Agent | null>(null);
  const [loading, setLoading] = useState(true);

  // Wrap setter to persist to localStorage
  const setSelectedAgent = (agent: Agent) => {
    setSelectedAgentState(agent);
    try {
      localStorage.setItem(STORAGE_KEY, agent.id);
    } catch {}
  };

  useEffect(() => {
    const fetchAgents = async () => {
      try {
        const res = await apiService.getAgents();
        const list = Array.isArray(res.data) ? res.data : [];
        setAgents(list);

        if (list.length > 0) {
          // Restore previously selected agent from localStorage
          const savedId = localStorage.getItem(STORAGE_KEY);
          const saved = savedId ? list.find((a: Agent) => a.id === savedId) : null;
          setSelectedAgentState(saved || list[0]);
          // Update storage in case we fell back to first agent
          if (!saved) {
            try { localStorage.setItem(STORAGE_KEY, list[0].id); } catch {}
          }
        }
      } catch {
        // silently fail
      } finally {
        setLoading(false);
      }
    };
    fetchAgents();
  }, []);

  return (
    <AgentContext.Provider value={{ agents, selectedAgent, setSelectedAgent, loading }}>
      {children}
    </AgentContext.Provider>
  );
};
