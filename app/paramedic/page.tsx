'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  MicOff,
  Navigation,
  Nfc,
  Phone,
  Plus,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  ClinicalHeader,
  SeverityBadge,
  StatusBadge,
} from '@/components/ClinicalHeader';
import { AuthGuard } from '@/components/AuthGuard';
import { IncidentStepper } from '@/components/IncidentStepper';
import { sanitizeTel } from '@/lib/api-helpers';
import { QUICK_SYMPTOM_OPTIONS } from '@/lib/symptom-detector';
import {
  evaluateTriage,
  haversineDistanceKm,
  matchHospitalCandidates,
} from '@/lib/triage';
import { usePulseRealtime } from '@/lib/use-pulse-realtime';
import type {
  Ambulance,
  Hospital,
  Incident,
  IncidentStatus,
} from '@/lib/types';

const RouteMap = dynamic(() => import('@/components/RouteMap'), {
  ssr: false,
  loading: () => (
    <div className="border border-zinc-200 rounded-sm bg-[#F4F4F5] h-[280px] sm:h-[360px] p-4 flex flex-col justify-between">
      <div className="h-5 w-44 bg-white rounded-sm animate-pulse" />
      <div className="h-48 w-full bg-zinc-200/70 rounded-sm animate-pulse" />
      <div className="h-6 w-full bg-white rounded-sm animate-pulse" />
    </div>
  ),
});

interface DemoProfileOption {
  id: string;
  full_name: string;
  nfc_uid: string | null;
}

interface BootstrapResponse {
  hospitals: Hospital[];
  ambulances: Ambulance[];
  active_incidents: Incident[];
  demo_profiles: DemoProfileOption[];
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: (ev: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: () => void;
  onend: () => void;
  start: () => void;
  abort: () => void;
}

const PRE_IDENTIFIED_STATUSES = new Set<IncidentStatus>([
  'PRE_ALERT',
  'DISPATCHED',
  'ASSIGNED',
]);

const ROUTING_STATUSES = new Set<IncidentStatus>([
  'ROUTING',
  'REROUTED',
  'LOCKED',
  'FALLBACK_TRAUMA',
]);

const NFC_TEST_TAGS = ['NFC-STABLE-01', 'NFC-CRIT-02', 'NFC-BLEED-03'] as const;

type ThresholdLevel = 'normal' | 'amber' | 'critical';

interface VitalThreshold {
  level: ThresholdLevel;
  label: string;
}

function thresholdClasses(level: ThresholdLevel): {
  box: string;
  label: string;
} {
  if (level === 'critical') {
    return {
      box: 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]',
      label: 'text-[#DC2626] font-semibold',
    };
  }
  if (level === 'amber') {
    return {
      box: 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]',
      label: 'text-[#92400E] font-medium',
    };
  }
  return {
    box: 'border-[#D4D3CE] bg-white text-[#0B0B0C]',
    label: 'text-[#737373]',
  };
}

