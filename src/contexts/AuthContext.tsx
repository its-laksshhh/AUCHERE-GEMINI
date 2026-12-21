import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { isSupabaseConfigured, supabase, supabaseConfigError } from "@/integrations/supabase/client";
import type { User, Session } from "@supabase/supabase-js";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  error: string | null;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(supabaseConfigError);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let active = true;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setError(null);
      setLoading(false);
    });

    supabase.auth
      .getSession()
      .then(async ({ data: { session: existingSession }, error: sessionError }) => {
        if (!active) return;
        if (sessionError) {
          setError(sessionError.message);
          setLoading(false);
          return;
        }

        if (existingSession) {
          setSession(existingSession);
          setUser(existingSession.user);
          setLoading(false);
          return;
        }

        const { data, error: signInError } = await supabase.auth.signInAnonymously();
        if (!active) return;
        if (signInError) {
          setError(signInError.message);
        } else if (data.session) {
          setSession(data.session);
          setUser(data.session.user);
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to initialize authentication.");
        setLoading(false);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen stadium-gradient flex items-center justify-center p-6">
        <div className="scoreboard-border rounded-xl p-6 max-w-md w-full space-y-3 text-center">
          <h1 className="font-display text-lg font-bold text-neon-green tracking-wider">
            SUPABASE SETUP REQUIRED
          </h1>
          <p className="text-sm text-muted-foreground">
            {supabaseConfigError}
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Set <span className="font-mono text-foreground">VITE_SUPABASE_URL</span> and{" "}
            <span className="font-mono text-foreground">VITE_SUPABASE_PUBLISHABLE_KEY</span> in your
            environment, apply <span className="font-mono text-foreground">supabase/full_schema.sql</span>,
            and enable Anonymous Sign-Ins in Supabase Auth settings.
          </p>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, session, loading, error }}>
      {error && !loading && !user ? (
        <div className="min-h-screen stadium-gradient flex items-center justify-center p-6">
          <div className="scoreboard-border rounded-xl p-6 max-w-md w-full space-y-3 text-center">
            <h1 className="font-display text-lg font-bold text-destructive tracking-wider">
              CONNECTION ERROR
            </h1>
            <p className="text-sm text-muted-foreground">{error}</p>
            <p className="text-xs text-muted-foreground">
              Verify your Supabase publishable key and make sure Anonymous Sign-Ins are enabled under
              Authentication &rarr; Providers in your Supabase project.
            </p>
          </div>
        </div>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
