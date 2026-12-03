import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { PdfQuota, PaywallReason } from "../../lib/supabase";
import { QuotaPaywallModal } from "./QuotaPaywallModal";

interface PaywallRequest {
  reason: PaywallReason;
  quota?: PdfQuota;
}

interface PaywallContextValue {
  showPaywall: (reason: PaywallReason, quota?: PdfQuota) => void;
  hidePaywall: () => void;
}

const PaywallContext = createContext<PaywallContextValue | null>(null);

/**
 * Single modal instance for the whole app. Any feature that hits a Free-tier
 * limit calls `showPaywall(reason, quota)` instead of building its own dialog.
 */
export function PaywallProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PaywallRequest | null>(null);

  const showPaywall = useCallback((reason: PaywallReason, quota?: PdfQuota) => {
    setRequest({ reason, quota });
  }, []);

  const hidePaywall = useCallback(() => setRequest(null), []);

  const value = useMemo(
    () => ({ showPaywall, hidePaywall }),
    [showPaywall, hidePaywall],
  );

  return (
    <PaywallContext.Provider value={value}>
      {children}
      <QuotaPaywallModal
        open={request !== null}
        reason={request?.reason ?? "cloud_sync"}
        quota={request?.quota}
        onClose={hidePaywall}
      />
    </PaywallContext.Provider>
  );
}

export function usePaywall(): PaywallContextValue {
  const context = useContext(PaywallContext);
  if (!context) {
    throw new Error("usePaywall must be used inside <PaywallProvider>.");
  }
  return context;
}
