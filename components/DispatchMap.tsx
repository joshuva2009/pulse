'use client';

import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { resolveMapStyle, type MapMode } from '@/lib/map-style';
import { buildSafePopup } from '@/lib/map-dom';
import type { RoadRouteResult } from '@/lib/routing';
import type { Ambulance, Hospital, Incident } from '@/lib/types';

export interface DispatchMapProps {
  ambulances: Ambulance[];
  incidents: Incident[];
  hospitals?: Hospital[];
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
}

function makeAmbulanceEl(amb: Ambulance): HTMLDivElement {
  const el = document.createElement('div');
  const isAvailable = amb.status === 'available';
  const style = isAvailable
    ? 'background:#FAFAFA;color:#0B0B0C;border:1px solid #0B0B0C;'
    : 'background:#E5E4DF;color:#3F3F46;border:2px solid #3F3F46;';
  el.style.cssText = `display:inline-flex;align-items:center;padding:2px 6px;font-family:var(--font-ibm-plex-mono),monospace;font-size:10px;font-weight:600;white-space:nowrap;${style}`;
  el.textContent = `${amb.code} · ${amb.status.toUpperCase()}`;
  return el;
}

function makeIncidentEl(inc: Incident, isSelected: boolean): HTMLDivElement {
  const el = document.createElement('div');
  const bg = isSelected ? '#DC2626' : '#0B0B0C';
  const border = isSelected ? '2px solid #0B0B0C' : '1px solid #FAFAFA';
  const label = inc.incident_code
    ? `INC ${inc.incident_code}`
    : inc.status === 'PRE_ALERT'
      ? 'PRE-ALERT'
      : inc.id.slice(0, 6).toUpperCase();

  el.style.cssText = `display:inline-flex;align-items:center;padding:3px 7px;background:${bg};color:#FAFAFA;border:${border};font-family:var(--font-ibm-plex-mono),monospace;font-size:10px;font-weight:600;white-space:nowrap;cursor:pointer;`;
  el.textContent = label;
  return el;
}

function makeHospitalDotEl(h: Hospital, isActiveTarget: boolean): HTMLDivElement {
  const el = document.createElement('div');
  el.title = h.name;
  if (isActiveTarget) {
    el.style.cssText =
      'display:inline-flex;align-items:center;padding:2px 6px;background:#16A34A;color:#FFFFFF;border:1px solid #0B0B0C;font-family:var(--font-ibm-plex-mono),monospace;font-size:10px;font-weight:600;white-space:nowrap;cursor:pointer;';
    el.textContent = h.is_govt_trauma ? 'GOVT TRAUMA' : 'ER TARGET';
    return el;
  }
  el.style.cssText = h.is_govt_trauma
    ? 'width:9px;height:9px;background:#0B0B0C;border:1px solid #FAFAFA;border-radius:9999px;opacity:0.8;cursor:pointer;'
    : 'width:7px;height:7px;background:#737373;border:1px solid #FAFAFA;border-radius:9999px;opacity:0.65;cursor:pointer;';
  return el;
}

