import React, { useState, useEffect } from 'react';
import { apiService } from '../services/api';

interface AdPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  agentId?: string;
  adId?: string;
  adName?: string;
}

const AD_FORMATS = [
  { value: 'DESKTOP_FEED_STANDARD', label: 'Desktop Feed' },
  { value: 'MOBILE_FEED_STANDARD', label: 'Mobile Feed' },
  { value: 'INSTAGRAM_STANDARD', label: 'Instagram Feed' },
  { value: 'INSTAGRAM_STORY', label: 'Instagram Story' },
  { value: 'FACEBOOK_STORY_MOBILE', label: 'Facebook Story' },
  { value: 'INSTAGRAM_REELS', label: 'Instagram Reels' },
];

const AdPreviewModal: React.FC<AdPreviewModalProps> = ({ isOpen, onClose, agentId, adId, adName }) => {
  const [loading, setLoading] = useState(true);
  const [iframeSrc, setIframeSrc] = useState<string | null>(null);
  const [error, setError] = useState<string>('');
  const [adFormat, setAdFormat] = useState('DESKTOP_FEED_STANDARD');

  useEffect(() => {
    if (!isOpen || !agentId || !adId) return;

    let cancelled = false;
    setLoading(true);
    setError('');
    setIframeSrc(null);

    apiService.getAdPreview(agentId, adId, adFormat)
      .then(res => {
        if (cancelled) return;
        const data = res.data;
        if (data?.status === 'success' && data.iframe_src) {
          setIframeSrc(data.iframe_src);
        } else {
          setError(data?.message || 'Preview unavailable');
        }
      })
      .catch(err => {
        if (cancelled) return;
        setError(err?.response?.data?.detail || err.message || 'Failed to load preview');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [isOpen, agentId, adId, adFormat]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[400] flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}
      onClick={onClose}
    >
      <div
        className="bg-white rounded-[16px] shadow-2xl overflow-hidden flex flex-col"
        style={{ width: '90%', maxWidth: '640px', maxHeight: '90vh' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E8E7E3] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#7C3AED] mb-[3px]">Ad Preview</div>
            <div className="text-[15px] font-extrabold font-display truncate">{adName || 'Ad'}</div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-[#F7F7F5] border border-[#E8E7E3] flex items-center justify-center text-[15px] text-[#6B6A66] cursor-pointer hover:bg-[#EFEEEB]"
          >
            ✕
          </button>
        </div>

        {/* Format selector */}
        <div className="px-5 py-3 border-b border-[#E8E7E3] flex gap-2 flex-wrap shrink-0">
          {AD_FORMATS.map(f => (
            <button
              key={f.value}
              onClick={() => setAdFormat(f.value)}
              className={`py-[6px] px-3 rounded-[8px] text-[12px] font-medium cursor-pointer border transition-all ${
                adFormat === f.value
                  ? 'bg-[#111110] text-white border-[#111110]'
                  : 'bg-white text-[#6B6A66] border-[#E8E7E3] hover:border-[#D4D3CE]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Preview area */}
        <div className="flex-1 overflow-y-auto bg-[#F7F7F5] flex items-center justify-center p-6 min-h-[400px]">
          {loading && (
            <div className="flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-3 border-[#E8E7E3] border-t-[#7C3AED] rounded-full animate-spin" />
              <div className="text-[12px] text-[#AEADA8]">Loading preview from Meta...</div>
            </div>
          )}

          {error && !loading && (
            <div className="text-center max-w-sm">
              <div className="text-[40px] mb-3">📭</div>
              <div className="text-[14px] font-semibold text-[#111110] mb-2">Preview unavailable</div>
              <div className="text-[12.5px] text-[#6B6A66]">{error}</div>
            </div>
          )}

          {!loading && !error && iframeSrc && (
            <iframe
              key={`${adId}-${adFormat}`}
              src={iframeSrc}
              title="Ad preview"
              className="bg-white rounded-lg shadow-md"
              style={{ width: '100%', maxWidth: 540, height: 680, border: 'none' }}
              allow="autoplay; encrypted-media"
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default AdPreviewModal;
