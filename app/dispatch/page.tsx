'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { Truck, Clock, Radio } from 'lucide-react';
import { AuthGuard } from '@/components/AuthGuard';
import { ClinicalHeader, StatusBadge } from '@/components/ClinicalHeader';
import { IncidentStepper } from '@/components/IncidentStepper';
import { usePulseRealtime } from '@/lib/use-pulse-realtime';
import type { Ambulance, Hospital, Incident } from '@/lib/types';

const DispatchMap = dynamic(() => import('@/components/DispatchMap'), {
  ssr: false,
  loading: () => (
    <div className="border border-zinc-200 rounded-sm bg-[#F4F4F5] h-[280px] sm:h-[360px] lg:h-[460px] p-4 flex flex-col justify-between">
      <div className="h-5 w-44 bg-white rounded-sm animate-pulse" />
      <div className="h-56 w-full bg-zinc-200/70 rounded-sm animate-pulse" />
      <div className="h-6 w-full bg-white rounded-sm animate-pulse" />
    </div>
  ),
});

interface BootstrapResponse {
  hospitals: Hospital[];
  ambulances: Ambulance[];
  active_incidents: Incident[];
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function DispatchConsole() {
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [ambulances, setAmbulances] = useState<Ambulance[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedAmbByInc, setSelectedAmbByInc] = useState<
    Record<string, string>
  >({});
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/demo/bootstrap', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Bootstrap failed (${res.status})`);
      const data = (await res.json()) as BootstrapResponse;
      setHospitals(data.hospitals ?? []);
      const ambs = data.ambulances ?? [];
      setAmbulances(ambs);
      const list = data.active_incidents ?? [];
      setIncidents(list);
      setSelectedId((prev) => {
        if (prev && list.some((i) => i.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load data');
    }
  }, []);

  const realtimeConnected = usePulseRealtime(
    'dispatch-realtime',
    refreshBootstrap
  );

  // Safe client-only 1s clock for elapsed time display
  useEffect(() => {
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const sortedAmbulances = useMemo(() => {
    return [...ambulances].sort((a, b) => {
      if (a.status === b.status) return a.code.localeCompare(b.code);
      return a.status === 'available' ? -1 : 1;
    });
  }, [ambulances]);

  const availableAmbulances = useMemo(
    () => sortedAmbulances.filter((a) => a.status === 'available'),
    [sortedAmbulances]
  );

  const hospitalMap = useMemo(() => {
    const m = new Map<string, Hospital>();
    for (const h of hospitals) m.set(h.id, h);
    return m;
  }, [hospitals]);

  const ambulanceMap = useMemo(() => {
    const m = new Map<string, Ambulance>();
    for (const a of ambulances) m.set(a.id, a);
    return m;
  }, [ambulances]);

  async function handleAssign(incidentId: string) {
    const fallbackAmb = availableAmbulances[0]?.id ?? sortedAmbulances[0]?.id;
    const ambId = selectedAmbByInc[incidentId] ?? fallbackAmb;
    if (!ambId) {
      setErrorMsg('No ambulance available to assign');
      return;
    }

    setBusyId(incidentId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/incidents/${incidentId}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ambulance_id: ambId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Assign failed');
      await refreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Assign failed');
    } finally {
      setBusyId(null);
    }
  }

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedId) ?? null,
    [incidents, selectedId]
  );

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#0B0B0C] flex flex-col overflow-x-hidden">
      <ClinicalHeader
        title="108 Dispatch Center"
        subtitle="Simulated 108 CAD Integration Point · Production connects via CAD webhook"
        realtimeConnected={realtimeConnected}
      />

      <div className="max-w-7xl w-full mx-auto px-4 sm:px-5 py-6 space-y-5 flex-1">
        <div className="border border-zinc-200 bg-white rounded-sm px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-xs text-[#0B0B0C]">
            <Radio className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span className="font-semibold">
              SIMULATED 108 CAD INTEGRATION POINT
            </span>
          </div>
          <span className="font-mono text-[11px] text-[#71717A]">
            In production, confirmed incidents push directly into state 108 CAD
            via webhook.
          </span>
        </div>

        {selectedIncident && (
          <IncidentStepper
            status={selectedIncident.status}
            rejectReason={selectedIncident.reject_reason}
          />
        )}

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
              className="font-mono text-xs underline cursor-pointer shrink-0"
            >
              DISMISS
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Overview Map */}
          <section className="lg:col-span-7">
            <DispatchMap
              ambulances={ambulances}
              incidents={incidents}
              hospitals={hospitals}
              selectedIncidentId={selectedId}
              onSelectIncident={(id) => setSelectedId(id)}
            />
          </section>

          {/* Right: Live Incident Queue */}
          <section className="lg:col-span-5 border border-zinc-200 bg-white rounded-sm p-5 sm:p-6 space-y-3 h-fit max-h-[560px] overflow-y-auto">
            <div className="border-b border-[#E4E4E7] pb-3 flex items-center justify-between">
              <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A] tabular-nums">
                LIVE INCIDENT QUEUE ({incidents.length})
              </h2>
            </div>

