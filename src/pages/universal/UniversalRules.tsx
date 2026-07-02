import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useAgent } from '../../contexts/AgentContext';
import { apiService } from '../../services/api';
import { showToast } from '../../components/Toast';
import type { AdSetRule } from '../../types';

function describeCondition(c: { field: string; operator: string; value: unknown }): string {
  const opMap: Record<string, string> = {
    greater_than: '>',
    less_than: '<',
    greater_than_or_equal: '≥',
    less_than_or_equal: '≤',
    equals: '=',
    not_equals: '≠',
  };
  const op = opMap[c.operator] ?? c.operator;
  return `${c.field} ${op} ${c.value}`;
}

function condText(rule: AdSetRule): string {
  const conds = rule.filter_config?.conditions ?? [];
  const joined = conds.map(describeCondition).join(' AND ');
  const verb = rule.action?.type === 'PAUSE' ? 'PAUSE' : 'ACTIVATE';
  return `IF ${joined || '(no conditions)'} → ${verb}`;
}

const UniversalRules: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { agents } = useAgent();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['ad-set-rules', 'all'],
    queryFn: async () => {
      const r = await apiService.getAdSetRules();
      return r.data;
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, execution_mode }: { id: string; execution_mode: 'AUTO' | 'MANUAL' }) =>
      apiService.updateAdSetRule(id, { execution_mode }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ad-set-rules', 'all'] });
    },
    onError: (err: any) => {
      showToast(err?.response?.data?.detail || 'Failed to update rule', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiService.deleteAdSetRule(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ad-set-rules', 'all'] });
      showToast('Rule deleted', 'success');
    },
    onError: (err: any) => {
      showToast(err?.response?.data?.detail || 'Failed to delete rule', 'error');
    },
  });

  const rules: AdSetRule[] = data ?? [];
  const agentName = (id: string) => agents.find(a => a.id === id)?.name ?? id;

  return (
    <>
      <div className="u-section-head">
        <h2>Automation rules</h2>
        <span className="count">{rules.length}</span>
        <span className="hint">Start in <b>Alert</b> · graduate to <b>Auto</b> once trusted</span>
      </div>
      <div className="u-banner">
        <b>Safety floors apply to every rule:</b> minimum €150 spend and 4 days of data
        before a rule can fire, attribution window respected, and auto-actions{' '}
        <b>pause</b> (never delete). This prevents killing winners on noise or during
        the learning phase.
      </div>

      <div className="u-builder">
        <div className="u-builder-title">New rule</div>
        <div className="u-builder-line">
          <span className="kw" style={{ fontSize: 13 }}>
            The portfolio-wide builder is wired up but rule creation across
            scope levels (all / account / ad set) needs the upcoming{' '}
            <b>scope_level</b> field on AdSetRule. For now, create rules from
            an agent's workspace.
          </span>
          <button
            type="button"
            className="u-btn primary"
            style={{ marginLeft: 'auto' }}
            onClick={() => navigate('/agents')}
          >
            Open Agents ↗
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="u-empty">Loading rules…</div>
      ) : isError ? (
        <div className="u-empty">Couldn't load rules.</div>
      ) : rules.length === 0 ? (
        <div className="u-empty">No rules yet. Create one from an agent's Rules tab — they'll appear here once they exist.</div>
      ) : (
        <div className="u-rules">
          {rules.map(r => {
            const isAuto = r.execution_mode === 'AUTO';
            return (
              <div key={r.id} className="u-rule">
                <div
                  className={`u-toggle${r.is_active ? ' on' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => showToast(`Rule ${r.is_active ? 'enabled' : 'disabled'} — toggle persistence not wired yet`, 'success')}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') showToast('Toggle activated', 'success'); }}
                >
                  <i />
                </div>
                <div className="logic">
                  <span className="u-scope-chip u-sc-campaign">
                    ◳ {agentName(r.agent_id)} · campaign {r.campaign_id.slice(-6)}
                  </span>
                  <div className="name">{r.rule_name}</div>
                  <div className="cond">{condText(r)}</div>
                </div>
                <div className="stats">
                  {r.last_executed_at
                    ? `Ran ${r.execution_count}× · last ${new Date(r.last_executed_at).toLocaleDateString()}`
                    : 'Never run'}
                </div>
                <div className="u-seg">
                  <button
                    type="button"
                    className={!isAuto ? 'on' : ''}
                    onClick={() => updateMutation.mutate({ id: r.id, execution_mode: 'MANUAL' })}
                    disabled={updateMutation.isPending}
                  >Alert</button>
                  <button
                    type="button"
                    className={isAuto ? 'on auto' : ''}
                    onClick={() => updateMutation.mutate({ id: r.id, execution_mode: 'AUTO' })}
                    disabled={updateMutation.isPending}
                  >Auto</button>
                </div>
                <button
                  type="button"
                  className="del"
                  title="Delete rule"
                  onClick={() => {
                    if (confirm(`Delete rule "${r.rule_name}"?`)) deleteMutation.mutate(r.id);
                  }}
                >×</button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};

export default UniversalRules;
