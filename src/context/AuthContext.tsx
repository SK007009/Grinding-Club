import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import {
  getProfile,
  isSupabaseConfigured,
  supabase,
  type Profile,
} from "../lib/supabase";
import { AuthModal, type AuthMode } from "../components/auth/AuthModal";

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
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * One auth source for the whole app. The profile row is created by the
 * Postgres trigger on signup; after OAuth/confirmation it can lag by a moment,
 * so we retry the fetch briefly before giving up.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authModal, setAuthModal] = useState<{ open: boolean; mode: AuthMode }>({
    open: false,
    mode: "signin",
  });

  const fetchProfile = useCallback(
    async (nextUser: User | null, attempt = 0): Promise<Profile | null> => {
      if (!nextUser || !isSupabaseConfigured) return null;
      const row = await getProfile(nextUser.id).catch(() => null);
      if (row || attempt >= 2) return row;
      await new Promise((resolve) => setTimeout(resolve, 500));
      return fetchProfile(nextUser, attempt + 1);
    },
    [],
  );

  useEffect(() => {
    let active = true;

    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        setSession(data.session);
        const nextProfile = await fetchProfile(data.session?.user ?? null);
        if (!active) return;
        setProfile(nextProfile);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        if (!active) return;
        setSession(nextSession);
        if (!nextSession?.user) {
          setProfile(null);
          return;
        }
        void fetchProfile(nextSession.user).then((nextProfile) => {
          if (active) setProfile(nextProfile);
        });
      },
    );

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const signOut = useCallback(async () => {
    if (isSupabaseConfigured) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    setSession(null);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!session?.user) {
      setProfile(null);
      return;
    }
    setProfile(await fetchProfile(session.user));
  }, [fetchProfile, session]);

  const openAuthModal = useCallback((mode: AuthMode = "signin") => {
    setAuthModal({ open: true, mode });
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModal((current) => ({ ...current, open: false }));
  }, []);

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
    }),
    [session, profile, loading, signOut, refreshProfile, openAuthModal, closeAuthModal],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <AuthModal
        open={authModal.open}
        mode={authModal.mode}
        onClose={closeAuthModal}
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