            {incidents.length === 0 ? (
              <p className="font-mono text-xs text-[#71717A] py-10 text-center">
                No active incidents. Trigger one from /rider.
              </p>
            ) : (
              <div className="space-y-3">
                {incidents.map((inc) => {
                  const isSelected = inc.id === selectedId;
                  const elapsedSec =
                    nowMs !== null
                      ? Math.max(
                          0,
                          Math.floor(
                            (nowMs - new Date(inc.created_at).getTime()) / 1000
                          )
                        )
                      : 0;
                  const assignedAmb = inc.ambulance_id
                    ? ambulanceMap.get(inc.ambulance_id)
                    : null;
                  const activeHosp = inc.active_hospital_id
                    ? hospitalMap.get(inc.active_hospital_id)
                    : null;
                  const chosenAmbId =
                    selectedAmbByInc[inc.id] ??
                    availableAmbulances[0]?.id ??
                    sortedAmbulances[0]?.id ??
                    '';
                  const selectHtmlId = `dispatch-amb-${inc.id}`;

                  return (
                    <div
                      key={inc.id}
                      onClick={() => setSelectedId(inc.id)}
                      className={`border rounded-sm p-3.5 space-y-3 cursor-pointer ${
                        isSelected
                          ? 'border-[#0B0B0C] bg-[#F4F4F5]'
                          : 'border-[#E4E4E7] bg-white hover:border-[#71717A]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold tabular-nums">
                          {inc.incident_code
                            ? `CODE ${inc.incident_code}`
                            : `PRE-ALERT ${inc.id.slice(0, 6).toUpperCase()}`}
                        </span>
                        <StatusBadge status={inc.status} />
                      </div>

                      <div className="flex items-center justify-between font-mono text-[11px] text-[#71717A] tabular-nums">
                        <span>
                          {inc.crash_lat.toFixed(4)}, {inc.crash_lng.toFixed(4)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" strokeWidth={1.75} />
                          {formatElapsed(elapsedSec)}
                        </span>
                      </div>
                      {inc.crash_address && (
                        <p className="text-xs text-[#0B0B0C] leading-snug break-words">
                          {inc.crash_address}
                        </p>
                      )}

                      {inc.status === 'DISPATCHED' && (
                        <div
                          className="pt-2 border-t border-[#D4D3CE] space-y-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <label htmlFor={selectHtmlId} className="sr-only">
                            Select 108 Ambulance Unit
                          </label>
                          <select
                            id={selectHtmlId}
                            value={chosenAmbId}
                            onChange={(e) =>
                              setSelectedAmbByInc((prev) => ({
                                ...prev,
                                [inc.id]: e.target.value,
                              }))
                            }
                            className="w-full min-h-[40px] border border-[#D4D3CE] bg-white px-2.5 py-1.5 font-mono text-xs focus:outline-none focus:border-[#0B0B0C]"
                          >
                            {sortedAmbulances.map((a) => (
                              <option
                                key={a.id}
                                value={a.id}
                                disabled={a.status === 'busy'}
                              >
                                {a.code} — {a.driver_name} ({a.status})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={
                              busyId === inc.id || availableAmbulances.length === 0
                            }
                            onClick={() => handleAssign(inc.id)}
                            className="w-full min-h-[44px] bg-[#0B0B0C] text-white py-2 px-3 font-mono text-xs font-semibold hover:bg-[#262626] disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5" strokeWidth={1.75} />
                            {busyId === inc.id
                              ? 'ASSIGNING...'
                              : availableAmbulances.length === 0
                                ? 'NO AVAILABLE UNITS'
                                : 'Assign Ambulance'}
                          </button>
                        </div>
                      )}

                      {assignedAmb && (
                        <div className="pt-2 border-t border-[#E5E4DF] font-mono text-[11px] text-[#0B0B0C] space-y-1">
                          <div>UNIT: {assignedAmb.code}</div>
                          {activeHosp && (
                            <div className="text-[#166534] break-words">
                              HOSPITAL: {activeHosp.name}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export default function DispatchPage() {
  return (
    <AuthGuard allowedRoles={['dispatcher']}>
      <DispatchConsole />
    </AuthGuard>
  );
}
