'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertOctagon,
  CheckCircle2,
  MapPin,
  Phone,
  RotateCcw,
  Volume2,
  VolumeX,
  Activity,
  ShieldAlert,
  Pencil,
} from 'lucide-react';
import { AuthGuard, useAuthContext } from '@/components/AuthGuard';
import { ClinicalHeader, StatusBadge } from '@/components/ClinicalHeader';
import { IncidentStepper } from '@/components/IncidentStepper';
import { sanitizeTel } from '@/lib/api-helpers';
import { usePulseRealtime } from '@/lib/use-pulse-realtime';
import type { Hospital, Incident, IncidentStatus } from '@/lib/types';

const RiderLocationPicker = dynamic(
  () => import('@/components/RiderLocationPicker'),
  {
    ssr: false,
    loading: () => (
      <div className="border border-zinc-200 rounded-sm bg-[#F4F4F5] h-[280px] sm:h-[320px] p-4 flex flex-col justify-between">
        <div className="h-9 w-full bg-white border border-zinc-200 rounded-sm animate-pulse" />
        <div className="h-44 w-full bg-zinc-200/70 rounded-sm animate-pulse" />
        <div className="h-5 w-48 bg-white rounded-sm animate-pulse" />
      </div>
    ),
  }
);

interface BootstrapResponse {
  hospitals: Hospital[];
  active_incidents: Incident[];
}

const TIMELINE_STEPS: { key: IncidentStatus; label: string }[] = [
  { key: 'DISPATCHED', label: 'Alert Dispatched' },
  { key: 'ASSIGNED', label: '108 Unit Assigned' },
  { key: 'IDENTIFIED', label: 'Patient Identified' },
  { key: 'ROUTING', label: 'En Route to Hospital' },
  { key: 'REROUTED', label: 'Rerouted' },
  { key: 'LOCKED', label: 'Hospital Locked' },
];

const TIMELINE_ORDER: Record<string, number> = {
  DISPATCHED: 1,
  ASSIGNED: 2,
  IDENTIFIED: 3,
  ROUTING: 4,
  REROUTED: 5,
  FALLBACK_TRAUMA: 5,
  LOCKED: 6,
};

