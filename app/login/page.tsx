'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Search,
} from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import type { UserAccount, UserRole } from '@/lib/types';

interface DirectoryEntry {
  role: UserRole;
  login_id: string;
  email: string;
  label: string;
  subtitle: string;
}

const ROLE_HOME: Record<UserRole, string> = {
  rider: '/rider',
  paramedic: '/paramedic',
  dispatcher: '/dispatch',
  hospital: '/hospital',
};

const ROLE_TABS: Array<{ id: UserRole; label: string }> = [
  { id: 'rider', label: 'Rider' },
  { id: 'dispatcher', label: 'Dispatch' },
  { id: 'paramedic', label: 'Paramedic' },
  { id: 'hospital', label: 'Hospital ER' },
];

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get('next');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<UserRole>('hospital');
  const [searchQuery, setSearchQuery] = useState('');
  const [directory, setDirectory] = useState<DirectoryEntry[]>([]);
  const [dirLoading, setDirLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/auth/directory', { cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { entries: [] }))
      .then((data: { entries?: DirectoryEntry[] }) => {
        setDirectory(data.entries ?? []);
      })
      .catch(() => {})
      .finally(() => setDirLoading(false));

    return () => controller.abort('Login directory unmounted');
  }, []);

  const countsByRole = useMemo(() => {
    const counts: Record<UserRole, number> = {
      rider: 0,
      dispatcher: 0,
      paramedic: 0,
      hospital: 0,
    };
    for (const entry of directory) {
      if (entry.role in counts) counts[entry.role] += 1;
    }
    return counts;
  }, [directory]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return directory.filter((entry) => {
      if (entry.role !== activeTab) return false;
      if (!q) return true;
      return (
        entry.login_id.toLowerCase().includes(q) ||
        entry.label.toLowerCase().includes(q) ||
        entry.subtitle.toLowerCase().includes(q) ||
        entry.email.toLowerCase().includes(q)
      );
    });
  }, [directory, activeTab, searchQuery]);

  async function signInWithIdentifier(loginIdOrEmail: string, loginPass: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/login-id', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: loginIdOrEmail.trim(),
          password: loginPass,
        }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        account?: UserAccount;
        error?: string;
      };

      if (!res.ok || !data.authenticated || !data.account) {
        setErrorMsg(data.error ?? 'Invalid Login ID/email or password');
        return;
      }

      // Sync browser client session cookie state for Supabase Realtime WebSockets
      await supabase.auth.getSession().catch(() => {});

      const roleHome = ROLE_HOME[data.account.role];
      const target =
        nextParam && nextParam === roleHome ? nextParam : roleHome;
      router.replace(target);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    signInWithIdentifier(identifier, password);
  }

  return (
    <main className="min-h-screen bg-[#FAFAFA] text-[#0B0B0C] flex flex-col justify-center px-4 py-10">
      <div className="max-w-xl w-full mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 border border-zinc-200 bg-white rounded-sm px-2.5 py-1.5 font-mono text-xs text-[#0B0B0C] hover:border-[#0B0B0C]"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
            PULSE HUB
          </Link>
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
            SUPABASE AUTH · RBAC
          </span>
        </div>

        <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-5">
          <div className="border-b border-[#E4E4E7] pb-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
              CLINICAL CONSOLE ACCESS
            </p>
            <h1 className="text-2xl font-semibold tracking-tight mt-1">
              Sign In to Pulse
            </h1>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="border border-[#DC2626] bg-[#FEF2F2] rounded-sm px-3 py-2.5 font-mono text-xs text-[#DC2626] break-words"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-identifier"
                className="block font-mono text-[11px] uppercase tracking-[0.12em] text-[#71717A] mb-1.5"
              >
                Login ID or Email
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="ER-NIN-001, EMT-TN-402, or name@pulse.app"
                className="w-full min-h-[44px] border border-[#E4E4E7] rounded-sm bg-white px-3 py-2 font-mono text-sm focus:outline-none focus:border-[#0B0B0C]"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block font-mono text-[11px] uppercase tracking-[0.12em] text-[#71717A] mb-1.5"
              >
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[44px] border border-[#E4E4E7] rounded-sm bg-white px-3 py-2 text-sm focus:outline-none focus:border-[#0B0B0C]"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[44px] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm py-2.5 px-4 font-mono text-xs font-semibold hover:bg-zinc-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" strokeWidth={1.75} />
              {busy ? 'AUTHENTICATING...' : 'SIGN IN TO CONSOLE'}
            </button>
          </form>

          <div className="pt-3 border-t border-[#E4E4E7] flex items-center justify-between text-xs">
            <span className="text-[#71717A]">Need a new role account?</span>
            <Link
              href="/signup"
              className="font-mono font-semibold text-[#0B0B0C] underline"
            >
              Create Account →
            </Link>
          </div>
        </section>

        {/* Quick Sign-In Login ID Directory */}
        <section className="border border-zinc-200 bg-white rounded-sm">
          <button
            type="button"
            onClick={() => setDrawerOpen((o) => !o)}
            className="w-full px-5 py-3.5 flex items-center justify-between font-mono text-xs text-[#0B0B0C] hover:bg-[#F4F4F5] cursor-pointer"
          >
            <span>QUICK SIGN-IN DIRECTORY ({directory.length} PROVISIONED IDS)</span>
            {drawerOpen ? (
              <ChevronUp className="w-4 h-4 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" />
            )}
          </button>

          {drawerOpen && (
            <div className="border-t border-[#E4E4E7] p-5 space-y-3.5">
              <p className="font-mono text-[11px] text-[#71717A]">
                Click any facility, ambulance unit, dispatcher, or rider to sign
                in via Supabase Auth (<code className="text-[#0B0B0C]">PulseDemo#2026</code>).
              </p>

              {/* Segmented Role Tabs */}
              <div
                role="tablist"
                aria-label="Filter Quick Sign-In Directory by role"
                className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
              >
                {ROLE_TABS.map((tab) => {
                  const active = activeTab === tab.id;
                  const count = countsByRole[tab.id];
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      aria-selected={active}
                      type="button"
                      onClick={() => {
                        setActiveTab(tab.id);
                        setSearchQuery('');
                      }}
                      className={`min-h-[38px] border rounded-sm px-2.5 py-1.5 font-mono text-[11px] cursor-pointer tabular-nums ${
                        active
                          ? 'border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA]'
                          : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#0B0B0C] hover:border-[#0B0B0C]'
                      }`}
                    >
                      {tab.label} ({count})
                    </button>
                  );
                })}
              </div>

              {/* Search Filter */}
              <div className="relative">
                <label htmlFor="directory-search" className="sr-only">
                  Search Login ID or facility name
                </label>
                <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="directory-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${activeTab} Login ID or name...`}
                  className="w-full min-h-[38px] border border-[#E4E4E7] rounded-sm bg-[#FAFAFA] pl-8 pr-3 py-1.5 font-mono text-xs focus:outline-none focus:border-[#0B0B0C]"
                />
              </div>

              {dirLoading ? (
                <div className="space-y-2 py-2">
                  {[1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="h-12 bg-[#F4F4F5] border border-[#E4E4E7] rounded-sm animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredEntries.length === 0 ? (
                <p className="font-mono text-xs text-[#71717A] py-5 text-center border border-[#E4E4E7] bg-[#FAFAFA] rounded-sm">
                  {directory.length === 0
                    ? 'No provisioned IDs yet — run node scripts/seed-auth-users.mjs.'
                    : `No ${activeTab} accounts match "${searchQuery}".`}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 max-h-72 overflow-y-auto pr-0.5">
                  {filteredEntries.map((entry) => (
                    <button
                      key={entry.login_id}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setIdentifier(entry.login_id);
                        setPassword('PulseDemo#2026');
                        signInWithIdentifier(entry.login_id, 'PulseDemo#2026');
                      }}
                      className="text-left border border-[#E4E4E7] bg-[#FAFAFA] rounded-sm px-3.5 py-2.5 hover:border-[#0B0B0C] hover:bg-white disabled:opacity-50 cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0B0B0C] truncate">
                          {entry.label}
                        </div>
                        <div className="font-mono text-[10px] text-[#71717A] truncate mt-0.5">
                          {entry.subtitle} · {entry.email}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] font-semibold bg-[#0B0B0C] text-[#FAFAFA] px-2 py-1 rounded-sm shrink-0 tabular-nums">
                        {entry.login_id}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-4">
          <div className="max-w-xl w-full border border-zinc-200 bg-white rounded-sm p-6 space-y-4">
            <div className="h-5 w-32 bg-[#F4F4F5] animate-pulse" />
            <div className="h-11 w-full bg-[#F4F4F5] animate-pulse" />
            <div className="h-11 w-full bg-[#F4F4F5] animate-pulse" />
          </div>
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
