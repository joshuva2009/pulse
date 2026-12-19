'use client';

import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { resolveMapStyle, type MapMode } from '@/lib/map-style';
import { buildSafePopup } from '@/lib/map-dom';
import type { RoadRouteResult, RoadRouteStep } from '@/lib/routing';
import type { Ambulance, Hospital, IncidentStatus } from '@/lib/types';

export interface RouteMapProps {
  crashLat: number;
  crashLng: number;
  crashAddress?: string | null;
  assignedAmbulance?: Ambulance | null;
  activeHospital: Hospital | null;
  fallbackCandidates?: Hospital[];
  status?: IncidentStatus;
}

interface LegTelemetry {
  source: 'osrm_real_road' | 'straight_fallback';
  distanceKm: number;
  etaMin: number;
  steps: RoadRouteStep[];
}

function makeMarkerEl(
  label: string,
  variant: 'crash' | 'ambulance' | 'active' | 'candidate'
): HTMLDivElement {
  const el = document.createElement('div');
  const styles: Record<typeof variant, string> = {
    crash: 'background:#0B0B0C;color:#FAFAFA;border:1px solid #0B0B0C;cursor:pointer;',
    ambulance: 'background:#FFFFFF;color:#0B0B0C;border:2px solid #3F3F46;',
    active: 'background:#16A34A;color:#FFFFFF;border:1px solid #0B0B0C;cursor:pointer;',
    candidate:
      'background:#FAFAFA;color:#737373;border:1px solid #A3A3A3;opacity:0.8;cursor:pointer;',
  };
  el.style.cssText = `display:inline-flex;align-items:center;padding:2px 6px;font-family:var(--font-ibm-plex-mono),monospace;font-size:10px;font-weight:600;white-space:nowrap;${styles[variant]}`;
  el.textContent = label;
  return el;
}

function hospitalPopupMeta(h: Hospital): string {
  const tier = (h.facility_tier ?? 'hospital').toUpperCase();
  return h.phone ? `${tier} · ${h.phone}` : tier;
}

