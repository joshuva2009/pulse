'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AuthGuard, useAuthContext } from '@/components/AuthGuard';
import {
  ClinicalHeader,
  SeverityBadge,
  StatusBadge,
} from '@/components/ClinicalHeader';
import { IncidentStepper } from '@/components/IncidentStepper';
import { QUICK_SYMPTOM_OPTIONS } from '@/lib/symptom-detector';
import { usePulseRealtime } from '@/lib/use-pulse-realtime';
import type { Hospital, Incident, IncidentStatus } from '@/lib/types';

interface BootstrapResponse {
  hospitals: Hospital[];
  active_incidents: Incident[];
}

const ALERT_STATUSES = new Set<IncidentStatus>([
  'ROUTING',
  'REROUTED',
  'FALLBACK_TRAUMA',
]);

const VISIBLE_STATUSES = new Set<IncidentStatus>([
  'ROUTING',
  'REROUTED',
  'LOCKED',
  'FALLBACK_TRAUMA',
]);

const REJECT_REASONS = [
  'ICU Full',
  'No Oxygen',
  'No Blood Stock',
  'Surgeon Unavailable',
] as const;

const COUNTDOWN_SECONDS = 25;

function HospitalConsole() {
  const { account } = useAuthContext();
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedHospitalId, setSelectedHospitalId] = useState<string | null>(
    account?.hospital_id ?? null
  );
  const [loading, setLoading] = useState(true);
  const [busyToggle, setBusyToggle] = useState<string | null>(null);
  const [busyResponse, setBusyResponse] = useState(false);
  const [hospitalSearch, setHospitalSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(COUNTDOWN_SECONDS);

  const timeoutFiredRef = useRef<Set<string>>(new Set());

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/demo/bootstrap', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Bootstrap failed (${res.status})`);
      const data = (await res.json()) as BootstrapResponse;
      const hospList = data.hospitals ?? [];
      const incList = data.active_incidents ?? [];
      setHospitals(hospList);
      setIncidents(incList);
      if (incList.length === 0) {
        timeoutFiredRef.current.clear();
      }
      setSelectedHospitalId((prev) => {
        if (prev && hospList.some((h) => h.id === prev)) return prev;
        if (
          account?.hospital_id &&
          hospList.some((h) => h.id === account.hospital_id)
        ) {
          return account.hospital_id;
        }
        return hospList[0]?.id ?? null;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [account?.hospital_id]);

  const realtimeConnected = usePulseRealtime(
    'hospital-realtime',
    refreshBootstrap
  );

  const alertByHospital = useMemo(() => {
    const map = new Map<string, Incident>();
    for (const inc of incidents) {
      if (inc.active_hospital_id && ALERT_STATUSES.has(inc.status)) {
        map.set(inc.active_hospital_id, inc);
      }
    }
    return map;
  }, [incidents]);

  const firstAlertHospitalId = useMemo(() => {
    const first = Array.from(alertByHospital.keys())[0];
    return first ?? null;
  }, [alertByHospital]);

  const selectedHospital = useMemo(
    () => hospitals.find((h) => h.id === selectedHospitalId) ?? null,
    [hospitals, selectedHospitalId]
  );

  const isOwnHospital = Boolean(
    selectedHospital &&
      account?.hospital_id &&
      selectedHospital.id === account.hospital_id
  );

  const filteredHospitals = useMemo(() => {
    const q = hospitalSearch.trim().toLowerCase();
    if (!q) return hospitals;
    return hospitals.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        (h.district ?? '').toLowerCase().includes(q) ||
        (h.address ?? '').toLowerCase().includes(q)
    );
  }, [hospitals, hospitalSearch]);

  const activeAlertIncident = useMemo(() => {
    if (!selectedHospitalId) return null;
    return (
      incidents.find(
        (inc) =>
          inc.active_hospital_id === selectedHospitalId &&
          VISIBLE_STATUSES.has(inc.status)
      ) ?? null
    );
  }, [incidents, selectedHospitalId]);

  const sendHospitalResponse = useCallback(
    async (
      incidentId: string,
      hospitalId: string,
      action: 'accept' | 'reject' | 'timeout',
      candidateIndex: number,
      reason?: string
    ) => {
      setErrorMsg(null);
      setBusyResponse(true);
      try {
        const res = await fetch(
          `/api/incidents/${incidentId}/hospital-response`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              hospital_id: hospitalId,
              action,
              candidate_index: candidateIndex,
              reason,
            }),
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'Response failed');
        await refreshBootstrap();
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to submit response'
        );
      } finally {
        setBusyResponse(false);
      }
    },
    [refreshBootstrap]
  );

  // Live 25-second exception countdown while status is ROUTING or REROUTED for own hospital
  useEffect(() => {
    if (
      !activeAlertIncident ||
      !selectedHospitalId ||
      !isOwnHospital ||
      (activeAlertIncident.status !== 'ROUTING' &&
        activeAlertIncident.status !== 'REROUTED')
    ) {
      setSecondsLeft(COUNTDOWN_SECONDS);
      return;
    }

    const incId = activeAlertIncident.id;
    const candIdx = activeAlertIncident.candidate_index;
    const guardKey = `${incId}:${candIdx}`;
    setSecondsLeft(COUNTDOWN_SECONDS);

    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          if (!timeoutFiredRef.current.has(guardKey)) {
            timeoutFiredRef.current.add(guardKey);
            sendHospitalResponse(
              incId,
              selectedHospitalId,
              'timeout',
              candIdx,
              'No response within 25s'
            );
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [
    activeAlertIncident?.id,
    activeAlertIncident?.candidate_index,
    activeAlertIncident?.status,
    selectedHospitalId,
    isOwnHospital,
    sendHospitalResponse,
  ]);

  async function handleToggleCapability(
    field:
      | 'accepting_trauma'
      | 'icu_available'
      | 'oxygen_available'
      | 'blood_bank_available',
    nextValue: boolean
  ) {
    if (!selectedHospital) return;
    setErrorMsg(null);
    setBusyToggle(field);
    try {
      const res = await fetch(`/api/hospitals/${selectedHospital.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: nextValue }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Update failed');
      await refreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Toggle failed');
    } finally {
      setBusyToggle(null);
    }
  }

  const patientInfo = useMemo(() => {
    if (!activeAlertIncident) return null;
    if (activeAlertIncident.patient_summary) {
      return {
        full_name: activeAlertIncident.patient_summary.full_name,
        blood_group: activeAlertIncident.patient_summary.blood_group,
        allergies: activeAlertIncident.patient_summary.allergies ?? [],
        contraindicated_meds:
          activeAlertIncident.patient_summary.contraindicated_meds ?? [],
      };
    }
    if (activeAlertIncident.manual_patient) {
      return {
        full_name:
          activeAlertIncident.manual_patient.full_name ?? 'Manual Intake',
        blood_group:
          activeAlertIncident.manual_patient.blood_group ?? 'Unknown',
        allergies: activeAlertIncident.manual_patient.allergies ?? [],
        contraindicated_meds: [],
      };
    }
    return null;
  }, [activeAlertIncident]);

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#0B0B0C] flex flex-col overflow-x-hidden">
      <ClinicalHeader
        title="Hospital Dashboard"
        subtitle="NH45 Trauma & ER Intake Console"
        realtimeConnected={realtimeConnected}
      />

      <div className="max-w-7xl w-full mx-auto px-4 sm:px-5 py-6 space-y-6 flex-1">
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

        {/* Hospital Selector */}
        <section className="border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A] tabular-nums">
              SELECT HOSPITAL FACILITY ({filteredHospitals.length} / {hospitals.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:flex-initial">
                <label htmlFor="hospital-filter" className="sr-only">
                  Filter hospitals by name or district
                </label>
                <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  id="hospital-filter"
                  type="text"
                  value={hospitalSearch}
                  onChange={(e) => setHospitalSearch(e.target.value)}
                  placeholder="Filter by name or district..."
                  className="border border-[#E4E4E7] rounded-sm bg-white pl-8 pr-3 py-1.5 min-h-[38px] font-mono text-xs w-full sm:w-56 focus:outline-none focus:border-[#0B0B0C]"
                />
              </div>
              {account?.hospital_id &&
                selectedHospitalId !== account.hospital_id && (
                  <button
                    type="button"
                    onClick={() => setSelectedHospitalId(account.hospital_id)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] bg-[#0B0B0C] text-[#FAFAFA] rounded-sm px-3 py-1.5 font-mono text-xs cursor-pointer hover:bg-zinc-800"
                  >
                    Return to My Assigned ER
                  </button>
                )}
              {firstAlertHospitalId &&
                firstAlertHospitalId !== selectedHospitalId && (
                  <button
                    type="button"
                    onClick={() => setSelectedHospitalId(firstAlertHospitalId)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] bg-[#DC2626] text-white rounded-sm px-3 py-1.5 font-mono text-xs cursor-pointer hover:bg-[#B91C1C]"
                  >
                    <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                    Jump to Active Alert Hospital
                  </button>
                )}
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 py-2">
              {[1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className="h-14 border border-zinc-200 bg-[#F4F4F5] rounded-sm animate-pulse"
                />
              ))}
            </div>
          ) : filteredHospitals.length === 0 ? (
            <p className="font-mono text-xs text-[#71717A] py-6 text-center">
              No facilities match &ldquo;{hospitalSearch}&rdquo;.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 max-h-64 overflow-y-auto">
              {filteredHospitals.map((h) => {
                const isSelected = h.id === selectedHospitalId;
                const hasAlert = alertByHospital.has(h.id);
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setSelectedHospitalId(h.id)}
                    className={`text-left border rounded-sm px-3 py-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA]'
                        : 'border-[#E4E4E7] bg-white text-[#0B0B0C] hover:border-[#0B0B0C]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium truncate">
                        {h.name.replace(' (Demo)', '')}
                      </span>
                      {hasAlert && (
                        <span
                          title="Incoming alert"
                          className="w-2.5 h-2.5 rounded-full bg-[#DC2626] shrink-0"
                        />
                      )}
                    </div>
                    <p
                      className={`font-mono text-[10px] mt-1 ${
                        isSelected ? 'text-[#A1A1AA]' : 'text-[#71717A]'
                      }`}
                    >
                      {h.is_govt_trauma ? 'GOVT TRAUMA' : 'HOSPITAL'}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {selectedHospital && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Quick Capability Toggles */}
            <section className="lg:col-span-4 border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-4 h-fit">
              <div className="border-b border-[#E5E4DF] pb-3 space-y-1.5">
                <h2 className="text-sm font-semibold text-[#0B0B0C] break-words">
                  {selectedHospital.name}
                </h2>
                {(selectedHospital.address || selectedHospital.district) && (
                  <p className="text-xs text-[#525252] break-words">
                    {[selectedHospital.address, selectedHospital.district]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {selectedHospital.category && (
                    <span className="font-mono text-[10px] border border-[#D4D3CE] bg-[#FAFAFA] px-1.5 py-0.5">
                      {selectedHospital.category.toUpperCase()}
                    </span>
                  )}
                  {selectedHospital.facility_tier && (
                    <span className="font-mono text-[10px] border border-[#0B0B0C] px-1.5 py-0.5">
                      {selectedHospital.facility_tier.toUpperCase()}
                    </span>
                  )}
                  <span
                    className={`font-mono text-[10px] border px-1.5 py-0.5 ${
                      selectedHospital.data_source === 'verified_partner'
                        ? 'border-[#16A34A] text-[#166534] bg-[#F0FDF4]'
                        : 'border-[#D4D3CE] text-[#525252] bg-[#F3F2EE]'
                    }`}
                  >
                    {selectedHospital.data_source === 'verified_partner'
                      ? 'Verified Partner'
                      : 'GODL Static'}
                  </span>
                </div>
                <p className="font-mono text-[11px] text-[#737373] pt-1">
                  {isOwnHospital
                    ? 'LIVE AVAILABILITY TOGGLES (YOUR ER)'
                    : 'READ-ONLY DIRECTORY VIEW · CONTROLS LOCKED TO YOUR ER'}
                </p>
              </div>

              <div className="space-y-2.5">
                {(
                  [
                    ['accepting_trauma', 'Accepting Trauma'],
                    ['icu_available', 'ICU Available'],
                    ['oxygen_available', 'Oxygen Available'],
                    ['blood_bank_available', 'Blood Bank Available'],
                  ] as const
                ).map(([field, label]) => {
                  const enabled = selectedHospital[field];
                  return (
                    <button
                      key={field}
                      type="button"
                      disabled={!isOwnHospital || busyToggle === field}
                      onClick={() => handleToggleCapability(field, !enabled)}
                      className="w-full min-h-[44px] border border-[#D4D3CE] px-3 py-2 flex items-center justify-between hover:border-[#0B0B0C] disabled:opacity-50 cursor-pointer"
                    >
                      <span className="text-xs font-medium text-[#0B0B0C]">
                        {label}
                      </span>
                      <span
                        className={`font-mono text-[11px] px-2 py-0.5 border ${
                          enabled
                            ? 'bg-[#0B0B0C] text-[#FAFAFA] border-[#0B0B0C]'
                            : 'bg-[#F3F2EE] text-[#737373] border-[#D4D3CE]'
                        }`}
                      >
                        {busyToggle === field ? '...' : enabled ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-[#E5E4DF]">
                <p className="font-mono text-[11px] text-[#525252] mb-2">
                  CAPABILITIES
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedHospital.capabilities.map((cap) => (
                    <span
                      key={cap}
                      className="font-mono text-[11px] border border-[#D4D3CE] bg-[#FAFAFA] px-2 py-0.5"
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              </div>
            </section>

            {/* Incoming Patient Alert Card */}
            <section className="lg:col-span-8">
              {!activeAlertIncident ? (
                <div className="border border-zinc-200 bg-white rounded-sm p-10 sm:p-12 text-center">
                  <p className="font-mono text-xs text-[#71717A]">
                    NO ACTIVE INCOMING ALERTS FOR THIS HOSPITAL
                  </p>
                </div>
              ) : (
                <div className="border border-[#0B0B0C] bg-white rounded-sm p-5 sm:p-6 space-y-5">
                  {/* Alert Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E4E7] pb-4">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A] mb-1">
                        INCOMING EMERGENCY DISPATCH · ZERO-DELAY ROUTING
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-base font-semibold tabular-nums">
                          {activeAlertIncident.incident_code
                            ? `INCIDENT ${activeAlertIncident.incident_code}`
                            : `CASE ${activeAlertIncident.id
                                .slice(0, 8)
                                .toUpperCase()}`}
                        </span>
                        <StatusBadge status={activeAlertIncident.status} />
                        {activeAlertIncident.vitals?.severity && (
                          <SeverityBadge
                            severity={activeAlertIncident.vitals.severity}
                          />
                        )}
                      </div>
                      <p className="text-xs text-[#0B0B0C] mt-1.5 break-words">
                        <span className="font-mono text-[11px] text-[#71717A]">
                          CRASH SITE:{' '}
                        </span>
                        {activeAlertIncident.crash_address ||
                          `${activeAlertIncident.crash_lat.toFixed(5)}, ${activeAlertIncident.crash_lng.toFixed(5)}`}
                        {activeAlertIncident.crash_address && (
                          <span className="font-mono text-[11px] text-[#71717A] ml-2 tabular-nums">
                            ({activeAlertIncident.crash_lat.toFixed(4)},{' '}
                            {activeAlertIncident.crash_lng.toFixed(4)})
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Golden-Hour Progress Stepper */}
                  <IncidentStepper
                    status={activeAlertIncident.status}
                    rejectReason={activeAlertIncident.reject_reason}
                  />

                  {/* High-Contrast Patient & Allergy Alert Strip (top-scanned in 2s) */}
                  {patientInfo && (
                    <div
                      className={`border rounded-sm p-4 space-y-2 ${
                        patientInfo.allergies.length > 0 ||
                        patientInfo.contraindicated_meds.length > 0
                          ? 'border-[#DC2626] bg-[#FEF2F2]'
                          : 'border-zinc-200 bg-[#FAFAFA]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0B0B0C]">
                          {patientInfo.full_name}
                        </span>
                        <span className="font-mono text-xs font-semibold border border-[#0B0B0C] bg-white rounded-sm px-2 py-0.5">
                          BLOOD GROUP: {patientInfo.blood_group}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono text-xs pt-1">
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldAlert
                            className="w-3.5 h-3.5 text-[#DC2626] shrink-0"
                            strokeWidth={1.75}
                          />
                          ALLERGIES:{' '}
                          <strong
                            className={
                              patientInfo.allergies.length > 0
                                ? 'text-[#DC2626]'
                                : 'text-[#0B0B0C]'
                            }
                          >
                            {patientInfo.allergies.length > 0
                              ? patientInfo.allergies.join(', ')
                              : 'None'}
                          </strong>
                        </span>
                        <span>
                          CONTRAINDICATED:{' '}
                          <strong
                            className={
                              patientInfo.contraindicated_meds.length > 0
                                ? 'text-[#DC2626]'
                                : 'text-[#0B0B0C]'
                            }
                          >
                            {patientInfo.contraindicated_meds.length > 0
                              ? patientInfo.contraindicated_meds.join(', ')
                              : 'None'}
                          </strong>
                        </span>
                      </div>
                    </div>
                  )}

                  {/* 25-second Exception Countdown Bar */}
                  {(activeAlertIncident.status === 'ROUTING' ||
                    activeAlertIncident.status === 'REROUTED') && (
                    <div className="border border-zinc-200 bg-[#F4F4F5] rounded-sm p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                        <span className="inline-flex items-center gap-1.5 text-[#0B0B0C] font-medium">
                          <Clock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                          AMBULANCE EN ROUTE · AUTO-REROUTE IF NO RESPONSE
                        </span>
                        <span className="font-semibold text-[#DC2626] shrink-0">
                          {secondsLeft}s
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-zinc-300 rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-[#0B0B0C] transition-all duration-1000"
                          style={{
                            width: `${Math.round(
                              (secondsLeft / COUNTDOWN_SECONDS) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {activeAlertIncident.status === 'FALLBACK_TRAUMA' && (
                    <div className="border border-[#D97706] bg-[#FFFBEB] rounded-sm px-4 py-3 flex items-center gap-2.5">
                      <AlertTriangle
                        className="w-4 h-4 text-[#D97706] shrink-0"
                        strokeWidth={2}
                      />
                      <p className="font-mono text-xs text-[#92400E]">
                        GOVERNMENT TRAUMA CENTER FALLBACK — MANDATORY INTAKE
                      </p>
                    </div>
                  )}

                  {/* Vitals Strip */}
                  {activeAlertIncident.vitals && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 tabular-nums">
                      {[
                        ['HR', `${activeAlertIncident.vitals.hr} bpm`],
                        ['SBP', `${activeAlertIncident.vitals.sbp} mmHg`],
                        ['SpO2', `${activeAlertIncident.vitals.spo2}%`],
                        ['GCS', `${activeAlertIncident.vitals.gcs}`],
                        [
                          'SHOCK IDX',
                          activeAlertIncident.vitals.shock_index !== null
                            ? Number(
                                activeAlertIncident.vitals.shock_index
                              ).toFixed(2)
                            : 'N/A',
                        ],
                      ].map(([label, val]) => (
                        <div
                          key={label}
                          className="border border-zinc-200 bg-[#FAFAFA] rounded-sm px-3 py-2.5"
                        >
                          <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717A]">
                            {label}
                          </p>
                          <p className="font-mono text-base font-semibold text-[#0B0B0C] mt-0.5 tabular-nums">
                            {val}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Field Symptoms & Cues */}
                  {(activeAlertIncident.vitals?.symptoms_text ||
                    (activeAlertIncident.vitals?.selected_symptoms?.length ??
                      0) > 0) && (
                    <div className="border border-zinc-200 bg-[#FAFAFA] rounded-sm p-3.5 space-y-2">
                      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
                        FIELD SYMPTOMS &amp; CUES
                      </p>
                      {(activeAlertIncident.vitals?.selected_symptoms?.length ??
                        0) > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {activeAlertIncident.vitals!.selected_symptoms!.map(
                            (id) => {
                              const opt = QUICK_SYMPTOM_OPTIONS.find(
                                (o) => o.id === id
                              );
                              return (
                                <span
                                  key={id}
                                  className="font-mono text-[11px] border border-[#0B0B0C] bg-white rounded-sm px-2 py-0.5"
                                >
                                  {opt?.label ?? id}
                                </span>
                              );
                            }
                          )}
                        </div>
                      )}
                      {activeAlertIncident.vitals?.symptoms_text && (
                        <p className="text-xs text-[#0B0B0C] break-words">
                          &ldquo;{activeAlertIncident.vitals.symptoms_text}&rdquo;
                        </p>
                      )}
                    </div>
                  )}

                  {/* Required Capabilities */}
                  {activeAlertIncident.required_capabilities.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] text-[#71717A] mr-1">
                        REQUIRED:
                      </span>
                      {activeAlertIncident.required_capabilities.map((cap) => (
                        <span
                          key={cap}
                          className="font-mono text-[11px] border border-[#0B0B0C] rounded-sm px-2 py-0.5"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Accept / Reject Actions */}
                  {activeAlertIncident.status === 'LOCKED' ? (
                    <div className="border border-[#16A34A] bg-[#F0FDF4] rounded-sm px-4 py-3 font-mono text-xs font-semibold text-[#166534]">
                      INTAKE ACCEPTED — AMBULANCE LOCKED TO THIS FACILITY
                    </div>
                  ) : !isOwnHospital ? (
                    <div className="border border-zinc-200 bg-[#F4F4F5] rounded-sm px-4 py-3 font-mono text-xs text-[#71717A]">
                      READ-ONLY VIEW — SIGN IN AS THIS FACILITY TO ACCEPT OR REJECT
                    </div>
                  ) : (
                    <div className="pt-3 border-t border-[#E4E4E7] space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          disabled={busyResponse}
                          onClick={() =>
                            sendHospitalResponse(
                              activeAlertIncident.id,
                              selectedHospital.id,
                              'accept',
                              activeAlertIncident.candidate_index
                            )
                          }
                          className="inline-flex items-center justify-center gap-2 min-h-[48px] bg-[#16A34A] text-white rounded-sm px-5 py-3 font-mono text-xs font-semibold hover:bg-[#15803D] disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-4 h-4" strokeWidth={2} />
                          {busyResponse ? 'SUBMITTING...' : 'ACCEPT INTAKE'}
                        </button>

                        <button
                          type="button"
                          disabled={busyResponse}
                          onClick={() =>
                            sendHospitalResponse(
                              activeAlertIncident.id,
                              selectedHospital.id,
                              'reject',
                              activeAlertIncident.candidate_index,
                              'Rejected by hospital'
                            )
                          }
                          className="inline-flex items-center justify-center gap-2 min-h-[48px] bg-[#DC2626] text-white rounded-sm px-5 py-3 font-mono text-xs font-semibold hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer"
                        >
                          <X className="w-4 h-4" strokeWidth={2} />
                          REJECT (AUTO-REROUTE)
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-[#71717A]">
                          QUICK REJECT REASON:
                        </span>
                        {REJECT_REASONS.map((reason) => (
                          <button
                            key={reason}
                            type="button"
                            disabled={busyResponse}
                            onClick={() =>
                              sendHospitalResponse(
                                activeAlertIncident.id,
                                selectedHospital.id,
                                'reject',
                                activeAlertIncident.candidate_index,
                                reason
                              )
                            }
                            className="min-h-[36px] border border-[#DC2626] text-[#DC2626] bg-white rounded-sm px-2.5 py-1 font-mono text-[11px] hover:bg-[#FEF2F2] disabled:opacity-50 cursor-pointer"
                          >
                            {reason}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export default function HospitalPage() {
  return (
    <AuthGuard allowedRoles={['hospital']}>
      <HospitalConsole />
    </AuthGuard>
  );
}
