import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type ToastTone = "info" | "success" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  message: string;
  tone?: ToastTone;
  action?: ToastAction;
  durationMs?: number;
}

interface ToastRecord {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
}

interface ToastContextValue {
  notify: (input: ToastInput) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);
const DEFAULT_DURATION_MS = 5000;
const ERROR_DURATION_MS = 8000;
const MAX_VISIBLE_TOASTS = 4;
const NOOP_TOAST: ToastContextValue = { notify: () => {} };

const TONE_BORDER: Record<ToastTone, string> = {
  info: "border-twilight-edge",
  success: "border-state-answered/50",
  error: "border-state-not-answered/50",
};

const TONE_DOT: Record<ToastTone, string> = {
  info: "bg-twilight-gold",
  success: "bg-state-answered",
  error: "bg-state-not-answered",
};

/**
 * App-wide toast messages. The region is mounted once in main.tsx so success
 * and error feedback stays visible after a dialog closes or a row disappears.
 * Toasts never trap focus and auto-dismiss; errors stay longer.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      activeTimers.forEach((timer) => clearTimeout(timer));
      activeTimers.clear();
    };
  }, []);

  const notify = useCallback(
    (input: ToastInput) => {
      const tone = input.tone ?? "info";
      const id = nextId.current++;
      const duration =
        input.durationMs ??
        (tone === "error" ? ERROR_DURATION_MS : DEFAULT_DURATION_MS);
      setToasts((prev) => [
        ...prev.slice(-(MAX_VISIBLE_TOASTS - 1)),
        { id, message: input.message, tone, action: input.action },
      ]);
      if (duration > 0) {
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), duration),
        );
      }
    },
    [dismiss],
  );

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-label="Notifications"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[95] flex flex-col items-stretch gap-2 p-4 sm:items-end"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            className={`toast-enter pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-md border bg-twilight-surface px-3 py-2.5 text-[12.5px] text-twilight-ink shadow-2xl ${TONE_BORDER[toast.tone]}`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${TONE_DOT[toast.tone]}`}
            />
            <span className="min-w-0 flex-1">{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick();
                  dismiss(toast.id);
                }}
                className="cbt-btn-secondary shrink-0 px-2 py-1 text-[11px]"
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismiss(toast.id)}
              className="shrink-0 rounded px-1 text-base leading-none text-twilight-muted transition-colors hover:text-twilight-ink"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** Safe outside the provider (for example in isolated route tests). */
export function useToast(): ToastContextValue {
  return useContext(ToastContext) ?? NOOP_TOAST;
}