export default function RouteMap({
  crashLat,
  crashLng,
  crashAddress,
  assignedAmbulance,
  activeHospital,
  fallbackCandidates = [],
  status,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [mapMode, setMapMode] = useState<MapMode>('online_fallback');

  const [leg1, setLeg1] = useState<LegTelemetry | null>(null);
  const [leg2, setLeg2] = useState<LegTelemetry | null>(null);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [activeStepsTab, setActiveStepsTab] = useState<'leg1' | 'leg2'>('leg2');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;

    resolveMapStyle().then(({ mode, style }) => {
      if (cancelled || !containerRef.current) return;
      setMapMode(mode);

      const map = new maplibregl.Map({
        container: containerRef.current,
        style,
        center: [crashLng, crashLat],
        zoom: 12,
      });

      map.addControl(
        new maplibregl.NavigationControl({ showCompass: false }),
        'top-right'
      );

      map.on('error', (e) => {
        const err = e?.error as { name?: string } | undefined;
        if (err?.name === 'AbortError') return;
        if (err) console.error(err);
      });

      map.on('load', () => {
        if (cancelled || !map.getStyle()) return;

        if (!map.getSource('leg-pickup')) {
          map.addSource('leg-pickup', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
        }
        if (!map.getLayer('leg-pickup-solid')) {
          map.addLayer({
            id: 'leg-pickup-solid',
            type: 'line',
            source: 'leg-pickup',
            filter: ['!=', ['get', 'dashed'], true],
            paint: {
              'line-color': '#3F3F46',
              'line-width': 3.5,
              'line-opacity': 0.9,
            },
          });
        }
        if (!map.getLayer('leg-pickup-dashed')) {
          map.addLayer({
            id: 'leg-pickup-dashed',
            type: 'line',
            source: 'leg-pickup',
            filter: ['==', ['get', 'dashed'], true],
            paint: {
              'line-color': '#71717A',
              'line-width': 2.5,
              'line-dasharray': [2, 2],
              'line-opacity': 0.85,
            },
          });
        }

        if (!map.getSource('leg-hospital')) {
          map.addSource('leg-hospital', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
        }
        if (!map.getLayer('leg-hospital-solid')) {
          map.addLayer({
            id: 'leg-hospital-solid',
            type: 'line',
            source: 'leg-hospital',
            filter: ['!=', ['get', 'dashed'], true],
            paint: {
              'line-color': ['coalesce', ['get', 'color'], '#0B0B0C'],
              'line-width': 4,
              'line-opacity': 0.95,
            },
          });
        }
        if (!map.getLayer('leg-hospital-dashed')) {
          map.addLayer({
            id: 'leg-hospital-dashed',
            type: 'line',
            source: 'leg-hospital',
            filter: ['==', ['get', 'dashed'], true],
            paint: {
              'line-color': ['coalesce', ['get', 'color'], '#0B0B0C'],
              'line-width': 3,
              'line-dasharray': [2, 2],
              'line-opacity': 0.8,
            },
          });
        }

        setMapReady(true);
      });

      mapRef.current = map;
    });

    return () => {
      cancelled = true;
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getStyle()) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const bounds = new maplibregl.LngLatBounds(
      [crashLng, crashLat],
      [crashLng, crashLat]
    );

    // 1. Crash Site pin
    markersRef.current.push(
      new maplibregl.Marker({ element: makeMarkerEl('CRASH', 'crash') })
        .setLngLat([crashLng, crashLat])
        .setPopup(
          buildSafePopup(
            'Crash Site',
            crashAddress || `${crashLat.toFixed(5)}, ${crashLng.toFixed(5)}`
          )
        )
        .addTo(map)
    );

    // 2. Driver / Assigned Ambulance pin
    if (assignedAmbulance) {
      markersRef.current.push(
        new maplibregl.Marker({
          element: makeMarkerEl(assignedAmbulance.code, 'ambulance'),
        })
          .setLngLat([assignedAmbulance.lng, assignedAmbulance.lat])
          .setPopup(
            buildSafePopup(
              assignedAmbulance.code,
              `Driver: ${assignedAmbulance.driver_name}`
            )
          )
          .addTo(map)
      );
      bounds.extend([assignedAmbulance.lng, assignedAmbulance.lat]);
    }

    // 3. Fallback candidate markers
    const activeId = activeHospital?.id;
    fallbackCandidates
      .filter((h) => h.id !== activeId)
      .forEach((h, idx) => {
        markersRef.current.push(
          new maplibregl.Marker({
            element: makeMarkerEl(`ALT ${idx + 1}`, 'candidate'),
          })
            .setLngLat([h.lng, h.lat])
            .setPopup(
              buildSafePopup(h.name, h.address, hospitalPopupMeta(h))
            )
            .addTo(map)
        );
      });

    // 4. Active Hospital pin
    if (activeHospital) {
      const label = status === 'FALLBACK_TRAUMA' ? 'GOVT TRAUMA' : 'ER';
      markersRef.current.push(
        new maplibregl.Marker({ element: makeMarkerEl(label, 'active') })
          .setLngLat([activeHospital.lng, activeHospital.lat])
          .setPopup(
            buildSafePopup(
              activeHospital.name,
              activeHospital.address,
              hospitalPopupMeta(activeHospital)
            )
          )
          .addTo(map)
      );
      bounds.extend([activeHospital.lng, activeHospital.lat]);
    }

    map.fitBounds(bounds, { padding: 52, maxZoom: 14, duration: 450 });

    const pickupSource = map.getSource('leg-pickup') as
      | maplibregl.GeoJSONSource
      | undefined;
    const hospitalSource = map.getSource('leg-hospital') as
      | maplibregl.GeoJSONSource
      | undefined;

    const isHospitalPhase =
      status === 'ROUTING' ||
      status === 'REROUTED' ||
      status === 'LOCKED' ||
      status === 'FALLBACK_TRAUMA';

    let cancelled = false;
    const controller = new AbortController();

    const fetchPickupLeg = assignedAmbulance
      ? fetch('/api/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            fromLat: assignedAmbulance.lat,
            fromLng: assignedAmbulance.lng,
            toLat: crashLat,
            toLng: crashLng,
          }),
        })
          .then((r) => (r.ok ? (r.json() as Promise<RoadRouteResult>) : null))
          .catch(() => null)
      : Promise.resolve(null);

    const fetchHospitalLeg =
      activeHospital && isHospitalPhase
        ? fetch('/api/route', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              fromLat: crashLat,
              fromLng: crashLng,
              toLat: activeHospital.lat,
              toLng: activeHospital.lng,
            }),
          })
            .then((r) => (r.ok ? (r.json() as Promise<RoadRouteResult>) : null))
            .catch(() => null)
        : Promise.resolve(null);

    Promise.all([fetchPickupLeg, fetchHospitalLeg]).then(
      ([pickupRoute, hospitalRoute]) => {
        if (cancelled || !mapRef.current || !mapRef.current.getStyle()) return;

        if (pickupRoute?.geometry) {
          const dashed =
            isHospitalPhase || pickupRoute.source === 'straight_fallback';
          pickupSource?.setData({
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: { dashed },
                geometry: pickupRoute.geometry,
              },
            ],
          });
          setLeg1({
            source: pickupRoute.source,
            distanceKm: pickupRoute.distance_km,
            etaMin: pickupRoute.duration_min,
            steps: pickupRoute.steps ?? [],
          });
          for (const c of pickupRoute.geometry.coordinates) {
            bounds.extend(c);
          }
        } else {
          pickupSource?.setData({ type: 'FeatureCollection', features: [] });
          setLeg1(null);
        }

        if (hospitalRoute?.geometry) {
          const color =
            status === 'REROUTED' || status === 'FALLBACK_TRAUMA'
              ? '#DC2626'
              : '#0B0B0C';
          const dashed = hospitalRoute.source === 'straight_fallback';
          hospitalSource?.setData({
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: { dashed, color },
                geometry: hospitalRoute.geometry,
              },
            ],
          });
          setLeg2({
            source: hospitalRoute.source,
            distanceKm: hospitalRoute.distance_km,
            etaMin: hospitalRoute.duration_min,
            steps: hospitalRoute.steps ?? [],
          });
          for (const c of hospitalRoute.geometry.coordinates) {
            bounds.extend(c);
          }
          setActiveStepsTab('leg2');
        } else {
          hospitalSource?.setData({ type: 'FeatureCollection', features: [] });
          setLeg2(null);
          if (pickupRoute) setActiveStepsTab('leg1');
        }

        if (pickupRoute || hospitalRoute) {
          map.fitBounds(bounds, { padding: 52, maxZoom: 14, duration: 450 });
        }
      }
    );

    return () => {
      cancelled = true;
      controller.abort('cleanup');
    };
  }, [
    mapReady,
    crashLat,
    crashLng,
    crashAddress,
    assignedAmbulance,
    activeHospital,
    fallbackCandidates,
    status,
  ]);

  const totalKm =
    leg1 && leg2
      ? Number((leg1.distanceKm + leg2.distanceKm).toFixed(2))
      : null;
  const totalMin = leg1 && leg2 ? leg1.etaMin + leg2.etaMin : null;
  const displayedSteps =
    activeStepsTab === 'leg1' ? (leg1?.steps ?? []) : (leg2?.steps ?? []);
  const hasOfflineFallback =
    leg1?.source === 'straight_fallback' || leg2?.source === 'straight_fallback';

  return (
    <div className="space-y-2.5">
      <div className="border border-zinc-200 rounded-sm bg-[#F4F4F5] overflow-hidden">
        <div
          ref={containerRef}
          className="w-full h-[280px] sm:h-[360px]"
          aria-label="Emergency Route Map"
        />

        {/* Compact Telemetry Bar & Legend */}
        <div className="border-t border-zinc-200 bg-white px-3.5 py-2.5 font-mono text-[11px] text-[#0B0B0C] flex flex-wrap items-center justify-between gap-2 tabular-nums">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold">
              {mapMode === 'local_pmtiles'
                ? 'LOCAL PMTILES (0ms)'
                : 'ONLINE FALLBACK'}
            </span>
            {hasOfflineFallback && (
              <span className="text-[#92400E] bg-[#FFFBEB] border border-[#D97706] rounded-sm px-1.5 py-0.5 text-[10px]">
                OFFLINE DIRECT ESTIMATE
              </span>
            )}
            {leg1 && (
              <span className="inline-flex items-center gap-1.5 text-[#3F3F46]">
                <span className="inline-block w-3 h-0.5 bg-[#3F3F46]" />
                LEG 1 (DRIVER → CRASH): {leg1.distanceKm} km · {leg1.etaMin} min
              </span>
            )}
            {leg2 && (
              <span className="inline-flex items-center gap-1.5 text-[#0B0B0C]">
                <span
                  className={`inline-block w-3 h-0.5 ${
                    status === 'REROUTED' || status === 'FALLBACK_TRAUMA'
                      ? 'bg-[#DC2626]'
                      : 'bg-[#0B0B0C]'
                  }`}
                />
                LEG 2 (CRASH → ER): {leg2.distanceKm} km · {leg2.etaMin} min
              </span>
            )}
          </div>
          {totalKm !== null && totalMin !== null && (
            <span className="font-semibold text-[#0B0B0C]">
              TOTAL GOLDEN-HOUR: {totalKm} km · {totalMin} min
            </span>
          )}
        </div>
      </div>

      {/* Collapsible Turn-by-Turn Road Route with Leg Tabs */}
      {(leg1 || leg2) && (
        <div className="border border-zinc-200 rounded-sm bg-white">
          <button
            type="button"
            onClick={() => setStepsOpen((o) => !o)}
            aria-expanded={stepsOpen}
            className="w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between font-mono text-xs text-[#0B0B0C] hover:bg-[#F4F4F5] cursor-pointer tabular-nums"
          >
            <span>
              TURN-BY-TURN ROAD ROUTE ({displayedSteps.length} STEPS)
            </span>
            {stepsOpen ? (
              <ChevronUp className="w-4 h-4 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" />
            )}
          </button>

          {stepsOpen && (
            <div className="border-t border-[#E4E4E7]">
              <div className="flex flex-wrap border-b border-[#E4E4E7] bg-[#FAFAFA] font-mono text-[11px] tabular-nums">
                {leg1 && (
                  <button
                    type="button"
                    onClick={() => setActiveStepsTab('leg1')}
                    className={`px-3 py-2 border-r border-[#E4E4E7] cursor-pointer ${
                      activeStepsTab === 'leg1'
                        ? 'bg-[#0B0B0C] text-[#FAFAFA]'
                        : 'text-[#71717A] hover:text-[#0B0B0C]'
                    }`}
                  >
                    Leg 1: Driver → Crash ({leg1.steps.length})
                  </button>
                )}
                {leg2 && (
                  <button
                    type="button"
                    onClick={() => setActiveStepsTab('leg2')}
                    className={`px-3 py-2 border-r border-[#E4E4E7] cursor-pointer ${
                      activeStepsTab === 'leg2'
                        ? 'bg-[#0B0B0C] text-[#FAFAFA]'
                        : 'text-[#71717A] hover:text-[#0B0B0C]'
                    }`}
                  >
                    Leg 2: Crash → Hospital ({leg2.steps.length})
                  </button>
                )}
              </div>

              <ol className="divide-y divide-[#E4E4E7] max-h-48 overflow-y-auto">
                {displayedSteps.map((s, idx) => (
                  <li
                    key={`${s.road_name}-${idx}`}
                    className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-[#0B0B0C] break-words">
                      <span className="font-mono text-[#71717A] mr-2 tabular-nums">
                        {idx + 1}.
                      </span>
                      {s.instruction}
                    </span>
                    <span className="font-mono text-[11px] text-[#71717A] shrink-0 tabular-nums">
                      {s.distance_m >= 1000
                        ? `${(s.distance_m / 1000).toFixed(1)} km`
                        : `${s.distance_m} m`}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
