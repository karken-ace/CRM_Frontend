import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiService, type PortfolioAccount } from '../../services/api';
import { showToast } from '../../components/Toast';

function fmtCurrency(n: number): string {
  return '€' + n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

const UniversalAccounts: React.FC = () => {
  const navigate = useNavigate();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['portfolio', 'accounts'],
    queryFn: () => apiService.getPortfolioAccounts(),
  });

  const accounts: PortfolioAccount[] = data?.accounts ?? [];

  return (
    <>
      <div className="u-section-head">
        <h2>All accounts</h2>
        <span className="count">{accounts.length}</span>
        <span className="hint">Each managed to its own ROAS target · click to drill in</span>
      </div>

      {isError && (
        <div className="u-empty">Couldn't load accounts. Check the backend is reachable.</div>
      )}

      <table className="u-table">
        <thead>
          <tr>
            <th>Account</th>
            <th>Status</th>
            <th>Spend (7d)</th>
            <th>Revenue (7d)</th>
            <th>ROAS</th>
            <th>vs target</th>
            <th>Flags</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {isLoading && (
            <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--faint)' }}>Loading…</td></tr>
          )}
          {!isLoading && accounts.length === 0 && !isError && (
            <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--faint)' }}>No accounts yet. Add one in <a className="u-mini-link" onClick={() => navigate('/agents')}>Agents ↗</a>.</td></tr>
          )}
          {accounts.map(a => {
            const pct = a.target > 0 ? Math.min(100, (a.roas / a.target) * 100) : 0;
            const col = a.status === 'green' ? 'var(--green)' : a.status === 'amber' ? 'var(--amber)' : 'var(--red)';
            const diff = a.roas - a.target;
            const statusLabel = a.status === 'green' ? 'Healthy' : a.status === 'amber' ? 'Watch' : 'At risk';
            return (
              <tr key={a.id} className="row">
                <td>
                  <b>{a.name}</b>
                  <br />
                  <span style={{ color: 'var(--faint)', fontSize: 12 }}>{a.id}</span>
                </td>
                <td>
                  <span className={`u-status-dot u-s-${a.status}`} />
                  {statusLabel}
                </td>
                <td>{fmtCurrency(a.spend)}</td>
                <td>{fmtCurrency(a.revenue)}</td>
                <td><b>{a.roas > 0 ? a.roas.toFixed(2) + '×' : '—'}</b></td>
                <td>
                  <span className="u-bar"><i style={{ width: `${pct}%`, background: col }} /></span>
                  <span style={{ color: col, fontWeight: 600, marginLeft: 8 }}>
                    {diff >= 0 ? '+' : ''}{diff.toFixed(2)}
                  </span>
                </td>
                <td>
                  {a.flags > 0 ? (
                    <span className="u-roas-chip u-roas-bad">{a.flags} flag{a.flags > 1 ? 's' : ''}</span>
                  ) : (
                    <span style={{ color: 'var(--faint)' }}>—</span>
                  )}
                </td>
                <td>
                  <a
                    className="u-mini-link"
                    onClick={() => showToast(`Drill-in to ${a.name} coming next — use Agents → ${a.name} for now`, 'success')}
                  >
                    View ↗
                  </a>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
};

export default UniversalAccounts;
