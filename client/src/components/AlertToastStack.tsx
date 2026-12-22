import { AlertTriangle, Check, X } from 'lucide-react';
import { AlertToastItem } from '../telemetryEngine/types';
import { STATUS_THEME } from '../telemetryEngine/statusTheme';

interface AlertToastStackProps {
  toasts: AlertToastItem[];
  onAcknowledge: (alertId: string, toastId: string) => void;
  onDismiss: (toastId: string) => void;
  onViewSafeRoute?: () => void;
}

export function AlertToastStack({
  toasts,
  onAcknowledge,
  onDismiss,
  onViewSafeRoute,
}: AlertToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-[64px] right-3 z-40 flex flex-col gap-2 w-[min(340px,calc(100vw-24px))] pointer-events-none"
    >
      {toasts.slice(0, 3).map((toast) => {
        const theme = STATUS_THEME[toast.severity];
        return (
          <div
            key={toast.id}
            role="alert"
            className={`pointer-events-auto rounded-lg border bg-[#0e1522]/96 px-3 py-2.5 shadow-xl ${theme.border}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${theme.text}`} aria-hidden="true" />
                <div className="min-w-0">
                  <div className={`text-xs font-semibold leading-tight ${theme.text}`}>
                    {toast.title}
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">{toast.detail}</p>
                  {toast.safePointName && onViewSafeRoute && (
                    <button
                      type="button"
                      onClick={() => {
                        onViewSafeRoute();
                        onDismiss(toast.id);
                      }}
                      className="mt-1.5 text-[11px] font-medium text-emerald-300 hover:text-emerald-200 underline underline-offset-2"
                    >
                      Path to {toast.safePointName}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onAcknowledge(toast.alertId, toast.id)}
                  aria-label="Acknowledge notification"
                  className="p-1 rounded text-emerald-300 hover:bg-emerald-500/15 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onDismiss(toast.id)}
                  aria-label="Dismiss notification"
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
