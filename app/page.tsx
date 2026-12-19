'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Building2,
  Radio,
  Smartphone,
  ArrowUpRight,
  RotateCcw,
  KeyRound,
  LogOut,
  UserPlus,
} from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import type {
  Ambulance,
  Hospital,
  Incident,
  UserAccount,
  UserRole,
} from '@/lib/types';

interface BootstrapSummary {
  hospitals: Hospital[];
  ambulances: Ambulance[];
  active_incidents: Incident[];
}

const ROUTES: Array<{
  href: string;
  roleKey: UserRole;
  title: string;
  role: string;
  sampleId: string;
  description: string;
  icon: typeof Smartphone;
}> = [
  {
    href: '/rider',
    roleKey: 'rider',
    title: 'Rider Safety App',
    role: '01 · CRASH DETECTION & PRE-ALERT',
    sampleId: 'RDR-CRIT-02',
    description:
      'Impact detection countdown, early cloud pre-alert ping, 6-digit incident code, and My Medical ID.',
    icon: Smartphone,
  },
  {
    href: '/dispatch',
    roleKey: 'dispatcher',
    title: '108 Dispatch Center',
    role: '02 · CENTRAL CAD INTEGRATION',
    sampleId: 'DISP-NH45-01',
    description:
      'Live NH45 corridor map, incoming confirmed crash alerts, and 108 ambulance unit assignment.',
    icon: Radio,
  },
  {
    href: '/paramedic',
    roleKey: 'paramedic',
    title: 'Paramedic Console',
    role: '03 · 108 AMBULANCE UNIT',
    sampleId: 'EMT-TN-402',
    description:
      'Patient identification (NFC, 6-digit code, or manual), rule-based triage, and dual-leg road routing.',
    icon: Activity,
  },
  {
    href: '/hospital',
    roleKey: 'hospital',
    title: 'Hospital Dashboard',
    role: '04 · TRAUMA & ER INTAKE',
    sampleId: 'ER-NIN-001',
    description:
      'Live capability toggles, incoming patient alerts, 25s exception countdown, and Accept / Reject actions.',
    icon: Building2,
  },
];

