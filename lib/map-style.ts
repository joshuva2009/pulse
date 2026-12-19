'use client';

import * as maplibregl from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';

let protocolRegistered = false;

if (typeof window !== 'undefined') {
  maplibregl.setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.mjs`);
}

/**
 * Registers the `pmtiles://` protocol once on the browser client.
 * Safe against React Strict Mode double-mounting.
 */
export function ensurePmtilesProtocol(): void {
  if (typeof window === 'undefined' || protocolRegistered) return;
  maplibregl.setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.mjs`);
  const protocol = new Protocol();
  type ProtocolResult = Awaited<ReturnType<maplibregl.AddProtocolAction>>;
  maplibregl.addProtocol('pmtiles', async (params, abortController) => {
    if (abortController.signal.aborted) {
      return { data: new ArrayBuffer(0) };
    }
    const localController = new AbortController();
    try {
      const tile = (await protocol.tile(
        params,
        localController
      )) as ProtocolResult;
      if (abortController.signal.aborted) {
        return { data: new ArrayBuffer(0) };
      }
      return tile;
    } catch (err) {
      const name = (err as { name?: string } | undefined)?.name;
      if (abortController.signal.aborted || name === 'AbortError') {
        return { data: new ArrayBuffer(0) };
      }
      throw err;
    }
  });
  protocolRegistered = true;
}

export type MapMode = 'local_pmtiles' | 'online_fallback';

function buildLocalPmtilesStyle(origin: string): StyleSpecification {
  return {
    version: 8,
    name: 'Pulse Monochrome Clinical (Local PMTiles)',
    sources: {
      protomaps: {
        type: 'vector',
        url: `pmtiles://${origin}/maps/corridor.pmtiles`,
        attribution: 'OpenStreetMap / Protomaps (Local)',
      },
    },
    layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#F3F2EE' },
    },
    {
      id: 'earth',
      type: 'fill',
      source: 'protomaps',
      'source-layer': 'earth',
      paint: { 'fill-color': '#F3F2EE' },
    },
    {
      id: 'landuse-park',
      type: 'fill',
      source: 'protomaps',
      'source-layer': 'landuse',
      paint: { 'fill-color': '#EAE9E4' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'protomaps',
      'source-layer': 'water',
      paint: { 'fill-color': '#DFDDD7' },
    },
    {
      id: 'roads-minor',
      type: 'line',
      source: 'protomaps',
      'source-layer': 'roads',
      filter: ['in', 'pmap:kind', 'minor_road', 'other'],
      paint: {
        'line-color': '#CFCBC2',
        'line-width': 1,
      },
    },
    {
      id: 'roads-major',
      type: 'line',
      source: 'protomaps',
      'source-layer': 'roads',
      filter: ['in', 'pmap:kind', 'major_road', 'medium_road'],
      paint: {
        'line-color': '#737373',
        'line-width': 1.5,
      },
    },
    {
      id: 'roads-highway',
      type: 'line',
      source: 'protomaps',
      'source-layer': 'roads',
      filter: ['==', 'pmap:kind', 'highway'],
      paint: {
        'line-color': '#0B0B0C',
        'line-width': 2.2,
      },
    },
    {
      id: 'buildings',
      type: 'fill',
      source: 'protomaps',
      'source-layer': 'buildings',
      paint: {
        'fill-color': '#E5E4DF',
        'fill-opacity': 0.7,
      },
    },
  ],
  };
}

const ONLINE_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  name: 'Pulse Monochrome Clinical (CARTO Fallback)',
  sources: {
    carto: {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
        'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
        'https://c.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
      ],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    },
  },
  layers: [
    {
      id: 'carto-positron',
      type: 'raster',
      source: 'carto',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

/**
 * Checks if `/maps/corridor.pmtiles` is served locally; if 200 OK, uses local
 * zero-latency PMTiles vector style, otherwise falls back cleanly to CARTO Positron.
 */
export async function resolveMapStyle(): Promise<{
  mode: MapMode;
  style: StyleSpecification;
}> {
  ensurePmtilesProtocol();

  try {
    const res = await fetch('/maps/corridor.pmtiles', {
      method: 'HEAD',
      cache: 'no-store',
    });
    if (res.ok) {
      return {
        mode: 'local_pmtiles',
        style: buildLocalPmtilesStyle(window.location.origin),
      };
    }
  } catch {
    // Local file not available; fall back to online raster tiles
  }

  return { mode: 'online_fallback', style: ONLINE_FALLBACK_STYLE };
}