function RiderConsole() {
  const { account, riderProfile, refreshMe } = useAuthContext();

  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [activeIncidentId, setActiveIncidentId] = useState<string | null>(null);

  const [crashLat, setCrashLat] = useState<number>(12.823);
  const [crashLng, setCrashLng] = useState<number>(80.0444);
  const [crashAddress, setCrashAddress] = useState<string>(
    'GST Road (NH45), Potheri, Kattankulathur, Tamil Nadu 603203'
  );
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const [motionEnabled, setMotionEnabled] = useState(false);
  const [motionNote, setMotionNote] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  const [countdown, setCountdown] = useState<number>(15);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // My Medical ID edit & collapse state
  const [medicalOpen, setMedicalOpen] = useState(false);
  const [editingMedical, setEditingMedical] = useState(false);
  const [editBlood, setEditBlood] = useState(riderProfile?.blood_group ?? 'O+');
  const [editAllergies, setEditAllergies] = useState(
    (riderProfile?.allergies ?? []).join(', ')
  );
  const [editEmergency, setEditEmergency] = useState(
    riderProfile?.emergency_contact ?? ''
  );
  const [savingMedical, setSavingMedical] = useState(false);

  useEffect(() => {
    if (riderProfile) {
      setEditBlood(riderProfile.blood_group);
      setEditAllergies((riderProfile.allergies ?? []).join(', '));
      setEditEmergency(riderProfile.emergency_contact);
    }
  }, [riderProfile]);

  const confirmedRef = useRef<Set<string>>(new Set());
  const triggerCrashRef = useRef<() => void>(() => {});
  const audioCtxRef = useRef<AudioContext | null>(null);

  const playBeep = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } catch {
      // Ignore audio errors
    }
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/demo/bootstrap', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Bootstrap failed (${res.status})`);
      const data = (await res.json()) as BootstrapResponse;
      const activeList = data.active_incidents ?? [];
      setHospitals(data.hospitals ?? []);
      setIncidents(activeList);

      setActiveIncidentId((prev) => {
        if (prev && activeList.some((i) => i.id === prev)) return prev;
        return activeList[0]?.id ?? null;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load data');
    }
  }, []);

  const realtimeConnected = usePulseRealtime('rider-realtime', refreshBootstrap);

  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const activeIncident = useMemo(
    () => incidents.find((i) => i.id === activeIncidentId) ?? null,
    [incidents, activeIncidentId]
  );

  const hospitalMap = useMemo(() => {
    const m = new Map<string, Hospital>();
    for (const h of hospitals) m.set(h.id, h);
    return m;
  }, [hospitals]);

  const handleConfirm = useCallback(
    async (incidentId: string) => {
      if (confirmedRef.current.has(incidentId)) return;
      confirmedRef.current.add(incidentId);
      setBusy(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/incidents/${incidentId}/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'Confirm failed');
        await refreshBootstrap();
      } catch (err) {
        confirmedRef.current.delete(incidentId);
        setErrorMsg(err instanceof Error ? err.message : 'Confirm failed');
      } finally {
        setBusy(false);
      }
    },
    [refreshBootstrap]
  );

  const handleSimulateCrash = useCallback(async () => {
    if (busy || activeIncident) return;
    if (
      !Number.isFinite(crashLat) ||
      !Number.isFinite(crashLng) ||
      crashLat < -90 ||
      crashLat > 90 ||
      crashLng < -180 ||
      crashLng > 180
    ) {
      setErrorMsg('Enter valid numeric coordinates before simulating crash.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/incidents/impact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          crash_lat: crashLat,
          crash_lng: crashLng,
          crash_address: crashAddress,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Impact ping failed');
      setCountdown(15);
      setActiveIncidentId(data.incident.id);
      await refreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impact ping failed');
    } finally {
      setBusy(false);
    }
  }, [busy, activeIncident, crashLat, crashLng, crashAddress, refreshBootstrap]);

  useEffect(() => {
    triggerCrashRef.current = () => {
      handleSimulateCrash();
    };
  }, [handleSimulateCrash]);

  useEffect(() => {
    if (!activeIncident || activeIncident.status !== 'PRE_ALERT') return;

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (!muted && prev > 1) {
          playBeep();
        }
        if (prev <= 1) {
          clearInterval(timer);
          handleConfirm(activeIncident.id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [activeIncident, muted, playBeep, handleConfirm]);

  useEffect(() => {
    if (!motionEnabled) return;

    let lastMag = 9.8;
    const onMotion = (e: DeviceMotionEvent) => {
      const acc = e.accelerationIncludingGravity ?? e.acceleration;
      if (!acc) return;
      const x = acc.x ?? 0;
      const y = acc.y ?? 0;
      const z = acc.z ?? 0;
      const mag = Math.sqrt(x * x + y * y + z * z);
      const delta = Math.abs(mag - lastMag);
      lastMag = mag;
      if (delta >= 28) {
        triggerCrashRef.current();
      }
    };

    window.addEventListener('devicemotion', onMotion);
    return () => {
      window.removeEventListener('devicemotion', onMotion);
    };
  }, [motionEnabled]);

  async function handleToggleMotion() {
    setMotionNote(null);
    if (motionEnabled) {
      setMotionEnabled(false);
      return;
    }

    const dm = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };

    if (typeof dm?.requestPermission === 'function') {
      try {
        const perm = await dm.requestPermission();
        if (perm !== 'granted') {
          setMotionNote('Motion sensor permission denied.');
          return;
        }
      } catch {
        setMotionNote('Motion sensor permission unavailable.');
        return;
      }
    }

    setMotionEnabled(true);
    setMotionNote('Listening for >28 m/s² acceleration spike while tab is open.');
  }

  function handleUseLiveGps() {
    setGpsStatus(null);
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation not supported by this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setCrashLat(lat);
        setCrashLng(lng);
        setGpsStatus('Live GPS coordinates captured.');
        try {
          const res = await fetch(`/api/geocode?lat=${lat}&lng=${lng}`);
          if (res.ok) {
            const data = (await res.json()) as { address?: string };
            if (data.address) setCrashAddress(data.address);
          }
        } catch {
          // ignore
        }
      },
      (err) => {
        setGpsStatus(
          `GPS unavailable (${err.message}). Using NH45 default coordinates.`
        );
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }

  async function handleCancelAlert() {
    if (!activeIncident) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/incidents/${activeIncident.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Cancel failed');
      confirmedRef.current.delete(activeIncident.id);
      setActiveIncidentId(null);
      await refreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMedicalId(e: React.FormEvent) {
    e.preventDefault();
    setSavingMedical(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blood_group: editBlood.trim(),
          allergies: editAllergies
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          emergency_contact: editEmergency.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to update Medical ID');
      await refreshMe();
      setEditingMedical(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update Medical ID'
      );
    } finally {
      setSavingMedical(false);
    }
  }

  const activeHospital = activeIncident?.active_hospital_id
    ? (hospitalMap.get(activeIncident.active_hospital_id) ?? null)
    : null;

  const currentRank = activeIncident
    ? (TIMELINE_ORDER[activeIncident.status] ?? 0)
    : 0;

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#0B0B0C] flex flex-col overflow-x-hidden">
      <ClinicalHeader
        title="Rider Safety App"
        subtitle="Crash Detection & Early Cloud Pre-Alert"
        realtimeConnected={realtimeConnected}
      />

      <main className="max-w-2xl w-full mx-auto px-4 sm:px-5 py-6 sm:py-8 space-y-5 flex-1">
        {errorMsg && (
          <div
            role="alert"
            className="border border-[#DC2626] bg-white px-4 py-3 flex items-center justify-between gap-3"
          >
            <span className="font-mono text-xs text-[#DC2626] break-words">
              {errorMsg}
            </span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="font-mono text-xs underline cursor-pointer shrink-0"
            >
              DISMISS
            </button>
          </div>
        )}

        {/* Collapsible My Medical ID & NFC Card */}
        <section className="border border-zinc-200 bg-white rounded-sm">
          <button
            type="button"
            onClick={() => setMedicalOpen((o) => !o)}
            aria-expanded={medicalOpen}
            className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#FAFAFA] cursor-pointer"
          >
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                MY MEDICAL ID &amp; NFC
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-1 font-mono text-xs tabular-nums">
                <span className="font-semibold text-[#0B0B0C]">
                  {account?.full_name}
                </span>
                {riderProfile && (
                  <span className="border border-[#0B0B0C] px-1.5 py-0.5 text-[10px] font-semibold">
                    {riderProfile.blood_group}
                  </span>
                )}
                {riderProfile?.nfc_uid && (
                  <span className="text-[11px] text-[#71717A]">
                    {riderProfile.nfc_uid}
                  </span>
                )}
                {riderProfile && (riderProfile.allergies?.length ?? 0) > 0 && (
                  <span className="text-[10px] font-semibold text-[#DC2626] border border-[#DC2626] bg-[#FEF2F2] px-1.5 py-0.5 rounded-sm">
                    {riderProfile.allergies.length} ALLERGY ALERT
                  </span>
                )}
              </div>
            </div>
            <span className="font-mono text-[11px] text-[#71717A] border border-[#E4E4E7] rounded-sm px-2.5 py-1">
              {medicalOpen ? 'HIDE ▲' : 'EXPAND ▼'}
            </span>
          </button>

          {medicalOpen && (
            <div className="border-t border-[#E4E4E7] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
                  LOGIN ID: {account?.badge_id ?? riderProfile?.nfc_uid ?? account?.email}
                </span>
                {riderProfile && (
                  <button
                    type="button"
                    onClick={() => setEditingMedical((v) => !v)}
                    className="inline-flex items-center gap-1.5 border border-[#E4E4E7] rounded-sm px-2.5 py-1 font-mono text-[11px] hover:border-[#0B0B0C] cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    {editingMedical ? 'Cancel' : 'Edit Medical ID'}
                  </button>
                )}
              </div>

              {!riderProfile ? (
                <p className="font-mono text-xs text-[#71717A]">
                  No linked medical profile found for this account.
                </p>
              ) : editingMedical ? (
                <form onSubmit={handleSaveMedicalId} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="medical-blood"
                        className="block font-mono text-[10px] text-[#71717A] mb-1"
                      >
                        BLOOD GROUP
                      </label>
                      <input
                        id="medical-blood"
                        type="text"
                        required
                        maxLength={16}
                        value={editBlood}
                        onChange={(e) => setEditBlood(e.target.value)}
                        className="w-full min-h-[38px] border border-[#E4E4E7] rounded-sm px-2.5 py-1.5 font-mono text-xs focus:outline-none focus:border-[#0B0B0C]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="medical-allergies"
                        className="block font-mono text-[10px] text-[#71717A] mb-1"
                      >
                        ALLERGIES (COMMA-SEPARATED)
                      </label>
                      <input
                        id="medical-allergies"
                        type="text"
                        maxLength={300}
                        value={editAllergies}
                        onChange={(e) => setEditAllergies(e.target.value)}
                        className="w-full min-h-[38px] border border-[#E4E4E7] rounded-sm px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#0B0B0C]"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="medical-ice"
                      className="block font-mono text-[10px] text-[#71717A] mb-1"
                    >
                      EMERGENCY CONTACT
                    </label>
                    <input
                      id="medical-ice"
                      type="text"
                      required
                      maxLength={160}
                      value={editEmergency}
                      onChange={(e) => setEditEmergency(e.target.value)}
                      className="w-full min-h-[38px] border border-[#E4E4E7] rounded-sm px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#0B0B0C]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingMedical}
                    className="min-h-[40px] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm px-4 py-1.5 font-mono text-xs hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
                  >
                    {savingMedical ? 'SAVING...' : 'SAVE MEDICAL ID'}
                  </button>
                </form>
              ) : (
                <div className="space-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-3 font-mono">
                    <span className="border border-[#0B0B0C] rounded-sm px-2 py-0.5 font-semibold">
                      BLOOD: {riderProfile.blood_group}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5 text-[#DC2626]" />
                      ALLERGIES:{' '}
                      <strong
                        className={
                          (riderProfile.allergies?.length ?? 0) > 0
                            ? 'text-[#DC2626]'
                            : 'text-[#0B0B0C]'
                        }
                      >
                        {(riderProfile.allergies?.length ?? 0) > 0
                          ? riderProfile.allergies.join(', ')
                          : 'None'}
                      </strong>
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[#71717A]">
                    ICE: {riderProfile.emergency_contact}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Active Incident Golden-Hour Progress Stepper */}
        {activeIncident && (
          <IncidentStepper
            status={activeIncident.status}
            rejectReason={activeIncident.reject_reason}
          />
        )}

        {/* Standby / Pre-Impact Controls */}
        {!activeIncident && (
          <>
            <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-3">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                    NH45 CORRIDOR GPS &amp; SENSORS
                  </p>
                  <h2 className="text-sm font-semibold mt-0.5">
                    Incident Location
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={handleUseLiveGps}
                  className="inline-flex items-center gap-1.5 min-h-[40px] border border-[#0B0B0C] px-3 py-1.5 font-mono text-xs hover:bg-[#0B0B0C] hover:text-white cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Use Live GPS
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] text-[#737373]">
                  NH45 PRESETS:
                </span>
                {[
                  {
                    label: 'Kattankulathur / SRM',
                    lat: 12.823,
                    lng: 80.0444,
                    addr: 'GST Road (NH45), Potheri, Kattankulathur, Tamil Nadu 603203',
                  },
                  {
                    label: 'Tambaram GST Road',
                    lat: 12.9249,
                    lng: 80.117,
                    addr: 'Grand Southern Trunk Road (NH45), Tambaram, Chennai, Tamil Nadu 600045',
                  },
                  {
                    label: 'Chengalpattu Bypass',
                    lat: 12.6921,
                    lng: 79.976,
                    addr: 'NH45 Bypass Road, Chengalpattu, Tamil Nadu 603001',
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setCrashLat(preset.lat);
                      setCrashLng(preset.lng);
                      setCrashAddress(preset.addr);
                      setGpsStatus(`Preset selected: ${preset.label}`);
                    }}
                    className="border border-[#D4D3CE] bg-[#F3F2EE] px-2.5 py-1.5 font-mono text-[11px] hover:border-[#0B0B0C] cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <RiderLocationPicker
                lat={crashLat}
                lng={crashLng}
                hospitals={hospitals}
                onLocationChange={(newLat, newLng, newAddr) => {
                  setCrashLat(newLat);
                  setCrashLng(newLng);
                  if (newAddr) setCrashAddress(newAddr);
                }}
              />

              <div className="border border-[#D4D3CE] bg-[#F3F2EE] px-3 py-2 text-xs">
                <span className="font-mono text-[10px] text-[#525252] block">
                  RESOLVED STREET ADDRESS
                </span>
                <span className="font-medium text-[#0B0B0C] break-words">
                  {crashAddress}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="rider-lat"
                    className="block font-mono text-[11px] text-[#525252] mb-1"
                  >
                    LATITUDE
                  </label>
                  <input
                    id="rider-lat"
                    type="number"
                    step="0.0001"
                    min={-90}
                    max={90}
                    value={Number.isFinite(crashLat) ? crashLat : ''}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (Number.isFinite(val)) setCrashLat(val);
                    }}
                    className="w-full min-h-[40px] border border-[#D4D3CE] px-3 py-1.5 font-mono text-sm focus:outline-none focus:border-[#0B0B0C]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rider-lng"
                    className="block font-mono text-[11px] text-[#525252] mb-1"
                  >
                    LONGITUDE
                  </label>
                  <input
                    id="rider-lng"
                    type="number"
                    step="0.0001"
                    min={-180}
                    max={180}
                    value={Number.isFinite(crashLng) ? crashLng : ''}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (Number.isFinite(val)) setCrashLng(val);
                    }}
                    className="w-full min-h-[40px] border border-[#D4D3CE] px-3 py-1.5 font-mono text-sm focus:outline-none focus:border-[#0B0B0C]"
                  />
                </div>
              </div>

              {gpsStatus && (
                <p className="font-mono text-[11px] text-[#525252] bg-[#F3F2EE] border border-[#D4D3CE] px-3 py-1.5 break-words">
                  {gpsStatus}
                </p>
              )}

              <div className="pt-2 border-t border-[#E5E4DF] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#0B0B0C] shrink-0" strokeWidth={1.75} />
                    <span className="text-xs font-medium">
                      Foreground Crash Detection (DeviceMotion)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleMotion}
                    className={`border px-3 py-1.5 min-h-[36px] font-mono text-xs cursor-pointer ${
                      motionEnabled
                        ? 'bg-[#0B0B0C] text-white border-[#0B0B0C]'
                        : 'bg-white text-[#0B0B0C] border-[#D4D3CE] hover:border-[#0B0B0C]'
                    }`}
                  >
                    {motionEnabled ? 'ARMED' : 'OFF'}
                  </button>
                </div>
                <p className="font-mono text-[10px] text-[#737373]">
                  Note: True background crash detection requires a native wrapper
                  (e.g., Capacitor) in production.
                </p>
                {motionNote && (
                  <p className="font-mono text-[11px] text-[#525252]">
                    {motionNote}
                  </p>
                )}
              </div>
            </section>

            <button
              type="button"
              disabled={busy}
              onClick={handleSimulateCrash}
              className="w-full min-h-[56px] bg-[#DC2626] text-white border border-[#0B0B0C] py-4 px-6 flex items-center justify-center gap-3 font-mono text-sm font-semibold tracking-wider hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer"
            >
              <AlertOctagon className="w-5 h-5 shrink-0" strokeWidth={2} />
              {busy ? 'SENDING PRE-ALERT...' : 'SIMULATE CRASH — SEND PRE-ALERT'}
            </button>
          </>
        )}

        {/* Countdown State (PRE_ALERT) */}
        {activeIncident && activeIncident.status === 'PRE_ALERT' && (
          <section className="border-2 border-[#DC2626] bg-white rounded-sm p-5 sm:p-6 space-y-6 text-center">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-[#DC2626]">
                EARLY CLOUD PRE-ALERT SENT
              </span>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="border border-[#E4E4E7] rounded-sm px-2.5 py-1.5 min-h-[36px] font-mono text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {muted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5" /> MUTED
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5" /> AUDIO ON
                  </>
                )}
              </button>
            </div>

            <div>
              <p className="font-mono text-xs text-[#71717A]">
                AUTO-CONFIRMING 108 DISPATCH IN
              </p>
              <p className="font-mono text-6xl font-semibold text-[#0B0B0C] my-3 tabular-nums">
                {countdown}s
              </p>
              <p className="font-mono text-[11px] text-[#71717A] break-words tabular-nums">
                Coordinates already persisted ({activeIncident.crash_lat.toFixed(4)},{' '}
                {activeIncident.crash_lng.toFixed(4)})
              </p>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleCancelAlert}
              className="w-full min-h-[56px] bg-[#0B0B0C] text-white rounded-sm py-4 px-6 font-mono text-sm font-semibold hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'CANCELLING...' : "I'm Okay — Cancel Alert"}
            </button>

            <div>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleConfirm(activeIncident.id)}
                className="font-mono text-xs text-[#71717A] underline hover:text-[#0B0B0C] py-2 cursor-pointer"
              >
                Skip Timer (Demo) → Confirm Now
              </button>
            </div>
          </section>
        )}

        {/* Alerted State (DISPATCHED -> LOCKED) */}
        {activeIncident && activeIncident.status !== 'PRE_ALERT' && (
          <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                  EMERGENCY CONFIRMED
                </p>
                <h2 className="text-lg font-semibold mt-0.5">
                  108 Response Active
                </h2>
              </div>
              <StatusBadge status={activeIncident.status} />
            </div>

            {activeIncident.incident_code && (
              <div className="border border-[#E4E4E7] bg-[#F4F4F5] rounded-sm p-5 text-center">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                  6-DIGIT INCIDENT CODE
                </p>
                <p className="font-mono text-4xl sm:text-5xl font-semibold tracking-[0.2em] text-[#0B0B0C] my-2 tabular-nums">
                  {activeIncident.incident_code}
                </p>
                <p className="font-mono text-[11px] text-[#71717A]">
                  Valid for 2 hours · Share with paramedic if NFC unavailable
                </p>
              </div>
            )}

            <a
              href="tel:108"
              className="w-full min-h-[48px] bg-[#DC2626] text-white py-3.5 px-5 flex items-center justify-center gap-2 font-mono text-xs font-semibold hover:bg-[#B91C1C]"
            >
              <Phone className="w-4 h-4 shrink-0" strokeWidth={2} />
              CALL 108 EMERGENCY
            </a>

            <div className="space-y-2.5 pt-2 border-t border-[#E5E4DF]">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#525252]">
                LIVE REALTIME TIMELINE
              </p>
              <div className="space-y-2">
                {TIMELINE_STEPS.map((step) => {
                  const stepOrder = TIMELINE_ORDER[step.key] ?? 0;
                  const reached = currentRank >= stepOrder;
                  const isCurrent =
                    activeIncident.status === step.key ||
                    (step.key === 'REROUTED' &&
                      activeIncident.status === 'FALLBACK_TRAUMA');

                  return (
                    <div
                      key={step.key}
                      className={`border px-3.5 py-2.5 flex items-center justify-between gap-2 font-mono text-xs ${
                        isCurrent
                          ? 'border-[#0B0B0C] bg-[#F3F2EE] font-semibold'
                          : reached
                            ? 'border-[#D4D3CE] bg-white text-[#0B0B0C]'
                            : 'border-[#E5E4DF] bg-[#FAFAFA] text-[#A3A3A3]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            reached ? 'text-[#16A34A]' : 'text-[#D4D3CE]'
                          }`}
                          strokeWidth={2}
                        />
                        <span className="truncate">{step.label}</span>
                      </span>
                      <span className="text-[11px] shrink-0">{step.key}</span>
                    </div>
                  );
                })}
              </div>

              {activeHospital && (
                <div className="border border-[#16A34A] bg-[#F0FDF4] px-3.5 py-2.5 font-mono text-xs text-[#166534] space-y-1">
                  <div className="font-semibold break-words">
                    DESTINATION: {activeHospital.name}
                  </div>
                  {activeHospital.address && (
                    <div className="font-sans text-[11px] text-[#166534] break-words">
                      {activeHospital.address}
                    </div>
                  )}
                  {activeHospital.phone && sanitizeTel(activeHospital.phone) && (
                    <div className="text-[11px]">
                      ER:{' '}
                      <a
                        href={`tel:${sanitizeTel(activeHospital.phone)}`}
                        className="underline"
                      >
                        {activeHospital.phone}
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (activeIncident?.id) {
                  confirmedRef.current.delete(activeIncident.id);
                }
                setActiveIncidentId(null);
                setCountdown(15);
              }}
              className="w-full min-h-[44px] border border-[#D4D3CE] py-2.5 px-4 font-mono text-xs text-[#0B0B0C] hover:border-[#0B0B0C] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
              Start Fresh Simulation
            </button>
          </section>
        )}
      </main>
    </div>
  );
}

export default function RiderPage() {
  return (
    <AuthGuard allowedRoles={['rider']}>
      <RiderConsole />
    </AuthGuard>
  );
}
