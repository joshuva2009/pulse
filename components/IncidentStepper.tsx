'use client';

import { AlertTriangle, Check } from 'lucide-react';
import type { IncidentStatus } from '@/lib/types';

interface StepDef {
  id: number;
  label: string;
}

const STAGES: StepDef[] = [
  { id: 1, label: 'Impact' },
  { id: 2, label: 'Dispatched' },
  { id: 3, label: 'Unit Assigned' },
  { id: 4, label: 'ID Verified' },
  { id: 5, label: 'Triage & Routing' },
  { id: 6, label: 'ER Locked' },
];

const STATUS_STAGE: Record<IncidentStatus, number> = {
  PRE_ALERT: 1,
  CANCELLED: 1,
  DISPATCHED: 2,
  ASSIGNED: 3,
  IDENTIFIED: 4,
  ROUTING: 5,
  REROUTED: 5,
  FALLBACK_TRAUMA: 5,
  LOCKED: 6,
  CLOSED: 6,
};

export function IncidentStepper({
  status,
  rejectReason,
}: {
  status: IncidentStatus;
  rejectReason?: string | null;
}) {
  const currentStage = STATUS_STAGE[status] ?? 1;
  const isRerouted = status === 'REROUTED';
  const isFallback = status === 'FALLBACK_TRAUMA';

  return (
    <div className="border border-zinc-200 bg-white rounded-sm p-3.5 sm:p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
          GOLDEN-HOUR MISSION PROGRESS
        </span>

        {isRerouted && (
          <span className="inline-flex items-center gap-1.5 border border-[#DC2626] bg-[#FEF2F2] text-[#DC2626] rounded-sm px-2 py-0.5 font-mono text-[10px] font-semibold">
            <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={2} />
            REROUTED{rejectReason ? ` · ${rejectReason}` : ''}
          </span>
        )}

        {isFallback && (
          <span className="inline-flex items-center gap-1.5 border border-[#DC2626] bg-[#FEF2F2] text-[#DC2626] rounded-sm px-2 py-0.5 font-mono text-[10px] font-semibold">
            <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={2} />
            GOVT TRAUMA FALLBACK
          </span>
        )}
      </div>

      <ol className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
        {STAGES.map((stage) => {
          const completed = currentStage > stage.id || status === 'LOCKED';
          const active = currentStage === stage.id && status !== 'LOCKED';

          return (
            <li
              key={stage.id}
              className={`border rounded-sm px-2 py-1.5 flex items-center gap-1.5 min-w-0 ${
                active
                  ? isRerouted || isFallback
                    ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]'
                    : 'border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA]'
                  : completed
                    ? 'border-zinc-200 bg-[#F4F4F5] text-[#0B0B0C]'
                    : 'border-zinc-200 bg-white text-[#71717A]'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-sm flex items-center justify-center font-mono text-[10px] shrink-0 tabular-nums ${
                  active
                    ? isRerouted || isFallback
                      ? 'bg-[#DC2626] text-white'
                      : 'bg-white text-[#0B0B0C]'
                    : completed
                      ? 'bg-[#0B0B0C] text-white'
                      : 'border border-zinc-300 text-[#71717A]'
                }`}
              >
                {completed ? (
                  <Check className="w-2.5 h-2.5" strokeWidth={2.5} />
                ) : (
                  stage.id
                )}
              </span>
              <span className="font-mono text-[10px] font-medium truncate">
                {stage.label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
