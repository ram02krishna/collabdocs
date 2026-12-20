'use client';

import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/cn';

export interface ToastItem {
  id: string;
  title: string;
  variant: 'info' | 'success' | 'error';
  durationMs: number;
  action?: { label: string; onClick: () => void };
}

interface NotifyOptions {
  action?: ToastItem['action'];
  durationMs?: number;
}

interface ToastContextValue {
  notify: (title: string, variant?: ToastItem['variant'], options?: NotifyOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const ICONS = { info: Info, success: CheckCircle2, error: AlertCircle } as const;
const TONES = {
  info: 'bg-brand-soft text-brand-ink',
  success: 'bg-success-soft text-success',
  error: 'bg-danger-soft text-danger',
} as const;
const BAR_TONES = {
  info: 'bg-brand/60',
  success: 'bg-success/60',
  error: 'bg-danger/60',
} as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback<ToastContextValue['notify']>(
    (title, variant = 'info', options) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const durationMs = options?.durationMs ?? (options?.action ? 7000 : 3500);
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, title, variant, durationMs, action: options?.action },
      ]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), durationMs),
      );
    },
    [dismiss],
  );

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-5 z-[90] flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((toast) => {
          const Icon = ICONS[toast.variant];
          return (
            <div
              key={toast.id}
              role="status"
              className="pointer-events-auto relative flex w-full max-w-sm animate-slide-up items-center gap-3 overflow-hidden rounded-2xl bg-surface py-2.5 pl-2.5 pr-3 text-sm font-medium shadow-pop"
            >
              <span
                className={cn(
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                  TONES[toast.variant],
                )}
              >
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1 break-words">{toast.title}</span>
              {toast.action ? (
                <button
                  type="button"
                  className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold text-brand-ink hover:bg-brand-soft"
                  onClick={() => {
                    toast.action?.onClick();
                    dismiss(toast.id);
                  }}
                >
                  {toast.action.label}
                </button>
              ) : null}
              <button
                type="button"
                aria-label="Dismiss"
                className="shrink-0 rounded-lg p-1 text-muted hover:bg-subtle hover:text-fg"
                onClick={() => dismiss(toast.id)}
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <span
                aria-hidden
                className={cn(
                  'animate-toast-progress absolute inset-x-0 bottom-0 h-[2px]',
                  BAR_TONES[toast.variant],
                )}
                style={{ animationDuration: `${toast.durationMs}ms` }}
              />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