function parseVitalInput(
  raw: string,
  min: number,
  max: number
): number | null {
  if (raw.trim() === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function getHrStatus(hr: number | null): VitalThreshold {
  if (hr === null) return { level: 'amber', label: 'Enter 0–300' };
  if (hr < 50) return { level: 'critical', label: 'Bradycardia' };
  if (hr > 120) return { level: 'critical', label: 'Severe Tachycardia' };
  if (hr > 100) return { level: 'amber', label: 'Elevated' };
  return { level: 'normal', label: 'Normal' };
}

function getSbpStatus(sbp: number | null): VitalThreshold {
  if (sbp === null) return { level: 'amber', label: 'Enter 0–350' };
  if (sbp < 90) return { level: 'critical', label: 'Hypotension / Shock' };
  if (sbp <= 99) return { level: 'amber', label: 'Borderline' };
  if (sbp > 180) return { level: 'amber', label: 'Hypertensive' };
  return { level: 'normal', label: 'Normal' };
}

function getSpo2Status(spo2: number | null): VitalThreshold {
  if (spo2 === null) return { level: 'amber', label: 'Enter 0–100' };
  if (spo2 < 90) return { level: 'critical', label: 'Severe Hypoxia' };
  if (spo2 <= 94) return { level: 'amber', label: 'Low O₂' };
  return { level: 'normal', label: 'Normal' };
}

function getGcsStatus(gcs: number | null): VitalThreshold {
  if (gcs === null) return { level: 'amber', label: 'Enter 3–15' };
  if (gcs <= 8) return { level: 'critical', label: 'Coma / Airway Risk' };
  if (gcs <= 12) return { level: 'amber', label: 'Altered Mental State' };
  return { level: 'normal', label: 'Normal' };
}

function getShockIndexStatus(si: number | null): VitalThreshold {
  if (si === null) return { level: 'amber', label: 'Awaiting HR & SBP' };
  if (si >= 1.0) return { level: 'critical', label: 'Critical' };
  if (si >= 0.8) return { level: 'amber', label: 'Elevated' };
  return { level: 'normal', label: 'Normal' };
}

function ParamedicConsole() {
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [ambulances, setAmbulances] = useState<Ambulance[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Identify state
  const [nfcNote, setNfcNote] = useState<string | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualBlood, setManualBlood] = useState('O+');
  const [manualAllergies, setManualAllergies] = useState('');

  // Triage & symptom form state (safe strings so clearing an input never glitches to 0)
  const [hrInput, setHrInput] = useState('88');
  const [sbpInput, setSbpInput] = useState('118');
  const [spo2Input, setSpo2Input] = useState('97');
  const [gcsInput, setGcsInput] = useState('15');
  const [heavyBleeding, setHeavyBleeding] = useState(false);
  const [headInjury, setHeadInjury] = useState(false);
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [symptomsText, setSymptomsText] = useState('');
  const [speechSupported, setSpeechSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [triageOpenWhenRouted, setTriageOpenWhenRouted] = useState(false);

  const speechRef = useRef<SpeechRecognitionLike | null>(null);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/demo/bootstrap', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Bootstrap failed (${res.status})`);
      const data = (await res.json()) as BootstrapResponse;
      setHospitals(data.hospitals ?? []);
      setAmbulances(data.ambulances ?? []);
      const list = data.active_incidents ?? [];
      setIncidents(list);
      setSelectedId((prev) => {
        if (prev && list.some((i) => i.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, []);

  const realtimeConnected = usePulseRealtime(
    'paramedic-realtime',
    refreshBootstrap
  );

  useEffect(() => {
    const w = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    if (w.SpeechRecognition || w.webkitSpeechRecognition) {
      setSpeechSupported(true);
    }
    return () => {
      speechRef.current?.abort();
      speechRef.current = null;
    };
  }, []);

  const activeIncident = useMemo(
    () => incidents.find((i) => i.id === selectedId) ?? null,
    [incidents, selectedId]
  );

  const hospitalMap = useMemo(() => {
    const map = new Map<string, Hospital>();
    for (const h of hospitals) map.set(h.id, h);
    return map;
  }, [hospitals]);

  const activeHospital = activeIncident?.active_hospital_id
    ? (hospitalMap.get(activeIncident.active_hospital_id) ?? null)
    : null;

  const assignedAmbulance = useMemo(() => {
    if (!activeIncident?.ambulance_id) return null;
    return ambulances.find((a) => a.id === activeIncident.ambulance_id) ?? null;
  }, [ambulances, activeIncident]);

  const fallbackCandidates = useMemo(() => {
    if (!activeIncident?.hospital_candidates) return [];
    return activeIncident.hospital_candidates
      .map((id) => hospitalMap.get(id))
      .filter((h): h is Hospital => Boolean(h));
  }, [activeIncident, hospitalMap]);

  const parsedHr = useMemo(() => parseVitalInput(hrInput, 0, 300), [hrInput]);
  const parsedSbp = useMemo(
    () => parseVitalInput(sbpInput, 0, 350),
    [sbpInput]
  );
  const parsedSpo2 = useMemo(
    () => parseVitalInput(spo2Input, 0, 100),
    [spo2Input]
  );
  const parsedGcs = useMemo(() => parseVitalInput(gcsInput, 3, 15), [gcsInput]);

  const vitalsValid =
    parsedHr !== null &&
    parsedSbp !== null &&
    parsedSpo2 !== null &&
    parsedGcs !== null;

  const liveShockIndex = useMemo(() => {
    if (parsedHr === null || parsedSbp === null || parsedSbp <= 0) return null;
    return Number((parsedHr / parsedSbp).toFixed(2));
  }, [parsedHr, parsedSbp]);

  const hrThreshold = useMemo(() => getHrStatus(parsedHr), [parsedHr]);
  const sbpThreshold = useMemo(() => getSbpStatus(parsedSbp), [parsedSbp]);
  const spo2Threshold = useMemo(() => getSpo2Status(parsedSpo2), [parsedSpo2]);
  const gcsThreshold = useMemo(() => getGcsStatus(parsedGcs), [parsedGcs]);
  const siThreshold = useMemo(
    () => getShockIndexStatus(liveShockIndex),
    [liveShockIndex]
  );

  const liveTriagePreview = useMemo(() => {
    return evaluateTriage({
      hr: parsedHr ?? 80,
      sbp: parsedSbp ?? 120,
      spo2: parsedSpo2 ?? 98,
      gcs: parsedGcs ?? 15,
      heavy_bleeding: heavyBleeding,
      head_injury: headInjury,
      symptoms_text: symptomsText,
      selected_symptoms: selectedSymptoms,
    });
  }, [
    parsedHr,
    parsedSbp,
    parsedSpo2,
    parsedGcs,
    heavyBleeding,
    headInjury,
    symptomsText,
    selectedSymptoms,
  ]);

  const liveHospitalPreview = useMemo(() => {
    if (!activeIncident || hospitals.length === 0) return null;
    const matched = matchHospitalCandidates(
      hospitals,
      liveTriagePreview.required_capabilities,
      activeIncident.crash_lat,
      activeIncident.crash_lng,
      4
    );
    const closestAny = hospitals
      .map((h) => ({
        hospital: h,
        dist: haversineDistanceKm(
          activeIncident.crash_lat,
          activeIncident.crash_lng,
          h.lat,
          h.lng
        ),
      }))
      .sort((a, b) => a.dist - b.dist)[0];

    const top = matched[0] ?? null;
    const bypassed =
      top && closestAny && closestAny.hospital.id !== top.hospital.id
        ? closestAny.hospital.name
        : null;

    return { top, bypassed };
  }, [activeIncident, hospitals, liveTriagePreview]);

  function handleToggleSymptom(id: string) {
    setSelectedSymptoms((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      if (!exists) {
        const opt = QUICK_SYMPTOM_OPTIONS.find((o) => o.id === id);
        if (opt?.heavy_bleeding) setHeavyBleeding(true);
        if (opt?.head_injury) setHeadInjury(true);
      }
      return next;
    });
  }

  function handleVoiceInput() {
    if (listening && speechRef.current) {
      speechRef.current.abort();
      speechRef.current = null;
      setListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    speechRef.current = rec;
    setListening(true);

    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setSymptomsText((prev) =>
          prev.trim() ? `${prev.trim()}, ${transcript}` : transcript
        );
      }
    };
    rec.onerror = () => {
      speechRef.current = null;
      setListening(false);
    };
    rec.onend = () => {
      speechRef.current = null;
      setListening(false);
    };
    rec.start();
  }

  async function handleNewStandaloneCase() {
    setErrorMsg(null);
    setBusyAction('new-case');
    try {
      const res = await fetch('/api/incidents/standalone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ crash_lat: 12.823, crash_lng: 80.0444 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to create case');
      await refreshBootstrap();
      if (data.incident?.id) {
        setSelectedId(data.incident.id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creating case');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleIdentifyNfc(uid: string) {
    if (!activeIncident) return;
    setErrorMsg(null);
    setBusyAction(`nfc-${uid}`);
    try {
      const res = await fetch(`/api/incidents/${activeIncident.id}/identify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nfc_uid: uid,
          paramedic_id: 'PARAMEDIC-108-01',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'NFC identification failed');
      await refreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'NFC identify failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleWebNfcScan() {
    setNfcNote(null);
    const NdefCtor = (
      window as unknown as {
        NDEFReader?: new () => {
          scan: () => Promise<void>;
          addEventListener: (
            event: string,
            cb: (ev: { serialNumber?: string }) => void
          ) => void;
        };
      }
    ).NDEFReader;

    if (!NdefCtor) {
      setNfcNote(
        'Web NFC (NDEFReader) is only supported in Chrome on Android over HTTPS. Use the quick-test NFC chips below on desktop.'
      );
      return;
    }

    try {
      const reader = new NdefCtor();
      await reader.scan();
      setNfcNote('NFC reader active — tap rider wristband or helmet tag.');
      reader.addEventListener('reading', (event) => {
        if (event.serialNumber) {
          handleIdentifyNfc(event.serialNumber);
        }
      });
    } catch (err) {
      setNfcNote(
        err instanceof Error
          ? `NFC scan unavailable: ${err.message}`
          : 'NFC scan unavailable on this device.'
      );
    }
  }

  async function handleIdentifyCode(e: React.FormEvent) {
    e.preventDefault();
    if (!activeIncident || !codeInput.trim()) return;
    setErrorMsg(null);
    setBusyAction('code');
    try {
      const res = await fetch(`/api/incidents/${activeIncident.id}/identify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          incident_code: codeInput.trim(),
          paramedic_id: 'PARAMEDIC-108-01',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Code verification failed');
      setCodeInput('');
      await refreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Code identify failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleManualPatient(e: React.FormEvent) {
    e.preventDefault();
    if (!activeIncident) return;
    setErrorMsg(null);
    setBusyAction('manual');
    try {
      const allergiesArr = manualAllergies
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch(
        `/api/incidents/${activeIncident.id}/manual-patient`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            manual_patient: {
              full_name: manualName.trim() || 'Unidentified Trauma Patient',
              blood_group: manualBlood.trim() || 'Unknown',
              allergies: allergiesArr,
            },
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Manual intake failed');
      await refreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Manual intake failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSubmitTriage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeIncident) return;
    if (
      parsedHr === null ||
      parsedSbp === null ||
      parsedSpo2 === null ||
      parsedGcs === null
    ) {
      setErrorMsg(
        'Enter valid numeric vitals: HR (0–300), SBP (0–350), SpO2 (0–100), GCS (3–15).'
      );
      return;
    }

    setErrorMsg(null);
    setBusyAction('triage');
    try {
      const res = await fetch(`/api/incidents/${activeIncident.id}/triage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vitals: {
            hr: parsedHr,
            sbp: parsedSbp,
            spo2: parsedSpo2,
            gcs: parsedGcs,
            heavy_bleeding: heavyBleeding,
            head_injury: headInjury,
            symptoms_text: symptomsText.trim() || undefined,
            selected_symptoms:
              selectedSymptoms.length > 0 ? selectedSymptoms : undefined,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Triage submission failed');
      setTriageOpenWhenRouted(false);
      await refreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Triage failed');
    } finally {
      setBusyAction(null);
    }
  }

  const patientDisplay = useMemo(() => {
    if (!activeIncident) return null;
    if (activeIncident.patient_summary) {
      return {
        full_name: activeIncident.patient_summary.full_name,
        blood_group: activeIncident.patient_summary.blood_group,
        allergies: activeIncident.patient_summary.allergies ?? [],
        contraindicated_meds:
          activeIncident.patient_summary.contraindicated_meds ?? [],
        emergency_contact: activeIncident.patient_summary.emergency_contact,
      };
    }
    if (activeIncident.manual_patient) {
      return {
        full_name:
          activeIncident.manual_patient.full_name ?? 'Manual Intake Patient',
        blood_group: activeIncident.manual_patient.blood_group ?? 'Unknown',
        allergies: activeIncident.manual_patient.allergies ?? [],
        contraindicated_meds: [],
        emergency_contact: null,
      };
    }
    return null;
  }, [activeIncident]);

  const hasSevereAllergy =
    (patientDisplay?.allergies?.length ?? 0) > 0 ||
    (patientDisplay?.contraindicated_meds?.length ?? 0) > 0;

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#0B0B0C] flex flex-col overflow-x-hidden">
      <ClinicalHeader
        title="Paramedic Console"
        subtitle="108 Unit · Mode A (Dispatch) & Mode B (Standalone)"
        realtimeConnected={realtimeConnected}
      />

      <div className="max-w-7xl w-full mx-auto px-4 sm:px-5 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1">
        {/* Left Inbox: Active Incidents */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[#E4E4E7]">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A] tabular-nums">
                ACTIVE INCIDENTS ({incidents.length})
              </h2>
              <button
                type="button"
                onClick={handleNewStandaloneCase}
                disabled={busyAction === 'new-case'}
                className="inline-flex items-center gap-1.5 min-h-[38px] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm px-3 py-1.5 font-mono text-xs hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                {busyAction === 'new-case' ? 'Creating...' : 'New Standalone Case'}
              </button>
            </div>

            {loading ? (
              <div className="space-y-2.5 py-2">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-20 border border-zinc-200 bg-[#F4F4F5] rounded-sm animate-pulse"
                  />
                ))}
              </div>
            ) : incidents.length === 0 ? (
              <p className="font-mono text-xs text-[#71717A] py-6 text-center">
                No active incidents. Click &ldquo;+ New Standalone Case&rdquo; to
                start Mode B.
              </p>
            ) : (
              <div className="space-y-2 max-h-[540px] overflow-y-auto">
                {incidents.map((inc) => {
                  const isSelected = inc.id === selectedId;
                  return (
                    <button
                      key={inc.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(inc.id);
                        setTriageOpenWhenRouted(false);
                      }}
                      className={`w-full text-left border rounded-sm p-3.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#0B0B0C] bg-[#F4F4F5]'
                          : 'border-[#E4E4E7] bg-white hover:border-[#71717A]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[#0B0B0C] tabular-nums">
                          {inc.incident_code
                            ? `CODE ${inc.incident_code}`
                            : `ID ${inc.id.slice(0, 8).toUpperCase()}`}
                        </span>
                        <StatusBadge status={inc.status} />
                      </div>
                      <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-[#71717A] tabular-nums">
                        <span>
                          {inc.crash_lat.toFixed(4)}, {inc.crash_lng.toFixed(4)}
                        </span>
                        {inc.vitals?.severity && (
                          <SeverityBadge severity={inc.vitals.severity} />
                        )}
                      </div>
                      {inc.crash_address && (
                        <p className="mt-1 text-[11px] text-[#71717A] break-words">
                          {inc.crash_address}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="lg:col-span-8 space-y-5 min-w-0">
          {errorMsg && (
            <div
              role="alert"
              className="border border-[#DC2626] bg-white rounded-sm px-4 py-3 flex items-center justify-between gap-3"
            >
              <span className="font-mono text-xs text-[#DC2626] break-words">
                {errorMsg}
              </span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="font-mono text-xs text-[#0B0B0C] underline cursor-pointer shrink-0"
              >
                DISMISS
              </button>
            </div>
          )}

          {!activeIncident ? (
            <div className="border border-zinc-200 bg-white rounded-sm p-10 text-center">
              <p className="font-mono text-xs text-[#71717A]">
                SELECT AN INCIDENT OR CREATE A NEW STANDALONE CASE
              </p>
            </div>
          ) : (
            <>
              {/* Active Case Header */}
              <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-sm font-semibold tabular-nums">
                      {activeIncident.incident_code
                        ? `INCIDENT ${activeIncident.incident_code}`
                        : `CASE ${activeIncident.id.slice(0, 8).toUpperCase()}`}
                    </span>
                    <StatusBadge status={activeIncident.status} />
                    {activeIncident.vitals?.severity && (
                      <SeverityBadge severity={activeIncident.vitals.severity} />
                    )}
                  </div>
                  <p className="mt-1 font-mono text-xs text-[#71717A] tabular-nums">
                    CRASH: {activeIncident.crash_lat.toFixed(5)},{' '}
                    {activeIncident.crash_lng.toFixed(5)}
                    {activeIncident.intake_mode &&
                      ` · INTAKE: ${activeIncident.intake_mode.toUpperCase()}`}
                  </p>
                  {activeIncident.crash_address && (
                    <p className="mt-1 text-xs font-medium text-[#0B0B0C] break-words">
                      {activeIncident.crash_address}
                    </p>
                  )}
                </div>
              </section>

              {/* Golden-Hour Progress Stepper */}
              <IncidentStepper
                status={activeIncident.status}
                rejectReason={activeIncident.reject_reason}
              />

              {/* 1. Identify Patient Panel (before IDENTIFIED) */}
              {PRE_IDENTIFIED_STATUSES.has(activeIncident.status) && (
                <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-5">
                  <div className="border-b border-[#E4E4E7] pb-3">
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                      PATIENT INTAKE VERIFICATION
                    </p>
                    <h2 className="text-sm font-semibold text-[#0B0B0C] mt-0.5">
                      Step 1 — Identify Patient
                    </h2>
                  </div>

                  {/* NFC Tap + Quick-Test Chips */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleWebNfcScan}
                        className="inline-flex items-center gap-2 min-h-[44px] border border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm px-3.5 py-2 font-mono text-xs hover:bg-zinc-800 cursor-pointer"
                      >
                        <Nfc className="w-4 h-4" strokeWidth={1.75} />
                        Tap NFC Tag (Web NFC)
                      </button>
                      <span className="font-mono text-[11px] text-[#71717A]">
                        QUICK TEST TAGS:
                      </span>
                      {NFC_TEST_TAGS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => handleIdentifyNfc(tag)}
                          disabled={busyAction !== null}
                          className="min-h-[38px] border border-[#E4E4E7] bg-[#F4F4F5] rounded-sm px-2.5 py-1.5 font-mono text-xs text-[#0B0B0C] hover:border-[#0B0B0C] disabled:opacity-50 cursor-pointer"
                        >
                          {busyAction === `nfc-${tag}` ? '...' : tag}
                        </button>
                      ))}
                    </div>
                    {nfcNote && (
                      <p className="font-mono text-[11px] text-[#71717A] bg-[#F4F4F5] border border-[#E4E4E7] rounded-sm px-3 py-2 break-words">
                        {nfcNote}
                      </p>
                    )}
                  </div>

                  {/* 6-Digit Code Entry */}
                  <form
                    onSubmit={handleIdentifyCode}
                    className="pt-3 border-t border-[#E4E4E7] space-y-2"
                  >
                    <label
                      htmlFor="paramedic-code-input"
                      className="block font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]"
                    >
                      6-Digit Dispatch Code
                    </label>
                    <div className="flex gap-2 max-w-md">
                      <input
                        id="paramedic-code-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={codeInput}
                        onChange={(e) =>
                          setCodeInput(e.target.value.replace(/\D/g, ''))
                        }
                        placeholder="000000"
                        className="flex-1 min-h-[44px] border border-[#E4E4E7] rounded-sm px-3 py-2 font-mono text-sm tracking-[0.2em] tabular-nums bg-white focus:outline-none focus:border-[#0B0B0C]"
                      />
                      <button
                        type="submit"
                        disabled={
                          busyAction === 'code' || codeInput.length < 6
                        }
                        className="min-h-[44px] border border-[#0B0B0C] bg-white rounded-sm px-4 py-2 font-mono text-xs text-[#0B0B0C] hover:bg-[#0B0B0C] hover:text-white disabled:opacity-40 cursor-pointer"
                      >
                        {busyAction === 'code' ? '...' : 'VERIFY'}
                      </button>
                    </div>
                  </form>

                  {/* Collapsible Manual Intake Fallback */}
                  <div className="border-t border-[#E4E4E7] pt-3">
                    <button
                      type="button"
                      onClick={() => setManualOpen((o) => !o)}
                      className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#71717A] hover:text-[#0B0B0C] cursor-pointer"
                    >
                      {manualOpen
                        ? '▾ Hide Manual Patient Fallback'
                        : '▸ Unidentified Patient? Open Manual Intake Fallback'}
                    </button>

                    {manualOpen && (
                      <form
                        onSubmit={handleManualPatient}
                        className="mt-3 space-y-2.5 max-w-lg"
                      >
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label
                              htmlFor="paramedic-manual-name"
                              className="sr-only"
                            >
                              Patient Full Name
                            </label>
                            <input
                              id="paramedic-manual-name"
                              type="text"
                              maxLength={120}
                              value={manualName}
                              onChange={(e) => setManualName(e.target.value)}
                              placeholder="Full name / Unknown"
                              className="w-full min-h-[38px] border border-[#E4E4E7] rounded-sm px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:border-[#0B0B0C]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="paramedic-manual-blood"
                              className="sr-only"
                            >
                              Blood Group
                            </label>
                            <input
                              id="paramedic-manual-blood"
                              type="text"
                              maxLength={16}
                              value={manualBlood}
                              onChange={(e) => setManualBlood(e.target.value)}
                              placeholder="Blood group (e.g. O-)"
                              className="w-full min-h-[38px] border border-[#E4E4E7] rounded-sm px-2.5 py-1.5 font-mono text-xs bg-white focus:outline-none focus:border-[#0B0B0C]"
                            />
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <label
                            htmlFor="paramedic-manual-allergies"
                            className="sr-only"
                          >
                            Allergies
                          </label>
                          <input
                            id="paramedic-manual-allergies"
                            type="text"
                            maxLength={300}
                            value={manualAllergies}
                            onChange={(e) => setManualAllergies(e.target.value)}
                            placeholder="Allergies (comma-separated)"
                            className="flex-1 min-h-[40px] border border-[#E4E4E7] rounded-sm px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:border-[#0B0B0C]"
                          />
                          <button
                            type="submit"
                            disabled={busyAction === 'manual'}
                            className="min-h-[40px] border border-[#0B0B0C] bg-white rounded-sm px-3 py-1.5 font-mono text-xs text-[#0B0B0C] hover:bg-[#0B0B0C] hover:text-white disabled:opacity-40 cursor-pointer"
                          >
                            {busyAction === 'manual' ? '...' : 'SAVE'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </section>
              )}

              {/* 2. Medical Alert Banner (once identified) */}
              {patientDisplay && (
                <section
                  className={`border p-4 ${
                    hasSevereAllergy
                      ? 'border-[#DC2626] bg-[#FEF2F2]'
                      : 'border-[#0B0B0C] bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert
                        className={`w-5 h-5 mt-0.5 shrink-0 ${
                          hasSevereAllergy ? 'text-[#DC2626]' : 'text-[#0B0B0C]'
                        }`}
                        strokeWidth={1.75}
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="text-sm font-semibold text-[#0B0B0C]">
                            {patientDisplay.full_name}
                          </h3>
                          <span className="font-mono text-xs font-semibold px-2 py-0.5 border border-[#0B0B0C] bg-white">
                            BLOOD: {patientDisplay.blood_group}
                          </span>
                        </div>
                        {patientDisplay.emergency_contact && (
                          <p className="font-mono text-[11px] text-[#525252] mt-1">
                            ICE: {patientDisplay.emergency_contact}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-[#D4D3CE] grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
                    <div>
                      <span className="text-[#525252]">ALLERGIES: </span>
                      <span
                        className={
                          patientDisplay.allergies.length > 0
                            ? 'font-semibold text-[#DC2626]'
                            : 'text-[#0B0B0C]'
                        }
                      >
                        {patientDisplay.allergies.length > 0
                          ? patientDisplay.allergies.join(', ')
                          : 'None reported'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#525252]">CONTRAINDICATED: </span>
                      <span
                        className={
                          patientDisplay.contraindicated_meds.length > 0
                            ? 'font-semibold text-[#DC2626]'
                            : 'text-[#0B0B0C]'
                        }
                      >
                        {patientDisplay.contraindicated_meds.length > 0
                          ? patientDisplay.contraindicated_meds.join(', ')
                          : 'None'}
                      </span>
                    </div>
                  </div>
                </section>
              )}

              {/* 3. Triage Decision-Support Form (auto-collapses once routed so Map sits above the fold) */}
              {(() => {
                const isRouted = ROUTING_STATUSES.has(activeIncident.status);
                const triageExpanded = !isRouted || triageOpenWhenRouted;
                return (
                  <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-4">
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 ${
                        triageExpanded ? 'border-b border-[#E4E4E7] pb-3' : ''
                      }`}
                    >
                      <div>
                        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                          RULE-BASED CLINICAL DECISION SUPPORT
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <h2 className="text-sm font-semibold text-[#0B0B0C]">
                            Step 2 — Vitals &amp; Triage
                          </h2>
                          {isRouted && activeIncident.vitals?.severity && (
                            <SeverityBadge
                              severity={activeIncident.vitals.severity}
                            />
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isRouted ? (
                          <button
                            type="button"
                            onClick={() =>
                              setTriageOpenWhenRouted((prev) => !prev)
                            }
                            className="min-h-[36px] border border-[#E4E4E7] bg-[#FAFAFA] rounded-sm px-3 py-1.5 font-mono text-[11px] text-[#0B0B0C] hover:border-[#0B0B0C] cursor-pointer"
                          >
                            {triageExpanded
                              ? 'Collapse Vitals ▲'
                              : 'Edit / Re-Triage Vitals ▼'}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSymptoms([
                                  'head_trauma',
                                  'severe_bleeding',
                                ]);
                                setSymptomsText(
                                  'Unconscious after two-wheeler collision, heavy bleeding from forehead'
                                );
                                setHeadInjury(true);
                                setHeavyBleeding(true);
                              }}
                              className="border border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm px-2.5 py-1.5 font-mono text-[11px] hover:bg-zinc-800 cursor-pointer"
                            >
                              Head Trauma + Bleed
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSymptoms(['minor_injury']);
                                setSymptomsText(
                                  'Minor ankle sprain, alert and talking'
                                );
                                setHeadInjury(false);
                                setHeavyBleeding(false);
                                setHrInput('78');
                                setSbpInput('122');
                                setSpo2Input('98');
                                setGcsInput('15');
                              }}
                              className="border border-[#E4E4E7] bg-[#F4F4F5] rounded-sm px-2.5 py-1.5 font-mono text-[11px] hover:border-[#0B0B0C] cursor-pointer"
                            >
                              Minor Sprain
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setHrInput('78');
                                setSbpInput('122');
                                setSpo2Input('98');
                                setGcsInput('15');
                                setHeavyBleeding(false);
                                setHeadInjury(false);
                              }}
                              className="border border-[#E4E4E7] bg-[#F4F4F5] rounded-sm px-2.5 py-1.5 font-mono text-[11px] hover:border-[#0B0B0C] cursor-pointer"
                            >
                              Load Stable Vitals
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setHrInput('132');
                                setSbpInput('84');
                                setSpo2Input('88');
                                setGcsInput('10');
                                setHeavyBleeding(true);
                                setHeadInjury(false);
                              }}
                              className="border border-[#DC2626] text-[#DC2626] bg-white rounded-sm px-2.5 py-1.5 font-mono text-[11px] hover:bg-[#FEF2F2] cursor-pointer"
                            >
                              Load Critical Vitals
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {triageExpanded && (
                      <form
                        onSubmit={handleSubmitTriage}
                        className="space-y-4"
                      >
                        {/* Symptoms & Clinical Presentation */}
                        <div className="border border-[#E4E4E7] bg-[#FAFAFA] rounded-sm p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#71717A]">
                              Symptoms &amp; Clinical Presentation (0ms Rule Engine)
                            </span>
                            {speechSupported && (
                              <button
                                type="button"
                                onClick={handleVoiceInput}
                                className={`inline-flex items-center gap-1.5 border rounded-sm px-2.5 py-1.5 font-mono text-[11px] cursor-pointer ${
                                  listening
                                    ? 'border-[#DC2626] text-[#DC2626] bg-white'
                                    : 'border-[#E4E4E7] bg-white text-[#0B0B0C] hover:border-[#0B0B0C]'
                                }`}
                              >
                                {listening ? (
                                  <>
                                    <MicOff className="w-3 h-3" /> Stop Voice
                                  </>
                                ) : (
                                  <>
                                    <Mic className="w-3 h-3" /> Voice Input
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {QUICK_SYMPTOM_OPTIONS.map((opt) => {
                              const active = selectedSymptoms.includes(opt.id);
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => handleToggleSymptom(opt.id)}
                                  className={`border rounded-sm px-2.5 py-1.5 font-mono text-[11px] transition-colors cursor-pointer ${
                                    active
                                      ? 'border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA]'
                                      : 'border-[#E4E4E7] bg-white text-[#0B0B0C] hover:border-[#0B0B0C]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>

                          <div>
                            <label
                              htmlFor="paramedic-symptoms-text"
                              className="block font-mono text-[11px] text-[#71717A] mb-1"
                            >
                              Enter Patient Symptoms / Scene Notes
                            </label>
                            <textarea
                              id="paramedic-symptoms-text"
                              rows={2}
                              maxLength={1000}
                              value={symptomsText}
                              onChange={(e) => setSymptomsText(e.target.value)}
                              placeholder="e.g. Unconscious after two-wheeler collision, heavy bleeding from forehead, shallow breathing..."
                              className="w-full border border-[#E4E4E7] rounded-sm bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#0B0B0C]"
                            />
                          </div>
                        </div>

                        {/* Vitals Grid with Live Threshold Highlights */}
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums">
                          <div>
                            <label
                              htmlFor="vital-hr"
                              className="block font-mono text-[11px] text-[#71717A] mb-1"
                            >
                              HR (bpm)
                            </label>
                            <input
                              id="vital-hr"
                              type="number"
                              min={0}
                              max={300}
                              value={hrInput}
                              onChange={(e) => setHrInput(e.target.value)}
                              className={`w-full min-h-[40px] border rounded-sm px-2.5 py-1.5 font-mono text-sm tabular-nums focus:outline-none focus:border-[#0B0B0C] ${
                                thresholdClasses(hrThreshold.level).box
                              }`}
                            />
                            <p
                              className={`font-mono text-[10px] mt-1 ${
                                thresholdClasses(hrThreshold.level).label
                              }`}
                            >
                              {hrThreshold.label}
                            </p>
                          </div>
                          <div>
                            <label
                              htmlFor="vital-sbp"
                              className="block font-mono text-[11px] text-[#71717A] mb-1"
                            >
                              SBP (mmHg)
                            </label>
                            <input
                              id="vital-sbp"
                              type="number"
                              min={0}
                              max={350}
                              value={sbpInput}
                              onChange={(e) => setSbpInput(e.target.value)}
                              className={`w-full min-h-[40px] border rounded-sm px-2.5 py-1.5 font-mono text-sm tabular-nums focus:outline-none focus:border-[#0B0B0C] ${
                                thresholdClasses(sbpThreshold.level).box
                              }`}
                            />
                            <p
                              className={`font-mono text-[10px] mt-1 ${
                                thresholdClasses(sbpThreshold.level).label
                              }`}
                            >
                              {sbpThreshold.label}
                            </p>
                          </div>
                          <div>
                            <label
                              htmlFor="vital-spo2"
                              className="block font-mono text-[11px] text-[#71717A] mb-1"
                            >
                              SpO2 (%)
                            </label>
                            <input
                              id="vital-spo2"
                              type="number"
                              min={0}
                              max={100}
                              value={spo2Input}
                              onChange={(e) => setSpo2Input(e.target.value)}
                              className={`w-full min-h-[40px] border rounded-sm px-2.5 py-1.5 font-mono text-sm tabular-nums focus:outline-none focus:border-[#0B0B0C] ${
                                thresholdClasses(spo2Threshold.level).box
                              }`}
                            />
                            <p
                              className={`font-mono text-[10px] mt-1 ${
                                thresholdClasses(spo2Threshold.level).label
                              }`}
                            >
                              {spo2Threshold.label}
                            </p>
                          </div>
                          <div>
                            <label
                              htmlFor="vital-gcs"
                              className="block font-mono text-[11px] text-[#71717A] mb-1"
                            >
                              GCS (3–15)
                            </label>
                            <input
                              id="vital-gcs"
                              type="number"
                              min={3}
                              max={15}
                              value={gcsInput}
                              onChange={(e) => setGcsInput(e.target.value)}
                              className={`w-full min-h-[40px] border rounded-sm px-2.5 py-1.5 font-mono text-sm tabular-nums focus:outline-none focus:border-[#0B0B0C] ${
                                thresholdClasses(gcsThreshold.level).box
                              }`}
                            />
                            <p
                              className={`font-mono text-[10px] mt-1 ${
                                thresholdClasses(gcsThreshold.level).label
                              }`}
                            >
                              {gcsThreshold.label}
                            </p>
                          </div>
                          <div className="col-span-2 sm:col-span-1">
                            <span className="block font-mono text-[10px] text-[#71717A] mb-1">
                              SHOCK INDEX (HR ÷ SBP)
                            </span>
                            <div
                              className={`min-h-[40px] border rounded-sm px-2.5 py-1.5 font-mono text-sm font-semibold tabular-nums flex items-center ${
                                thresholdClasses(siThreshold.level).box
                              }`}
                            >
                              {liveShockIndex !== null
                                ? liveShockIndex.toFixed(2)
                                : 'N/A'}
                            </div>
                            <p
                              className={`font-mono text-[10px] mt-1 ${
                                thresholdClasses(siThreshold.level).label
                              }`}
                            >
                              {siThreshold.label}
                            </p>
                          </div>
                        </div>

                        {/* Checkboxes */}
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <label
                            className={`inline-flex items-center gap-2 min-h-[40px] border rounded-sm px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                              heavyBleeding
                                ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626] font-semibold'
                                : 'border-[#E4E4E7] bg-white text-[#0B0B0C]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={heavyBleeding}
                              onChange={(e) => setHeavyBleeding(e.target.checked)}
                              className="accent-[#DC2626]"
                            />
                            <span>Heavy Bleeding</span>
                          </label>
                          <label
                            className={`inline-flex items-center gap-2 min-h-[40px] border rounded-sm px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                              headInjury
                                ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626] font-semibold'
                                : 'border-[#E4E4E7] bg-white text-[#0B0B0C]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={headInjury}
                              onChange={(e) => setHeadInjury(e.target.checked)}
                              className="accent-[#DC2626]"
                            />
                            <span>Suspected Head Injury</span>
                          </label>
                        </div>

                        {/* Live Triage Preview Bar */}
                        <div className="border border-[#0B0B0C] bg-[#FAFAFA] rounded-sm p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#71717A]">
                                LIVE TRIAGE ACUITY:
                              </span>
                              <SeverityBadge
                                severity={liveTriagePreview.severity}
                              />
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              {liveTriagePreview.required_capabilities.map(
                                (cap) => (
                                  <span
                                    key={cap}
                                    className="font-mono text-[10px] border border-[#E4E4E7] bg-white rounded-sm px-1.5 py-0.5"
                                  >
                                    {cap}
                                  </span>
                                )
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] text-[#71717A]">
                              TRIGGERS:
                            </span>
                            {liveTriagePreview.reasons.map((reason, idx) => (
                              <span
                                key={`${reason}-${idx}`}
                                className="font-mono text-[10px] border border-[#E4E4E7] bg-white rounded-sm px-2 py-0.5 text-[#0B0B0C]"
                              >
                                {reason}
                              </span>
                            ))}
                          </div>

                          {liveHospitalPreview?.top ? (
                            <div className="pt-2 border-t border-[#E4E4E7] text-xs break-words">
                              <span className="font-mono text-[11px] text-[#71717A]">
                                Recommended Available Hospital:{' '}
                              </span>
                              <strong className="text-[#0B0B0C]">
                                {liveHospitalPreview.top.hospital.name}
                              </strong>
                              <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
                                {' '}
                                • {liveHospitalPreview.top.distance_km} km away •{' '}
                                {(
                                  liveHospitalPreview.top.hospital
                                    .facility_tier ?? 'hospital'
                                ).toUpperCase()}
                              </span>
                              {liveHospitalPreview.bypassed && (
                                <p className="font-mono text-[10px] text-[#71717A] mt-0.5">
                                  Bypassed closer facility (
                                  {liveHospitalPreview.bypassed}) due to
                                  required capability or live availability.
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="font-mono text-[11px] text-[#D97706] pt-2 border-t border-[#E4E4E7]">
                              No matched private ER available — will route to
                              nearest Government Trauma Center.
                            </p>
                          )}
                        </div>

                        {/* Sticky mobile action bar */}
                        <div className="sticky bottom-0 z-20 -mx-5 -mb-5 border-t border-zinc-200 bg-white/95 px-4 py-3 flex items-center justify-between gap-3 sm:static sm:m-0 sm:border-t-0 sm:bg-transparent sm:p-0 sm:justify-end">
                          <div className="sm:hidden">
                            <SeverityBadge
                              severity={liveTriagePreview.severity}
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={busyAction === 'triage' || !vitalsValid}
                            className="flex-1 sm:flex-initial min-h-[44px] inline-flex items-center justify-center gap-2 bg-[#0B0B0C] text-[#FAFAFA] rounded-sm px-5 py-2.5 font-mono text-xs font-semibold hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" strokeWidth={1.75} />
                            {busyAction === 'triage'
                              ? 'ROUTING...'
                              : 'CONFIRM TRIAGE & ROUTE NOW'}
                          </button>
                        </div>
                      </form>
                    )}
                  </section>
                );
              })()}

              {/* 4. Active Route Panel + Map */}
              {ROUTING_STATUSES.has(activeIncident.status) && (
                <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-4">
                  {activeIncident.status === 'REROUTED' && (
                    <div className="border border-[#DC2626] bg-[#FEF2F2] rounded-sm px-4 py-3 flex items-start gap-2.5">
                      <AlertTriangle
                        className="w-4 h-4 text-[#DC2626] mt-0.5 shrink-0"
                        strokeWidth={2}
                      />
                      <div className="text-xs">
                        <p className="font-mono font-semibold text-[#DC2626]">
                          REROUTED TO NEXT CANDIDATE
                        </p>
                        {activeIncident.reject_reason && (
                          <p className="text-[#991B1B] mt-0.5 break-words">
                            Reason: {activeIncident.reject_reason}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {activeIncident.status === 'FALLBACK_TRAUMA' && (
                    <div className="border border-[#D97706] bg-[#FFFBEB] rounded-sm px-4 py-3 flex items-start gap-2.5">
                      <AlertTriangle
                        className="w-4 h-4 text-[#D97706] mt-0.5 shrink-0"
                        strokeWidth={2}
                      />
                      <div className="text-xs">
                        <p className="font-mono font-semibold text-[#92400E]">
                          GOVERNMENT TRAUMA CENTER FALLBACK
                        </p>
                        <p className="text-[#78350F] mt-0.5">
                          No matched private candidates available — routed
                          automatically to the nearest Government Trauma Center.
                        </p>
                      </div>
                    </div>
                  )}

                  {activeIncident.status === 'LOCKED' && (
                    <div className="border border-[#16A34A] bg-[#F0FDF4] rounded-sm px-4 py-3 flex items-center gap-2.5">
                      <CheckCircle2
                        className="w-4 h-4 text-[#16A34A] shrink-0"
                        strokeWidth={2}
                      />
                      <p className="font-mono text-xs font-semibold text-[#166534]">
                        DESTINATION LOCKED — HOSPITAL CONFIRMED INTAKE READINESS
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                        STEP 3 — DUAL-LEG ACTIVE ROUTING · PROCEEDING IMMEDIATELY
                      </p>
                      <h3 className="text-lg font-semibold text-[#0B0B0C] mt-0.5 break-words">
                        {activeHospital?.name ?? 'Resolving hospital...'}
                      </h3>
                      {activeHospital && (
                        <div className="mt-1.5 space-y-1">
                          {(activeHospital.address || activeHospital.district) && (
                            <p className="text-xs text-[#525252] break-words">
                              {[activeHospital.address, activeHospital.district]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {activeHospital.category && (
                              <span className="font-mono text-[10px] border border-[#D4D3CE] bg-[#FAFAFA] px-2 py-0.5">
                                {activeHospital.category.toUpperCase()}
                              </span>
                            )}
                            {activeHospital.facility_tier && (
                              <span className="font-mono text-[10px] border border-[#0B0B0C] bg-white px-2 py-0.5">
                                {activeHospital.facility_tier.toUpperCase()}
                              </span>
                            )}
                            <span
                              className={`font-mono text-[10px] border px-2 py-0.5 ${
                                activeHospital.data_source === 'verified_partner'
                                  ? 'border-[#16A34A] text-[#166534] bg-[#F0FDF4]'
                                  : 'border-[#D4D3CE] text-[#525252] bg-[#F3F2EE]'
                              }`}
                            >
                              {activeHospital.data_source === 'verified_partner'
                                ? 'Verified Partner • Live ER'
                                : 'GODL Static Directory • Call ER'}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0 tabular-nums">
                      {activeIncident.hospital_candidates.length > 0 && (
                        <span className="font-mono text-xs border border-[#E4E4E7] rounded-sm px-2.5 py-1 bg-[#F4F4F5]">
                          Candidate{' '}
                          {Math.min(
                            activeIncident.candidate_index + 1,
                            activeIncident.hospital_candidates.length
                          )}{' '}
                          of {activeIncident.hospital_candidates.length}
                        </span>
                      )}
                      <StatusBadge status={activeIncident.status} />
                    </div>
                  </div>

                  {activeHospital && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <a
                        href={
                          assignedAmbulance
                            ? `https://www.google.com/maps/dir/?api=1&origin=${assignedAmbulance.lat},${assignedAmbulance.lng}&waypoints=${activeIncident.crash_lat},${activeIncident.crash_lng}&destination=${activeHospital.lat},${activeHospital.lng}&travelmode=driving`
                            : `https://www.google.com/maps/dir/?api=1&origin=${activeIncident.crash_lat},${activeIncident.crash_lng}&destination=${activeHospital.lat},${activeHospital.lng}&travelmode=driving`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 min-h-[44px] bg-[#0B0B0C] text-[#FAFAFA] px-3.5 py-2 font-mono text-xs hover:bg-[#262626]"
                      >
                        <Navigation className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Launch Google Maps Navigation
                      </a>
                      {activeHospital.phone &&
                        sanitizeTel(activeHospital.phone) && (
                          <a
                            href={`tel:${sanitizeTel(activeHospital.phone)}`}
                            className="inline-flex items-center gap-2 min-h-[44px] border border-[#0B0B0C] bg-white text-[#0B0B0C] px-3.5 py-2 font-mono text-xs hover:bg-[#F3F2EE]"
                          >
                            <Phone className="w-3.5 h-3.5" strokeWidth={1.75} />
                            Call ER Desk ({activeHospital.phone})
                          </a>
                        )}
                    </div>
                  )}

                  {activeIncident.required_capabilities.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] text-[#525252] mr-1">
                        REQUIRED:
                      </span>
                      {activeIncident.required_capabilities.map((cap) => (
                        <span
                          key={cap}
                          className="font-mono text-[11px] border border-[#D4D3CE] bg-[#FAFAFA] px-2 py-0.5"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  )}

                  <RouteMap
                    crashLat={activeIncident.crash_lat}
                    crashLng={activeIncident.crash_lng}
                    crashAddress={activeIncident.crash_address}
                    assignedAmbulance={assignedAmbulance}
                    activeHospital={activeHospital}
                    fallbackCandidates={fallbackCandidates}
                    status={activeIncident.status}
                  />
                </section>
              )}

              {/* Pre-triage Ambulance -> Crash Map when assigned */}
              {!ROUTING_STATUSES.has(activeIncident.status) &&
                assignedAmbulance && (
                  <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A] tabular-nums">
                        UNIT EN ROUTE TO CRASH SITE · {assignedAmbulance.code}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&origin=${assignedAmbulance.lat},${assignedAmbulance.lng}&destination=${activeIncident.crash_lat},${activeIncident.crash_lng}&travelmode=driving`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 min-h-[38px] bg-[#0B0B0C] text-[#FAFAFA] px-3 py-1.5 font-mono text-[11px] hover:bg-[#262626]"
                        >
                          <Navigation className="w-3 h-3" strokeWidth={1.75} />
                          Google Maps (To Crash)
                        </a>
                        <StatusBadge status={activeIncident.status} />
                      </div>
                    </div>
                    <RouteMap
                      crashLat={activeIncident.crash_lat}
                      crashLng={activeIncident.crash_lng}
                      crashAddress={activeIncident.crash_address}
                      assignedAmbulance={assignedAmbulance}
                      activeHospital={null}
                      status={activeIncident.status}
                    />
                  </section>
                )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function ParamedicPage() {
  return (
    <AuthGuard allowedRoles={['paramedic']}>
      <ParamedicConsole />
    </AuthGuard>
  );
}
