'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, Copy, UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase/client';
import type { UserAccount, UserRole } from '@/lib/types';

interface HospitalOption {
  id: string;
  name: string;
  district: string | null;
  category: string | null;
}

const ROLE_HOME: Record<UserRole, string> = {
  rider: '/rider',
  paramedic: '/paramedic',
  dispatcher: '/dispatch',
  hospital: '/hospital',
};

const ROLE_PILLS: Array<{ id: UserRole; label: string }> = [
  { id: 'rider', label: 'Rider' },
  { id: 'paramedic', label: 'Paramedic' },
  { id: 'dispatcher', label: 'Dispatcher' },
  { id: 'hospital', label: 'Hospital ER' },
];

export default function SignupPage() {
  const router = useRouter();
  const [role, setRole] = useState<UserRole>('rider');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');

  // Rider fields
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [allergies, setAllergies] = useState('');
  const [ecName, setEcName] = useState('');
  const [ecPhone, setEcPhone] = useState('');

  // Staff fields
  const [badgeId, setBadgeId] = useState('');
  const [hospitalId, setHospitalId] = useState('');
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [registered, setRegistered] = useState<{
    account: UserAccount;
    loginId: string;
    nfcUid: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/auth/hospitals')
      .then((r) => (r.ok ? r.json() : { hospitals: [] }))
      .then((data: { hospitals?: HospitalOption[] }) => {
        const list = data.hospitals ?? [];
        setHospitals(list);
        if (list[0]?.id) setHospitalId(list[0].id);
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);

    try {
      const payload: Record<string, unknown> = {
        email: email.trim(),
        password,
        full_name: fullName.trim(),
        role,
      };

      if (role === 'rider') {
        payload.blood_group = bloodGroup.trim();
        payload.allergies = allergies
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        payload.emergency_contact_name = ecName.trim();
        payload.emergency_contact_phone = ecPhone.trim();
      } else {
        payload.badge_id = badgeId.trim();
        if (role === 'hospital') {
          payload.hospital_id = hospitalId;
        }
      }

      const regRes = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const regData = (await regRes.json()) as {
        account?: UserAccount;
        login_id?: string | null;
        nfc_uid?: string | null;
        error?: string;
      };
      if (!regRes.ok || !regData.account) {
        setErrorMsg(regData.error ?? 'Registration failed');
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setErrorMsg(signInError.message);
        return;
      }

      const assignedId =
        regData.login_id ?? regData.account.badge_id ?? regData.account.email;
      setRegistered({
        account: regData.account,
        loginId: assignedId,
        nfcUid: regData.nfc_uid ?? null,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyId(val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <main className="min-h-screen bg-[#FAFAFA] text-[#0B0B0C] flex flex-col justify-center px-4 py-10">
      <div className="max-w-lg w-full mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 border border-zinc-200 bg-white rounded-sm px-2.5 py-1.5 font-mono text-xs text-[#0B0B0C] hover:border-[#0B0B0C]"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
            PULSE HUB
          </Link>
          <Link
            href="/login"
            className="font-mono text-xs text-[#0B0B0C] underline"
          >
            Sign In Instead
          </Link>
        </div>

        {registered ? (
          <section className="border border-[#0B0B0C] bg-white rounded-sm p-5 sm:p-6 space-y-5">
            <div className="border-b border-[#E4E4E7] pb-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#166534]">
                ACCOUNT PROVISIONED · SIGNED IN
              </p>
              <h1 className="text-2xl font-semibold tracking-tight mt-1">
                Welcome, {registered.account.full_name}
              </h1>
            </div>

            <div className="border border-[#E4E4E7] bg-[#F4F4F5] rounded-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#71717A]">
                    YOUR ASSIGNED LOGIN ID
                  </p>
                  <p className="font-mono text-2xl font-semibold text-[#0B0B0C] mt-1 tabular-nums">
                    {registered.loginId}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyId(registered.loginId)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] border border-[#0B0B0C] bg-white rounded-sm px-3 py-1.5 font-mono text-xs hover:bg-[#FAFAFA] cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy ID
                    </>
                  )}
                </button>
              </div>

              {registered.nfcUid && (
                <div className="pt-2 border-t border-[#E4E4E7] flex items-center justify-between text-xs font-mono">
                  <span className="text-[#71717A]">ASSIGNED NFC TAG UID</span>
                  <span className="font-semibold text-[#0B0B0C]">
                    {registered.nfcUid}
                  </span>
                </div>
              )}

              <p className="text-xs text-[#71717A] leading-relaxed">
                Save this Login ID — you can use it (or{' '}
                <code className="font-mono text-[#0B0B0C]">
                  {registered.account.email}
                </code>
                ) to sign back in anytime.
              </p>
            </div>

            <button
              type="button"
              onClick={() => router.replace(ROLE_HOME[registered.account.role])}
              className="w-full min-h-[44px] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm py-2.5 px-4 font-mono text-xs font-semibold hover:bg-zinc-800 cursor-pointer"
            >
              OPEN {registered.account.role.toUpperCase()} CONSOLE →
            </button>
          </section>
        ) : (
          <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-5">
            <div className="border-b border-[#E4E4E7] pb-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                SERVER-VERIFIED RBAC REGISTRATION
              </p>
              <h1 className="text-2xl font-semibold tracking-tight mt-1">
                Create Pulse Account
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

            {/* Role Selector */}
            <div className="space-y-1.5">
              <span className="block font-mono text-[11px] uppercase tracking-[0.12em] text-[#71717A]">
                Select Role
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {ROLE_PILLS.map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setRole(pill.id)}
                    className={`min-h-[40px] border rounded-sm px-2.5 py-2 font-mono text-xs cursor-pointer ${
                      role === pill.id
                        ? 'border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA]'
                        : 'border-[#E4E4E7] bg-white text-[#0B0B0C] hover:border-[#0B0B0C]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="signup-name"
                    className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#71717A] mb-1"
                  >
                    Full Name
                  </label>
                  <input
                    id="signup-name"
                    type="text"
                    required
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full min-h-[40px] border border-[#E4E4E7] rounded-sm px-3 py-1.5 text-sm focus:outline-none focus:border-[#0B0B0C]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="signup-email"
                    className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#71717A] mb-1"
                  >
                    Email
                  </label>
                  <input
                    id="signup-email"
                    type="email"
                    required
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full min-h-[40px] border border-[#E4E4E7] rounded-sm px-3 py-1.5 text-sm focus:outline-none focus:border-[#0B0B0C]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="signup-password"
                  className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#71717A] mb-1"
                >
                  Password (min 8 characters)
                </label>
                <input
                  id="signup-password"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[40px] border border-[#E4E4E7] rounded-sm px-3 py-1.5 text-sm focus:outline-none focus:border-[#0B0B0C]"
                />
              </div>

              {role === 'rider' ? (
                <div className="border-t border-[#E4E4E7] pt-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="signup-blood"
                        className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#71717A] mb-1"
                      >
                        Blood Group
                      </label>
                      <input
                        id="signup-blood"
                        type="text"
                        required
                        maxLength={16}
                        value={bloodGroup}
                        onChange={(e) => setBloodGroup(e.target.value)}
                        placeholder="O-, B+, A+"
                        className="w-full min-h-[40px] border border-[#E4E4E7] rounded-sm px-3 py-1.5 font-mono text-sm focus:outline-none focus:border-[#0B0B0C]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="signup-allergies"
                        className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#71717A] mb-1"
                      >
                        Allergies (comma-separated)
                      </label>
                      <input
                        id="signup-allergies"
                        type="text"
                        maxLength={300}
                        value={allergies}
                        onChange={(e) => setAllergies(e.target.value)}
                        placeholder="Succinylcholine, Penicillin"
                        className="w-full min-h-[40px] border border-[#E4E4E7] rounded-sm px-3 py-1.5 text-sm focus:outline-none focus:border-[#0B0B0C]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="signup-ec-name"
                        className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#71717A] mb-1"
                      >
                        Emergency Contact Name
                      </label>
                      <input
                        id="signup-ec-name"
                        type="text"
                        required
                        maxLength={100}
                        value={ecName}
                        onChange={(e) => setEcName(e.target.value)}
                        className="w-full min-h-[40px] border border-[#E4E4E7] rounded-sm px-3 py-1.5 text-sm focus:outline-none focus:border-[#0B0B0C]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="signup-ec-phone"
                        className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#71717A] mb-1"
                      >
                        Emergency Contact Phone
                      </label>
                      <input
                        id="signup-ec-phone"
                        type="tel"
                        required
                        maxLength={32}
                        value={ecPhone}
                        onChange={(e) => setEcPhone(e.target.value)}
                        placeholder="+91-98400-11223"
                        className="w-full min-h-[40px] border border-[#E4E4E7] rounded-sm px-3 py-1.5 font-mono text-sm focus:outline-none focus:border-[#0B0B0C]"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="border-t border-[#E4E4E7] pt-4 space-y-3">
                  <div>
                    <label
                      htmlFor="signup-badge"
                      className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#71717A] mb-1"
                    >
                      Assigned Login / Badge ID
                    </label>
                    <input
                      id="signup-badge"
                      type="text"
                      required
                      maxLength={64}
                      value={badgeId}
                      onChange={(e) => setBadgeId(e.target.value)}
                      placeholder="e.g. EMT-TN-405 or ER-NIN-016"
                      className="w-full min-h-[40px] border border-[#E4E4E7] rounded-sm px-3 py-1.5 font-mono text-sm focus:outline-none focus:border-[#0B0B0C]"
                    />
                  </div>

                  {role === 'hospital' && (
                    <div>
                      <label
                        htmlFor="signup-hospital"
                        className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#71717A] mb-1"
                      >
                        Assigned Hospital Facility
                      </label>
                      <select
                        id="signup-hospital"
                        required
                        value={hospitalId}
                        onChange={(e) => setHospitalId(e.target.value)}
                        className="w-full min-h-[40px] border border-[#E4E4E7] rounded-sm bg-white px-3 py-1.5 text-sm focus:outline-none focus:border-[#0B0B0C]"
                      >
                        {hospitals.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name} ({h.district ?? 'NH45'})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm py-2.5 px-4 font-mono text-xs font-semibold hover:bg-zinc-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" strokeWidth={1.75} />
                {busy ? 'CREATING ACCOUNT...' : 'REGISTER & ISSUE LOGIN ID'}
              </button>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}
