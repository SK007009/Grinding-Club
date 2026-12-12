import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { readCheckoutReturn } from "../../lib/supabase";
import type { PdfQuota, PaywallReason } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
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
 * Single modal instance for the whole app. Any feature that hits a Starter-tier
 * limit calls `showPaywall(reason, quota)` instead of building its own dialog.
 */
export function PaywallProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PaywallRequest | null>(null);
  const { user, profile, refreshProfile, openAuthModal } = useAuth();

  const showPaywall = useCallback((reason: PaywallReason, quota?: PdfQuota) => {
    setRequest({ reason, quota });
  }, []);

  const hidePaywall = useCallback(() => setRequest(null), []);

  const requireAuth = useCallback(() => {
    setRequest(null);
    openAuthModal("signup");
  }, [openAuthModal]);

  // A hosted checkout returns with ?upgraded=1. Refresh the profile once, then
  // remove only checkout keys so the rest of the URL keeps working.
  useEffect(() => {
    const { upgraded, cleanSearch } = readCheckoutReturn(window.location.search);
    if (!upgraded) return;

    void refreshProfile().catch(() => {});
    try {
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${cleanSearch}${window.location.hash}`,
      );
    } catch {
      // A host that blocks history updates must not break the app.
    }
  }, [refreshProfile]);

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
        user={user ? { id: user.id, email: user.email ?? null } : null}
        profile={profile}
        onRequireAuth={requireAuth}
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