export default function DispatchMap({
  ambulances,
  incidents,
  hospitals = [],
  selectedIncidentId,
  onSelectIncident,
}: DispatchMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const onSelectRef = useRef(onSelectIncident);
  onSelectRef.current = onSelectIncident;

  const [mapReady, setMapReady] = useState(false);
  const [mapMode, setMapMode] = useState<MapMode>('online_fallback');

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
        center: [80.071, 12.874],
        zoom: 11,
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

        if (!map.getSource('dispatch-leg-pickup')) {
          map.addSource('dispatch-leg-pickup', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
        }
        if (!map.getLayer('dispatch-leg-pickup-line')) {
          map.addLayer({
            id: 'dispatch-leg-pickup-line',
            type: 'line',
            source: 'dispatch-leg-pickup',
            paint: {
              'line-color': '#52525B',
              'line-width': 2.5,
              'line-dasharray': [2, 2],
              'line-opacity': 0.9,
            },
          });
        }

        if (!map.getSource('dispatch-leg-hospital')) {
          map.addSource('dispatch-leg-hospital', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
        }
        if (!map.getLayer('dispatch-leg-hospital-line')) {
          map.addLayer({
            id: 'dispatch-leg-hospital-line',
            type: 'line',
            source: 'dispatch-leg-hospital',
            paint: {
              'line-color': ['coalesce', ['get', 'color'], '#0B0B0C'],
              'line-width': 3.5,
              'line-opacity': 0.92,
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
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getStyle()) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const targetInc =
      incidents.find((i) => i.id === selectedIncidentId) ??
      incidents.find((i) => Boolean(i.ambulance_id)) ??
      null;

    const assignedAmb = targetInc?.ambulance_id
      ? ambulances.find((a) => a.id === targetInc.ambulance_id) ?? null
      : null;

    const activeHosp = targetInc?.active_hospital_id
      ? hospitals.find((h) => h.id === targetInc.active_hospital_id) ?? null
      : null;

    const bounds = new maplibregl.LngLatBounds();
    let hasBounds = false;

    for (const h of hospitals) {
      const isTarget = activeHosp?.id === h.id;
      const m = new maplibregl.Marker({ element: makeHospitalDotEl(h, isTarget) })
        .setLngLat([h.lng, h.lat])
        .setPopup(buildSafePopup(h.name, h.address, h.phone, 10))
        .addTo(map);
      markersRef.current.push(m);
      if (isTarget) {
        bounds.extend([h.lng, h.lat]);
        hasBounds = true;
      }
    }

    for (const amb of ambulances) {
      const m = new maplibregl.Marker({ element: makeAmbulanceEl(amb) })
        .setLngLat([amb.lng, amb.lat])
        .setPopup(buildSafePopup(amb.code, `Driver: ${amb.driver_name}`, amb.status.toUpperCase(), 10))
        .addTo(map);
      markersRef.current.push(m);
      bounds.extend([amb.lng, amb.lat]);
      hasBounds = true;
    }

    for (const inc of incidents) {
      const isSelected = inc.id === selectedIncidentId;
      const el = makeIncidentEl(inc, isSelected);
      el.addEventListener('click', () => onSelectRef.current(inc.id));

      const m = new maplibregl.Marker({ element: el })
        .setLngLat([inc.crash_lng, inc.crash_lat])
        .setPopup(
          buildSafePopup(
            inc.incident_code ? `Incident ${inc.incident_code}` : inc.status,
            inc.crash_address ||
              `${inc.crash_lat.toFixed(4)}, ${inc.crash_lng.toFixed(4)}`
          )
        )
        .addTo(map);
      markersRef.current.push(m);
      bounds.extend([inc.crash_lng, inc.crash_lat]);
      hasBounds = true;
    }

    if (hasBounds) {
      map.fitBounds(bounds, { padding: 52, maxZoom: 13, duration: 400 });
    }

    const pickupSource = map.getSource('dispatch-leg-pickup') as
      | maplibregl.GeoJSONSource
      | undefined;
    const hospitalSource = map.getSource('dispatch-leg-hospital') as
      | maplibregl.GeoJSONSource
      | undefined;

    if (!targetInc) {
      pickupSource?.setData({ type: 'FeatureCollection', features: [] });
      hospitalSource?.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const fetchLeg1 = assignedAmb
      ? fetch('/api/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            fromLat: assignedAmb.lat,
            fromLng: assignedAmb.lng,
            toLat: targetInc.crash_lat,
            toLng: targetInc.crash_lng,
          }),
        })
          .then((r) => (r.ok ? (r.json() as Promise<RoadRouteResult>) : null))
          .catch(() => null)
      : Promise.resolve(null);

    const fetchLeg2 = activeHosp
      ? fetch('/api/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            fromLat: targetInc.crash_lat,
            fromLng: targetInc.crash_lng,
            toLat: activeHosp.lat,
            toLng: activeHosp.lng,
          }),
        })
          .then((r) => (r.ok ? (r.json() as Promise<RoadRouteResult>) : null))
          .catch(() => null)
      : Promise.resolve(null);

    Promise.all([fetchLeg1, fetchLeg2]).then(([leg1Route, leg2Route]) => {
      if (cancelled || !mapRef.current || !mapRef.current.getStyle()) return;

      if (leg1Route?.geometry) {
        pickupSource?.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: leg1Route.geometry,
            },
          ],
        });
        for (const c of leg1Route.geometry.coordinates) bounds.extend(c);
      } else {
        pickupSource?.setData({ type: 'FeatureCollection', features: [] });
      }

      if (leg2Route?.geometry) {
        const color =
          targetInc.status === 'REROUTED' ||
          targetInc.status === 'FALLBACK_TRAUMA'
            ? '#DC2626'
            : '#0B0B0C';
        hospitalSource?.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { color },
              geometry: leg2Route.geometry,
            },
          ],
        });
        for (const c of leg2Route.geometry.coordinates) bounds.extend(c);
      } else {
        hospitalSource?.setData({ type: 'FeatureCollection', features: [] });
      }

      if (leg1Route || leg2Route) {
        map.fitBounds(bounds, { padding: 52, maxZoom: 13, duration: 400 });
      }
    });

    return () => {
      cancelled = true;
      controller.abort('cleanup');
    };
  }, [mapReady, ambulances, incidents, hospitals, selectedIncidentId]);

  return (
    <div className="border border-zinc-200 rounded-sm bg-[#F4F4F5] overflow-hidden">
      <div
        ref={containerRef}
        className="w-full h-[280px] sm:h-[360px] lg:h-[460px]"
        aria-label="108 Dispatch Overview Map"
      />
      <div className="border-t border-zinc-200 bg-white px-3.5 py-2.5 font-mono text-[11px] text-[#0B0B0C] flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
        <span className="font-semibold">
          {mapMode === 'local_pmtiles'
            ? 'LOCAL PMTILES (0ms)'
            : 'ONLINE FALLBACK'}
        </span>
        <span>AMBULANCES: {ambulances.length}</span>
        <span>INCIDENTS: {incidents.length}</span>
      </div>
    </div>
  );
}
