import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAgent } from '../../contexts/AgentContext';
import { useDateRange } from '../../contexts/DateRangeContext';
import { useCampaigns } from '../../hooks/queries';
import { useCreativeThumbnails } from '../../hooks/useCreativeThumbnails';
import { flattenAds, emojiForName, FlatAd, thumbBgForIndex } from './helpers';

type Filter = 'all' | 'winning' | 'fading' | 'paused';

const SimpleYourAds: React.FC = () => {
  const navigate = useNavigate();
  const { selectedAgent } = useAgent();
  const { datePreset } = useDateRange();

  const campaignsQuery = useCampaigns(selectedAgent?.id, datePreset);
  const campaigns = (campaignsQuery.data || []) as any[];
  const thumbs = useCreativeThumbnails(selectedAgent?.id, campaigns);

  const allAds = useMemo(() => flattenAds(campaigns), [campaigns]);
  const [filter, setFilter] = useState<Filter>('all');

  const filteredAds = useMemo(() => {
    if (filter === 'all') return allAds;
    if (filter === 'winning') return allAds.filter(a => a.status === 'winning' || a.status === 'new');
    if (filter === 'fading') return allAds.filter(a => a.status === 'fading' || a.status === 'kill');
    if (filter === 'paused') return allAds.filter(a => a.status === 'neutral');
    return allAds;
  }, [allAds, filter]);

  const needAttention = allAds.filter(a => a.status === 'kill' || a.status === 'fading').length;

  return (
    <section className="screen active" id="screen-ads">
      <div className="ads-ph">
        <div className="ph-title">Your Ads</div>
        <div className="ph-sub">
          {allAds.length} active ad{allAds.length === 1 ? '' : 's'}
          {needAttention > 0 ? ` · ${needAttention} need attention` : ''}
        </div>
        <div className="filter-bar" role="tablist">
          {(['all', 'winning', 'fading', 'paused'] as Filter[]).map(f => (
            <button
              key={f}
              type="button"
              className={`ftab${filter === f ? ' active' : ''}`}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? 'All' : f === 'winning' ? 'Winning' : f === 'fading' ? 'Fading' : 'Paused'}
            </button>
          ))}
        </div>
      </div>
      <div className="ad-grid">
        {campaignsQuery.isLoading && filteredAds.length === 0 && (
          <>
            {[0, 1, 2, 3, 4, 5].map(i => (
              <div key={`sk-${i}`} className="sk-card">
                <div className="sk sk-thumb" />
                <div className="sk-card-body">
                  <div className="sk sk-line-l" style={{ width: '75%' }} />
                  <div className="sk sk-line" style={{ width: '60%' }} />
                  <div className="sk sk-line" style={{ width: '85%' }} />
                  <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                    <div className="sk sk-line-xl" style={{ width: '33%' }} />
                    <div className="sk sk-line-xl" style={{ width: '33%' }} />
                    <div className="sk sk-line-xl" style={{ width: '33%' }} />
                  </div>
                </div>
              </div>
            ))}
          </>
        )}
        {!campaignsQuery.isLoading && filteredAds.length === 0 && (
          <div style={{ gridColumn: '1 / -1', padding: '40px', textAlign: 'center', color: '#999', fontSize: 13 }}>
            No ads match this filter.
          </div>
        )}
        {filteredAds.map((ad, i) => {
          const thumbUrl = thumbs[ad.creative?.id]?.thumbnail_url;
          const cardCls = ad.status === 'kill' ? 'ad-card danger' : ad.status === 'fading' ? 'ad-card warn' : 'ad-card';
          const tag = ad.status === 'kill'
            ? <div className="ac-tag t-danger">🔴 Needs refresh</div>
            : ad.status === 'fading'
              ? <div className="ac-tag t-warn">⚠ Fading</div>
              : <div className="ac-tag">{ad.daysLive > 0 ? `${ad.daysLive}d live` : 'New'}</div>;
          const roasColor = ad.status === 'kill' ? '#DC2626' : ad.status === 'fading' ? '#D97706' : '#15803D';

          return (
            <div key={ad.id} className={cardCls} onClick={() => navigate('/make-more')}>
              <div className="ac-thumb" style={{ background: thumbUrl ? '#000' : thumbBgForIndex(i) }}>
                {thumbUrl
                  ? <img src={thumbUrl} alt="" />
                  : <span className="ac-thumb-emoji">{emojiForName(ad.name)}</span>}
                {tag}
              </div>
              <div className="ac-body">
                <div className="ac-name">{ad.name}</div>
                <BarRow
                  label="Creative score"
                  tooltip="ACES score 0–100 combining ROAS, hook rate, and fatigue. 80+ is excellent, below 50 needs attention."
                  value={ad.creativeScore}
                  fill={ad.creativeScore >= 70 ? 'bf-green' : ad.creativeScore >= 50 ? 'bf-amber' : 'bf-red'}
                  display={String(ad.creativeScore)}
                  displayColor={undefined}
                />
                <BarRow
                  label="Fatigue level"
                  tooltip="How worn out your ad is with its audience. High = same people keep seeing it and stop responding."
                  value={ad.fatigueLevel}
                  fill={ad.fatigueLevel < 40 ? 'bf-green' : ad.fatigueLevel < 70 ? 'bf-amber' : 'bf-red'}
                  display={ad.fatigueLevel < 40 ? 'Low' : ad.fatigueLevel < 70 ? 'Med' : 'High'}
                  displayColor={ad.fatigueLevel < 40 ? '#16A34A' : ad.fatigueLevel < 70 ? '#D97706' : '#DC2626'}
                  displaySmall
                />
              </div>
              <div className="ac-foot">
                <div className="ac-foot-m">
                  <div className="ac-foot-val" style={{ color: roasColor }}>{ad.roas > 0 ? `${ad.roas.toFixed(1)}×` : '—'}</div>
                  <div className="ac-foot-lbl">ROAS</div>
                </div>
                <div className="ac-foot-m">
                  <div className="ac-foot-val">{ad.cpa > 0 ? `$${ad.cpa.toFixed(2)}` : '—'}</div>
                  <div className="ac-foot-lbl">Cost/purchase</div>
                </div>
                <div className="ac-foot-m">
                  <div className="ac-foot-val">{ad.freq > 0 ? ad.freq.toFixed(1) : '—'}</div>
                  <div className="ac-foot-lbl">Frequency</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

const BarRow: React.FC<{
  label: string;
  tooltip: string;
  value: number;
  fill: string;
  display: string;
  displayColor?: string;
  displaySmall?: boolean;
}> = ({ label, tooltip, value, fill, display, displayColor, displaySmall }) => (
  <div className="bar-row">
    <span className="bar-lbl">
      <span className="tip-wrap">
        {label}
        <button type="button" className="tip-icon">i</button>
        <span className="tip-box">{tooltip}</span>
      </span>
    </span>
    <div className="bar-track">
      <div className={`bar-fill ${fill}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
    <span className="bar-num" style={{ color: displayColor, fontSize: displaySmall ? 10.5 : undefined }}>
      {display}
    </span>
  </div>
);

export default SimpleYourAds;
