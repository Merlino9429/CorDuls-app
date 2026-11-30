import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import type { Partner, Profile } from './types';

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  isAdmin: boolean;
  /** locale del programma Collab collegato a questo account, se c'è */
  partner: Pick<Partner, 'id' | 'name' | 'code'> | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

// Email di benvenuto: al primo accesso chiediamo al server di inviarla (una volta sola per cliente).
const welcomeRequested = new Set<string>();
function requestWelcomeEmail(profile: Profile | null) {
  if (!profile || profile.welcome_sent_at || welcomeRequested.has(profile.id)) return;
  welcomeRequested.add(profile.id);
  supabase.functions.invoke('send-welcome', { body: {} }).catch(() => {});
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [partner, setPartner] = useState<Pick<Partner, 'id' | 'name' | 'code'> | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) { setProfile(null); setPartner(null); return; }
    const [{ data }, { data: p }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase.from('partners').select('id, name, code').eq('user_id', userId).maybeSingle(),
    ]);
    setPartner((p as Pick<Partner, 'id' | 'name' | 'code'>) ?? null);
    setProfile((data as Profile) ?? null);
    requestWelcomeEmail((data as Profile) ?? null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadProfile(data.session?.user.id);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      // fuori dal callback per evitare deadlock del client auth
      setTimeout(() => loadProfile(s?.user.id), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const value: AuthState = {
    session,
    profile,
    isAdmin: profile?.role === 'admin',
    partner,
    loading,
    refreshProfile: () => loadProfile(session?.user.id),
    signOut: async () => { await supabase.auth.signOut(); },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve essere usato dentro AuthProvider');
  return ctx;
}
