'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ShieldAlert, LogOut, ArrowRight } from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import type { Profile, UserAccount, UserRole } from '@/lib/types';

interface AuthContextValue {
  account: UserAccount | null;
  riderProfile: Profile | null;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  account: null,
  riderProfile: null,
  refreshMe: async () => {},
});

export function useAuthContext() {
  return useContext(AuthContext);
}

const ROLE_HOME: Record<UserRole, string> = {
  rider: '/rider',
  paramedic: '/paramedic',
  dispatcher: '/dispatch',
  hospital: '/hospital',
};

export function AuthGuard({
  allowedRoles,
  children,
}: {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<
    'loading' | 'authorized' | 'unauthorized' | 'unauthenticated'
  >('loading');
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [riderProfile, setRiderProfile] = useState<Profile | null>(null);

  const checkSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!res.ok) {
        setStatus('unauthenticated');
        router.replace(`/login?next=${encodeURIComponent(pathname)}`);
        return;
      }
      const data = (await res.json()) as {
        authenticated: boolean;
        account?: UserAccount;
        rider_profile?: Profile | null;
      };

      if (!data.authenticated || !data.account) {
        setAccount(null);
        setRiderProfile(null);
        setStatus('unauthenticated');
        router.replace(`/login?next=${encodeURIComponent(pathname)}`);
        return;
      }

      setAccount(data.account);
      setRiderProfile(data.rider_profile ?? null);

      if (!allowedRoles.includes(data.account.role)) {
        setStatus('unauthorized');
        return;
      }

      setStatus('authorized');
    } catch {
      setStatus('unauthenticated');
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [allowedRoles, pathname, router]);

  useEffect(() => {
    checkSession();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setAccount(null);
        setRiderProfile(null);
        setStatus('unauthenticated');
        router.replace(`/login?next=${encodeURIComponent(pathname)}`);
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        checkSession();
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [checkSession, pathname, router]);

  async function handleSwitchAccount() {
    await supabase.auth.signOut();
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }

  if (status === 'loading' || status === 'unauthenticated') {
    return (
      <div className="min-h-screen bg-[#FAFAFA] text-[#0B0B0C] flex flex-col">
        <div className="border-b border-[#E4E4E7] bg-white px-4 sm:px-6 py-3">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
            <div className="h-8 w-44 bg-[#F4F4F5] rounded-sm animate-pulse" />
            <div className="h-8 w-36 bg-[#F4F4F5] rounded-sm animate-pulse" />
          </div>
        </div>
        <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-4">
          <div className="h-16 bg-white border border-zinc-200 rounded-sm p-4 flex items-center">
            <div className="h-4 w-60 bg-[#F4F4F5] rounded-sm animate-pulse" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="h-64 bg-white border border-zinc-200 rounded-sm p-6 space-y-3">
              <div className="h-4 w-32 bg-[#F4F4F5] animate-pulse" />
              <div className="h-40 w-full bg-[#F4F4F5] animate-pulse" />
            </div>
            <div className="h-64 bg-white border border-zinc-200 rounded-sm p-6 space-y-3">
              <div className="h-4 w-40 bg-[#F4F4F5] animate-pulse" />
              <div className="h-40 w-full bg-[#F4F4F5] animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'unauthorized' && account) {
    const homeHref = ROLE_HOME[account.role];
    return (
      <div className="min-h-screen bg-[#FAFAFA] text-[#0B0B0C] flex items-center justify-center p-6">
        <div className="max-w-md w-full border border-[#0B0B0C] bg-white p-6 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldAlert
              className="w-5 h-5 text-[#DC2626] mt-0.5 shrink-0"
              strokeWidth={1.75}
            />
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#DC2626]">
                403 · ACCESS RESTRICTED
              </p>
              <h1 className="text-lg font-semibold mt-1">
                Console Role Mismatch
              </h1>
              <p className="text-xs text-[#525252] mt-1.5 leading-relaxed">
                Signed in as <strong>{account.full_name}</strong> (
                <span className="font-mono uppercase">{account.role}</span>).
                This console requires:{' '}
                <span className="font-mono uppercase">
                  {allowedRoles.join(', ')}
                </span>
                .
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#E5E4DF]">
            <Link
              href={homeHref}
              className="flex-1 min-h-[44px] bg-[#0B0B0C] text-[#FAFAFA] px-4 py-2 font-mono text-xs inline-flex items-center justify-center gap-2 hover:bg-[#262626]"
            >
              Open {account.role.toUpperCase()} Console
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={handleSwitchAccount}
              className="min-h-[44px] border border-[#0B0B0C] bg-white text-[#0B0B0C] px-4 py-2 font-mono text-xs inline-flex items-center justify-center gap-1.5 hover:bg-[#F3F2EE] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider
      value={{ account, riderProfile, refreshMe: checkSession }}
    >
      {children}
    </AuthContext.Provider>
  );
}
