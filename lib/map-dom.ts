'use client';

import * as maplibregl from 'maplibre-gl';

/**
 * Builds a MapLibre Popup safely using DOM nodes and `textContent`
 * (prevents XSS from untrusted addresses, hospital names, or user input).
 */
export function buildSafePopup(
  title: string,
  subtitle?: string | null,
  meta?: string | null,
  offset = 12
): maplibregl.Popup {
  const wrapper = document.createElement('div');
  wrapper.style.cssText =
    'font-family:var(--font-inter),sans-serif;font-size:11px;color:#0B0B0C;max-width:240px;word-break:break-word;';

  const titleEl = document.createElement('div');
  titleEl.style.fontWeight = '600';
  titleEl.textContent = title;
  wrapper.appendChild(titleEl);

  if (subtitle) {
    const subEl = document.createElement('div');
    subEl.style.cssText = 'color:#525252;margin-top:2px;';
    subEl.textContent = subtitle;
    wrapper.appendChild(subEl);
  }

  if (meta) {
    const metaEl = document.createElement('div');
    metaEl.style.cssText =
      'font-family:var(--font-ibm-plex-mono),monospace;font-size:10px;margin-top:4px;color:#0B0B0C;';
    metaEl.textContent = meta;
    wrapper.appendChild(metaEl);
  }

  return new maplibregl.Popup({ offset }).setDOMContent(wrapper);
}
