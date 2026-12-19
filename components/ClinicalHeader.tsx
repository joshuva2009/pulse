'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, LogOut } from 'lucide-react';
import { useAuthContext } from '@/components/AuthGuard';
import { supabase } from '@/lib/supabase/client';
import type { IncidentStatus, TriageSeverity, UserAccount } from '@/lib/types';

export function ClinicalHeader({
  title,
  subtitle,
  realtimeConnected,
  account: accountProp,
}: {
  title: string;
  subtitle: string;
  realtimeConnected: boolean;
  account?: UserAccount | null;
}) {
  const router = useRouter();
  const ctx = useAuthContext();
  const account = accountProp ?? ctx.account;

  async function handleSignOut() {
    await supabase.auth.signOut();
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  return (
    <header className="border-b border-[#E4E4E7] bg-white px-4 sm:px-6 py-3">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center justify-between sm:justify-start gap-3 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 border border-[#E4E4E7] rounded-sm px-2.5 py-1.5 min-h-[34px] font-mono text-xs text-[#0B0B0C] hover:border-[#0B0B0C] shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
              PULSE
            </Link>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold tracking-tight text-[#0B0B0C] truncate">
                {title}
              </h1>
              <p className="font-mono text-[10px] text-[#71717A] uppercase tracking-[0.1em] truncate">
                {subtitle}
              </p>
            </div>
          </div>

          {/* Mobile compact realtime dot */}
          <div className="flex sm:hidden items-center gap-1.5 border border-[#E4E4E7] rounded-sm px-2 py-1 bg-[#FAFAFA] shrink-0">
            <span
              className={`w-2 h-2 rounded-full ${
                realtimeConnected ? 'bg-[#16A34A]' : 'bg-[#A1A1AA]'
              }`}
            />
            <span className="font-mono text-[10px] text-[#0B0B0C]">
              {realtimeConnected ? 'LIVE' : 'SYNC'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
          {account ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="border border-[#E4E4E7] rounded-sm bg-[#FAFAFA] px-2.5 py-1 flex items-center gap-2 min-h-[34px]">
                <span className="font-mono text-[10px] font-semibold bg-[#0B0B0C] text-[#FAFAFA] px-1.5 py-0.5 rounded-sm uppercase">
                  {account.role}
                </span>
                {account.badge_id && (
                  <span className="font-mono text-[11px] font-semibold text-[#0B0B0C] border border-[#E4E4E7] bg-white px-1.5 py-0.5 rounded-sm tabular-nums">
                    {account.badge_id}
                  </span>
                )}
                <span className="text-xs font-medium text-[#0B0B0C] max-w-[130px] md:max-w-[180px] truncate hidden sm:inline">
                  {account.full_name}
                </span>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1 border border-[#E4E4E7] rounded-sm bg-white px-2.5 py-1.5 min-h-[34px] font-mono text-[11px] text-[#0B0B0C] hover:border-[#0B0B0C] cursor-pointer"
              >
                <LogOut className="w-3 h-3" strokeWidth={1.75} />
                Sign Out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="border border-[#0B0B0C] rounded-sm bg-white px-2.5 py-1 font-mono text-[11px] text-[#0B0B0C] hover:bg-[#F4F4F5]"
              >
                Sign In
              </Link>
              <Link
                href="/signup"
                className="border border-[#0B0B0C] rounded-sm bg-[#0B0B0C] px-2.5 py-1 font-mono text-[11px] text-[#FAFAFA] hover:bg-zinc-800"
              >
                Register
              </Link>
            </div>
          )}

          <div className="hidden sm:flex items-center gap-2 border border-[#E4E4E7] rounded-sm px-2.5 py-1 min-h-[34px] bg-[#FAFAFA]">
            <span
              className={`w-2 h-2 rounded-full ${
                realtimeConnected ? 'bg-[#16A34A]' : 'bg-[#A1A1AA]'
              }`}
            />
            <span className="font-mono text-[11px] text-[#0B0B0C]">
              {realtimeConnected ? 'REALTIME LIVE' : 'CONNECTING'}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}

export function SeverityBadge({ severity }: { severity: TriageSeverity }) {
  const styles: Record<TriageSeverity, string> = {
    CRITICAL: 'bg-[#DC2626] text-white border-[#DC2626]',
    MODERATE: 'bg-[#D97706] text-white border-[#D97706]',
    STABLE: 'bg-[#0B0B0C] text-white border-[#0B0B0C]',
  };

  return (
    <span
      className={`inline-block font-mono text-[11px] font-semibold px-2 py-0.5 rounded-sm border ${styles[severity]}`}
    >
      {severity}
    </span>
  );
}

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const isLocked = status === 'LOCKED';
  const isAlert = status === 'REROUTED' || status === 'FALLBACK_TRAUMA';

  return (
    <span
      className={`inline-block font-mono text-[11px] font-medium px-2 py-0.5 rounded-sm border ${
        isLocked
          ? 'bg-[#16A34A] text-white border-[#16A34A]'
          : isAlert
            ? 'bg-[#DC2626] text-white border-[#DC2626]'
            : 'bg-[#0B0B0C] text-[#FAFAFA] border-[#0B0B0C]'
      }`}
    >
      {status}
    </span>
  );
}