export default function HomePage() {
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [activeIncidents, setActiveIncidents] = useState<number | null>(null);
  const [availableAmbulances, setAvailableAmbulances] = useState<number | null>(
    null
  );
  const [acceptingHospitals, setAcceptingHospitals] = useState<number | null>(
    null
  );
  const [resetting, setResetting] = useState(false);
  const [resetStatus, setResetStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const loadHub = useCallback(async () => {
    try {
      const meRes = await fetch('/api/auth/me', { cache: 'no-store' });
      const me = (await meRes.json()) as {
        authenticated: boolean;
        account?: UserAccount;
      };

      if (!me.authenticated || !me.account) {
        setAccount(null);
        setActiveIncidents(null);
        setAvailableAmbulances(null);
        setAcceptingHospitals(null);
        return;
      }

      setAccount(me.account);

      const bootRes = await fetch('/api/demo/bootstrap', { cache: 'no-store' });
      if (!bootRes.ok) return;
      const data = (await bootRes.json()) as BootstrapSummary;
      setActiveIncidents(data.active_incidents?.length ?? 0);
      setAvailableAmbulances(
        (data.ambulances ?? []).filter((a) => a.status === 'available').length
      );
      setAcceptingHospitals(
        (data.hospitals ?? []).filter((h) => h.accepting_trauma).length
      );
    } catch {
      // Ignore transient errors on hub
    } finally {
      setAuthLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  async function handleResetDemo() {
    setResetting(true);
    setResetStatus(null);
    try {
      const res = await fetch('/api/demo/reset', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Reset failed');
      await loadHub();
      setResetStatus({ ok: true, message: 'Demo state reset cleanly.' });
    } catch (err) {
      setResetStatus({
        ok: false,
        message: err instanceof Error ? err.message : 'Reset failed',
      });
    } finally {
      setResetting(false);
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    await fetch('/api/auth/logout', { method: 'POST' });
    setAccount(null);
    await loadHub();
  }

  return (
    <main className="min-h-screen bg-[#FAFAFA] text-[#0B0B0C] flex flex-col justify-between overflow-x-hidden">
      <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-10 md:py-14 space-y-6">
        {/* Editorial Hero Header */}
        <header className="border-b border-[#E4E4E7] pb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 mb-2.5">
              <span className="inline-block w-2 h-2 bg-[#0B0B0C]" />
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                15 VERIFIED NH45 HOSPITALS · LOCAL 0ms PMTILES · ROLE-SECURED
              </span>
            </div>
            <h1 className="text-4xl md:text-5xl font-semibold tracking-tight text-[#0B0B0C]">
              Pulse
            </h1>
            <p className="mt-2 text-base text-[#71717A] max-w-2xl">
              Automated Emergency Triage &amp; Zero-Delay Hospital Routing
            </p>
          </div>

          {!authLoaded ? (
            <div className="h-10 w-52 bg-[#F4F4F5] rounded-sm animate-pulse" />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {account ? (
                <>
                  <div className="border border-[#0B0B0C] bg-white rounded-sm px-3 py-2 flex items-center gap-2 min-h-[40px]">
                    <span className="font-mono text-[10px] font-semibold bg-[#0B0B0C] text-[#FAFAFA] px-1.5 py-0.5 rounded-sm uppercase">
                      {account.role}
                    </span>
                    {account.badge_id && (
                      <span className="font-mono text-[11px] font-semibold text-[#0B0B0C] border border-[#E4E4E7] bg-[#F4F4F5] px-1.5 py-0.5 rounded-sm tabular-nums">
                        {account.badge_id}
                      </span>
                    )}
                    <span className="text-xs font-medium">
                      {account.full_name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="min-h-[40px] border border-[#E4E4E7] bg-white rounded-sm px-3 py-2 font-mono text-xs hover:border-[#0B0B0C] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="min-h-[44px] border border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm px-4 py-2 font-mono text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-zinc-800"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Sign In
                  </Link>
                  <Link
                    href="/signup"
                    className="min-h-[44px] border border-[#E4E4E7] bg-white text-[#0B0B0C] rounded-sm px-4 py-2 font-mono text-xs inline-flex items-center gap-1.5 hover:border-[#0B0B0C]"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Create Account
                  </Link>
                </>
              )}
            </div>
          )}
        </header>

        {/* Live Telemetry & Demo Reset Strip */}
        <section className="border border-zinc-200 bg-white rounded-sm px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
          {account ? (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-xs tabular-nums">
              <span>
                ACTIVE INCIDENTS:{' '}
                <strong>
                  {activeIncidents !== null ? activeIncidents : '—'}
                </strong>
              </span>
              <span>
                AVAILABLE AMBULANCES:{' '}
                <strong>
                  {availableAmbulances !== null ? availableAmbulances : '—'}
                </strong>
              </span>
              <span>
                HOSPITALS ACCEPTING TRAUMA:{' '}
                <strong>
                  {acceptingHospitals !== null ? acceptingHospitals : '—'}
                </strong>
              </span>
            </div>
          ) : (
            <div className="font-mono text-xs text-[#71717A]">
              ROLE-BASED ACCESS · SIGN IN WITH A LOGIN ID OR EMAIL TO ACCESS LIVE CONSOLES
            </div>
          )}

          {account && (
            <div className="flex flex-wrap items-center gap-3">
              {resetStatus && (
                <span
                  className={`font-mono text-[11px] ${
                    resetStatus.ok ? 'text-[#166534]' : 'text-[#DC2626]'
                  }`}
                >
                  {resetStatus.message}
                </span>
              )}
              <button
                type="button"
                disabled={resetting}
                onClick={handleResetDemo}
                className="inline-flex items-center gap-1.5 min-h-[38px] border border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm px-3.5 py-1.5 font-mono text-xs hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                {resetting ? 'Resetting...' : 'Reset Demo State'}
              </button>
            </div>
          )}
        </section>

        {/* 2x2 Clinical Consoles */}
        <section
          aria-label="Pulse Consoles"
          className="grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          {ROUTES.map((item) => {
            const Icon = item.icon;
            const isAuthorized = account?.role === item.roleKey;
            const linkHref = account
              ? item.href
              : `/login?next=${encodeURIComponent(item.href)}`;

            return (
              <Link
                key={item.href}
                href={linkHref}
                className={`group border bg-white rounded-sm p-5 sm:p-6 flex flex-col justify-between transition-colors ${
                  isAuthorized
                    ? 'border-[#0B0B0C] ring-1 ring-[#0B0B0C]'
                    : 'border-zinc-200 hover:border-[#0B0B0C]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon
                        className="w-4 h-4 text-[#0B0B0C] shrink-0"
                        strokeWidth={1.75}
                      />
                      <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A] truncate">
                        {item.role}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[10px] px-2 py-0.5 border rounded-sm shrink-0 ${
                        isAuthorized
                          ? 'border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA]'
                          : 'border-[#E4E4E7] text-[#71717A] bg-[#FAFAFA]'
                      }`}
                    >
                      {isAuthorized
                        ? 'AUTHORIZED CONSOLE'
                        : account
                          ? 'ROLE LOCKED'
                          : 'SIGN IN'}
                    </span>
                  </div>

                  <h2 className="text-xl font-semibold tracking-tight text-[#0B0B0C] flex items-center justify-between gap-2">
                    <span>{item.title}</span>
                    <ArrowUpRight
                      className="w-4 h-4 text-[#71717A] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#0B0B0C] shrink-0"
                      strokeWidth={1.75}
                    />
                  </h2>

                  <p className="mt-2 text-sm text-[#71717A] leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="mt-6 pt-4 border-t border-[#E4E4E7] flex items-center justify-between font-mono text-xs">
                  <span className="text-[#0B0B0C]">
                    {item.href}{' '}
                    <span className="text-[#71717A] ml-1.5 tabular-nums">
                      ({item.sampleId})
                    </span>
                  </span>
                  <span className="text-[11px] text-[#71717A] group-hover:text-[#0B0B0C]">
                    {account ? 'OPEN →' : 'SIGN IN →'}
                  </span>
                </div>
              </Link>
            );
          })}
        </section>

        {/* Compact 4-Step Workflow */}
        <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A] mb-3">
            GOLDEN-HOUR WORKFLOW ORDER
          </h3>
          <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs text-[#0B0B0C]">
            <li className="border border-[#E4E4E7] bg-[#FAFAFA] rounded-sm p-3.5">
              <span className="text-[#71717A]">01 · /rider (RDR-CRIT-02)</span>
              <p className="mt-1.5 font-sans text-xs text-[#71717A] leading-relaxed">
                Pick crash location on map, click <strong>Simulate Crash</strong>{' '}
                → confirm 6-digit dispatch code.
              </p>
            </li>
            <li className="border border-[#E4E4E7] bg-[#FAFAFA] rounded-sm p-3.5">
              <span className="text-[#71717A]">02 · /dispatch (DISP-NH45-01)</span>
              <p className="mt-1.5 font-sans text-xs text-[#71717A] leading-relaxed">
                Select confirmed alert on the live corridor map and click{' '}
                <strong>Assign Ambulance</strong>.
              </p>
            </li>
            <li className="border border-[#E4E4E7] bg-[#FAFAFA] rounded-sm p-3.5">
              <span className="text-[#71717A]">03 · /paramedic (EMT-TN-402)</span>
              <p className="mt-1.5 font-sans text-xs text-[#71717A] leading-relaxed">
                Identify via NFC or 6-digit code, assess symptoms/vitals →{' '}
                <strong>Confirm Triage &amp; Route</strong>.
              </p>
            </li>
            <li className="border border-[#E4E4E7] bg-[#FAFAFA] rounded-sm p-3.5">
              <span className="text-[#71717A]">04 · /hospital (ER-NIN-001)</span>
              <p className="mt-1.5 font-sans text-xs text-[#71717A] leading-relaxed">
                Review live vitals &amp; allergies — <strong>Accept</strong> to
                lock or <strong>Reject</strong> to auto-reroute.
              </p>
            </li>
          </ol>
        </section>
      </div>

      <footer className="border-t border-[#E4E4E7] py-5 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#71717A]">
          <span>PULSE // CLINICAL MONOCHROME · RBAC &amp; LOGIN ID PROVISIONED</span>
          <span>
            Hospital directory compatible with GODL-India (NDSAP — data.gov.in / AIKosh)
          </span>
        </div>
      </footer>
    </main>
  );
}
