import React from 'react';

/**
 * Inline error banner with a retry action.
 *
 * Renders above a page's content when a TanStack Query reports an error.
 * Without this, pages would show a blank state on failure — users would
 * have no idea anything went wrong.
 */
interface ErrorBannerProps {
  message?: string;
  onRetry?: () => void;
}

const ErrorBanner: React.FC<ErrorBannerProps> = ({
  message = 'Failed to load data.',
  onRetry,
}) => (
  <div
    role="alert"
    className="mb-4 px-4 py-3 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl flex items-center justify-between gap-3"
  >
    <div className="flex items-center gap-2 text-[13px]">
      <span className="text-[16px]">⚠️</span>
      <span>{message}</span>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-[5px] bg-white border border-[#FECACA] rounded-[8px] text-[12px] font-semibold text-[#DC2626] hover:bg-[#FEF2F2]"
      >
        Retry
      </button>
    )}
  </div>
);

export default ErrorBanner;
