'use client';

import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { Search } from 'lucide-react';
import { resolveMapStyle, type MapMode } from '@/lib/map-style';
import { buildSafePopup } from '@/lib/map-dom';
import type { GeocodePlaceResult } from '@/lib/geocode';
import type { Hospital } from '@/lib/types';

export interface RiderLocationPickerProps {
  lat: number;
  lng: number;
  hospitals: Hospital[];
  onLocationChange: (lat: number, lng: number, address?: string) => void;
}

function makeRiderPinEl(): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText =
    'display:inline-flex;align-items:center;gap:4px;padding:3px 8px;background:#DC2626;color:#FAFAFA;border:2px solid #0B0B0C;font-family:var(--font-ibm-plex-mono),monospace;font-size:10px;font-weight:600;white-space:nowrap;cursor:grab;';
  el.textContent = 'RIDER PIN';
  return el;
}

function makeHospitalDotEl(): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText =
    'width:8px;height:8px;background:#525252;border:1px solid #FAFAFA;border-radius:9999px;cursor:pointer;opacity:0.75;';
  return el;
}

export default function RiderLocationPicker({
  lat,
  lng,
  hospitals,
  onLocationChange,
}: RiderLocationPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const riderMarkerRef = useRef<maplibregl.Marker | null>(null);
  const hospitalMarkersRef = useRef<maplibregl.Marker[]>([]);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const onLocationChangeRef = useRef(onLocationChange);
  onLocationChangeRef.current = onLocationChange;

  const [mapReady, setMapReady] = useState(false);
  const [mapMode, setMapMode] = useState<MapMode>('online_fallback');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodePlaceResult[]>([]);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const reverseAndNotify = async (newLat: number, newLng: number) => {
    const roundedLat = Number(newLat.toFixed(5));
    const roundedLng = Number(newLng.toFixed(5));
    onLocationChangeRef.current(roundedLat, roundedLng);

    reverseAbortRef.current?.abort('superseded');
    const controller = new AbortController();
    reverseAbortRef.current = controller;

    try {
      const res = await fetch(
        `/api/geocode?lat=${roundedLat}&lng=${roundedLng}`,
        { signal: controller.signal }
      );
      if (res.ok) {
        const data = (await res.json()) as { address?: string };
        if (data.address && !controller.signal.aborted) {
          onLocationChangeRef.current(roundedLat, roundedLng, data.address);
        }
      }
    } catch {
      // Keep coordinates if geocode fails or was superseded
    }
  };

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
        center: [lng, lat],
        zoom: 13,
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

      const marker = new maplibregl.Marker({
        element: makeRiderPinEl(),
        draggable: true,
      })
        .setLngLat([lng, lat])
        .addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLngLat();
        reverseAndNotify(pos.lat, pos.lng);
      });

      map.on('click', (ev) => {
        marker.setLngLat([ev.lngLat.lng, ev.lngLat.lat]);
        reverseAndNotify(ev.lngLat.lat, ev.lngLat.lng);
      });

      map.on('load', () => {
        if (!cancelled) setMapReady(true);
      });

      mapRef.current = map;
      riderMarkerRef.current = marker;
    });

    return () => {
      cancelled = true;
      reverseAbortRef.current?.abort('unmount');
      searchAbortRef.current?.abort('unmount');
      hospitalMarkersRef.current.forEach((m) => m.remove());
      hospitalMarkersRef.current = [];
      riderMarkerRef.current?.remove();
      riderMarkerRef.current = null;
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
    const marker = riderMarkerRef.current;
    if (!map || !marker || !map.getStyle()) return;

    const current = marker.getLngLat();
    if (
      Math.abs(current.lat - lat) > 0.00001 ||
      Math.abs(current.lng - lng) > 0.00001
    ) {
      marker.setLngLat([lng, lat]);
      map.flyTo({
        center: [lng, lat],
        zoom: Math.max(map.getZoom(), 13),
        duration: 450,
      });
    }
  }, [lat, lng]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getStyle()) return;

    hospitalMarkersRef.current.forEach((m) => m.remove());
    hospitalMarkersRef.current = [];

    for (const h of hospitals) {
      const m = new maplibregl.Marker({ element: makeHospitalDotEl() })
        .setLngLat([h.lng, h.lat])
        .setPopup(buildSafePopup(h.name, h.address, h.phone, 10))
        .addTo(map);
      hospitalMarkersRef.current.push(m);
    }
  }, [mapReady, hospitals]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    searchAbortRef.current?.abort('superseded');
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearching(true);
    setSearchNotice(null);
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, {
        signal: controller.signal,
      });
      if (!res.ok) {
        setSearchNotice('Search service unavailable; click map or drag pin.');
        setSearchResults([]);
        return;
      }
      const data = (await res.json()) as { results?: GeocodePlaceResult[] };
      const results = data.results ?? [];
      setSearchResults(results);
      if (results.length === 0) {
        setSearchNotice('No matching locations found in NH45/Chennai corridor.');
      }
    } catch {
      if (!controller.signal.aborted) {
        setSearchNotice('Location search timed out; click map or drag pin.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setSearching(false);
      }
    }
  }

  function handleSelectPlace(place: GeocodePlaceResult) {
    setSearchResults([]);
    setSearchNotice(null);
    setSearchQuery(place.short_name);
    onLocationChange(
      Number(place.lat.toFixed(5)),
      Number(place.lng.toFixed(5)),
      place.display_name
    );
    mapRef.current?.flyTo({
      center: [place.lng, place.lat],
      zoom: 14,
      duration: 500,
    });
  }

  return (
    <div className="space-y-2.5">
      {/* Place Search Bar */}
      <div className="relative">
        <label htmlFor="rider-place-search" className="sr-only">
          Search road, landmark, or area
        </label>
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#737373] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              id="rider-place-search"
              type="text"
              maxLength={200}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search road, landmark, or area (e.g. SRM Potheri, Tambaram)..."
              className="w-full min-h-[44px] border border-[#D4D3CE] bg-white pl-8 pr-3 py-2 text-xs focus:outline-none focus:border-[#0B0B0C]"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="min-h-[44px] border border-[#0B0B0C] bg-[#0B0B0C] text-[#FAFAFA] px-3.5 py-2 font-mono text-xs hover:bg-[#262626] disabled:opacity-50 cursor-pointer shrink-0"
          >
            {searching ? '...' : 'SEARCH'}
          </button>
        </form>

        {searchNotice && (
          <p className="mt-1.5 font-mono text-[11px] text-[#525252]">
            {searchNotice}
          </p>
        )}

        {searchResults.length > 0 && (
          <div className="absolute z-20 left-0 right-0 mt-1 border border-[#0B0B0C] bg-white max-h-48 overflow-y-auto">
            {searchResults.map((place, idx) => (
              <button
                key={`${place.lat}-${place.lng}-${idx}`}
                type="button"
                onClick={() => handleSelectPlace(place)}
                className="w-full text-left px-3 py-2.5 border-b border-[#E5E4DF] last:border-b-0 hover:bg-[#F3F2EE] cursor-pointer"
              >
                <div className="text-xs font-medium text-[#0B0B0C]">
                  {place.short_name}
                </div>
                <div className="text-[11px] text-[#525252] break-words">
                  {place.display_name}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Interactive Map */}
      <div className="border border-[#D4D3CE] bg-[#F3F2EE]">
        <div
          ref={containerRef}
          className="w-full h-[280px] sm:h-[320px]"
          aria-label="Interactive Crash Location Picker Map"
        />
        <div className="border-t border-[#D4D3CE] bg-white px-2.5 py-1.5 font-mono text-[10px] text-[#0B0B0C] flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">
            {mapMode === 'local_pmtiles'
              ? 'LOCAL PMTILES (0ms)'
              : 'ONLINE FALLBACK'}
          </span>
          <span className="text-[#525252]">CLICK MAP OR DRAG RIDER PIN</span>
        </div>
      </div>
    </div>
  );
}
