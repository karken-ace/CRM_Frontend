import React from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  confirmVariant?: 'critical' | 'warning' | 'scale' | 'accent';
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const variantStyles: Record<string, string> = {
  critical: 'bg-critical text-white hover:opacity-90',
  warning: 'bg-warning text-white hover:opacity-90',
  scale: 'bg-scale text-white hover:opacity-90',
  accent: 'bg-accent text-white hover:opacity-90',
};

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  detail,
  confirmLabel = 'Confirm',
  confirmVariant = 'accent',
  cancelLabel = 'Cancel',
  loading = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded-2xl border border-surface-border shadow-2xl w-full max-w-md mx-4 p-6">
        <h3 className="font-display text-lg font-bold text-text-primary mb-2">{title}</h3>
        <p className="text-sm text-text-secondary mb-1">{message}</p>
        {detail && (
          <p className="text-xs text-text-muted mb-4">{detail}</p>
        )}
        {!detail && <div className="mb-4" />}
        <div className="flex justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={loading}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-surface-2 border border-surface-border text-text-primary hover:bg-surface-border transition-colors disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            disabled={loading}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-opacity disabled:opacity-50 ${variantStyles[confirmVariant]}`}
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Processing...
              </span>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmDialog;
