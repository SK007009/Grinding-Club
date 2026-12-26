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
import type { Session, User } from "@supabase/supabase-js";
import {
  AUTH_RETURN_PATH_KEY,
  ensureProfileRow,
  getProfile,
  insertMinimalProfile,
  isSupabaseConfigured,
  readOAuthCallbackError,
  readStoredSession,
  sanitizeAuthReturnPath,
  stripAuthCallbackParams,
  supabase,
  type Profile,
} from "../lib/supabase";
import { AuthModal, type AuthMode } from "../components/auth/AuthModal";
import {
  notifyAccountScope,
  setAccountScope,
} from "../lib/accountScope";

interface AuthContextValue {
  user: User | null;
  /** Needed by server-verified flows (PDF extraction sends the access token). */
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  openAuthModal: (mode?: AuthMode) => void;
  closeAuthModal: () => void;
  /** Mapped OAuth callback failure (e.g. cancelled Google consent). */
  callbackError: string | null;
  clearCallbackError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * One auth source for the whole app. The profile row is created by the
 * Postgres trigger on signup; after OAuth/confirmation it can lag by a moment,
 * so we retry the fetch briefly before giving up.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => readStoredSession());
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [callbackError, setCallbackError] = useState<string | null>(null);
  const [authModal, setAuthModal] = useState<{ open: boolean; mode: AuthMode }>({
    open: false,
    mode: "signin",
  });

  const inFlightProfile = useRef(new Map<string, Promise<Profile | null>>());
  const hydratedUserId = useRef<string | null>(null);

  // Local browser data belongs to one account: bind it to the signed-in user
  // before children render, then tell them to re-read after the change lands.
  const accountId = session?.user?.id ?? null;
  setAccountScope(accountId);
  useEffect(() => {
    notifyAccountScope();
  }, [accountId]);

  /** Single in-flight request per user so mount + INITIAL_SESSION never double-read. */
  const fetchProfile = useCallback(
    (nextUser: User | null): Promise<Profile | null> => {
      if (!nextUser || !isSupabaseConfigured) return Promise.resolve(null);
      const existing = inFlightProfile.current.get(nextUser.id);
      if (existing) return existing;

      const request = ensureProfileRow(
        { get: getProfile, insertMinimal: insertMinimalProfile },
        { id: nextUser.id, email: nextUser.email ?? null },
      ).finally(() => {
        inFlightProfile.current.delete(nextUser.id);
      });
      inFlightProfile.current.set(nextUser.id, request);
      return request;
    },
    [],
  );

  useEffect(() => {
    let active = true;

    const currentUrl =
      typeof window !== "undefined" ? window.location.href : "";
    const oauthError =
      typeof window !== "undefined"
        ? readOAuthCallbackError(window.location.search, window.location.hash)
        : null;

    if (oauthError) {
      setCallbackError(oauthError);
      setAuthModal({ open: true, mode: "signin" });
    }

    const cleanUrl = currentUrl ? stripAuthCallbackParams(currentUrl) : "";
    const cleanCallbackUrl = () => {
      if (!cleanUrl || cleanUrl === currentUrl || typeof window === "undefined") {
        return;
      }
      try {
        window.history.replaceState(window.history.state, "", cleanUrl);
      } catch {
        // A host that blocks history updates must not break hydration.
      }
    };

    if (!isSupabaseConfigured) {
      setLoading(false);
      cleanCallbackUrl();
      return () => {
        active = false;
      };
    }

    let receivedAuthEvent = false;
    let currentUserId: string | null = null;
    let pendingProfile: ReturnType<typeof setTimeout>;
    function applySession(next: Session | null) {
      setSession(next);
      const user = next?.user;
      clearTimeout(pendingProfile);
      if (currentUserId !== (user?.id ?? null)) {
        setProfile(null);
        hydratedUserId.current = null;
      }
      currentUserId = user?.id ?? null;
      if (!user || hydratedUserId.current === user.id) {
        setLoading(false);
        return;
      }
      // Supabase can hold its auth lock until all event callbacks return.
      pendingProfile = setTimeout(async () => {
        const row = await fetchProfile(user);
        if (!active || currentUserId !== user.id) return;
        if (row) hydratedUserId.current = user.id;
        setProfile(row);
        setLoading(false);
      }, 0);
    }

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active && !receivedAuthEvent) applySession(data.session);
      })
      .catch(() => {
        if (active) setLoading(false);
      })
      .finally(() => {
        if (active) cleanCallbackUrl();
      });

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!active) return;
        receivedAuthEvent = true;
        applySession(nextSession);

        if (event === "PASSWORD_RECOVERY") {
          setAuthModal({ open: true, mode: "update-password" });
        }
      },
    );

    return () => {
      active = false;
      clearTimeout(pendingProfile);
      subscription.subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const signOut = useCallback(async () => {
    try {
      if (isSupabaseConfigured) {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
      }
    } finally {
      hydratedUserId.current = null;
      inFlightProfile.current.clear();
      setSession(null);
      setProfile(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!session?.user) {
      setProfile(null);
      return;
    }
    setProfile(await fetchProfile(session.user));
  }, [fetchProfile, session]);

  const openAuthModal = useCallback((mode: AuthMode = "signin") => {
    if (typeof window !== "undefined") {
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const safe = sanitizeAuthReturnPath(current);
      if (safe) {
        try {
          window.sessionStorage.setItem(AUTH_RETURN_PATH_KEY, safe);
        } catch {
          // Private-mode storage refusal must not block opening the modal.
        }
      }
    }
    setAuthModal({ open: true, mode });
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModal((current) => ({ ...current, open: false }));
  }, []);

  const clearCallbackError = useCallback(() => setCallbackError(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      profile,
      loading,
      signOut,
      refreshProfile,
      openAuthModal,
      closeAuthModal,
      callbackError,
      clearCallbackError,
    }),
    [
      session,
      profile,
      loading,
      signOut,
      refreshProfile,
      openAuthModal,
      closeAuthModal,
      callbackError,
      clearCallbackError,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <AuthModal
        open={authModal.open}
        mode={authModal.mode}
        onClose={closeAuthModal}
        callbackError={callbackError}
        onClearCallbackError={clearCallbackError}
      />
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return context;
}
