/**
 * Shared Leaflet map initialization, OSM->CARTO tile fallback, marker icon builders,
 * and resize observer cleanup shared by `LiveMapView` and `MiniLeafletMap`.
 */
import L from 'leaflet';

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const CARTO_VOYAGER_TILE_URL =
  'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';
const OSM_MAX_ZOOM = 18;
const CARTO_MAX_ZOOM = 19;
const TILE_ERROR_FALLBACK_THRESHOLD = 2;
const MAP_RESIZE_EARLY_MS = 80;
const MAP_RESIZE_SETTLE_MS = 350;

/** Options configuring Leaflet tile layer creation and fallback attribution. */
export interface CreateTileMapOptions {
  container: HTMLElement;
  lat: number;
  lng: number;
  zoom: number;
  primaryAttribution: string;
  fallbackAttribution: string;
}

/**
 * Mounts an OpenStreetMap tile layer onto a Leaflet map and switches automatically
 * to CARTO Voyager tiles after repeated tile errors.
 */
export function createLeafletMapWithFallback({
  container,
  lat,
  lng,
  zoom,
  primaryAttribution,
  fallbackAttribution,
}: CreateTileMapOptions): L.Map {
  const map = L.map(container, {
    center: [lat, lng],
    zoom,
    zoomControl: true,
    scrollWheelZoom: false,
  });

  const primaryLayer = L.tileLayer(OSM_TILE_URL, {
    maxZoom: OSM_MAX_ZOOM,
    attribution: primaryAttribution,
  }).addTo(map);

  let switched = false;
  let errorCount = 0;
  primaryLayer.on('tileerror', () => {
    errorCount += 1;
    if (!switched && errorCount >= TILE_ERROR_FALLBACK_THRESHOLD) {
      switched = true;
      map.removeLayer(primaryLayer);
      L.tileLayer(CARTO_VOYAGER_TILE_URL, {
        maxZoom: CARTO_MAX_ZOOM,
        attribution: fallbackAttribution,
      }).addTo(map);
    }
  });

  return map;
}

/** Removes all non-tile overlays (markers, polylines) before re-rendering updated stations. */
export function clearNonTileLayers(map: L.Map): void {
  map.eachLayer((layer) => {
    if (!(layer instanceof L.TileLayer)) {
      map.removeLayer(layer);
    }
  });
}

/** Builds the home pin `L.DivIcon` for either the full map or compact onboarding mini-map. */
export function createHomeMarkerIcon(citySuffixHtml: string, compact: boolean): L.DivIcon {
  if (compact) {
    return L.divIcon({
      className: 'airally-home-mini',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:#0369A1;color:#FFFFFF;font-weight:700;font-size:10px;padding:3px 7px;border-radius:6px;white-space:nowrap;border:1.5px solid #FFFFFF;box-shadow:0 3px 8px rgba(0,0,0,0.28);">★ HOME</div>
        <div style="width:2px;height:10px;background:#0369A1;"></div>
        <div style="width:9px;height:9px;border-radius:9999px;background:#0369A1;border:1.5px solid #FFFFFF;"></div>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
  }
  return L.divIcon({
    className: 'airally-home-pin',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:#0369A1;color:#FFFFFF;font-weight:700;font-size:11px;padding:4px 9px;border-radius:8px;white-space:nowrap;box-shadow:0 6px 16px rgba(3,105,161,0.38);border:1.5px solid #FFFFFF;">★ HOME · ${citySuffixHtml}</div>
        <div style="width:2px;height:16px;background:#0369A1;"></div>
        <div style="width:12px;height:12px;border-radius:9999px;background:#0369A1;border:2px solid #FFFFFF;"></div>
      </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

/** Builds a station PM2.5 + text severity badge `L.DivIcon`. */
export function createStationMarkerIcon(
  pm25: number,
  severityCode: string,
  hexColor: string,
  compact: boolean,
): L.DivIcon {
  const rounded = Math.round(pm25);
  if (compact) {
    return L.divIcon({
      className: 'airally-station-mini',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="background:#FFFFFF;color:#0F172A;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;padding:2px 6px;border-radius:6px;border:2px solid ${hexColor};white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.2);">
            ${rounded} · ${severityCode}
          </div>
          <div style="width:2px;height:8px;background:${hexColor};"></div>
          <div style="width:8px;height:8px;border-radius:9999px;background:${hexColor};"></div>
        </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
  }
  return L.divIcon({
    className: 'airally-station-pin',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
            <div style="background:#FFFFFF;color:#0F172A;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;padding:3px 7px;border-radius:7px;border:2px solid ${hexColor};white-space:nowrap;box-shadow:0 4px 12px rgba(15,23,42,0.18);">
              ${rounded} µg/m³ · ${severityCode}
            </div>
            <div style="width:2px;height:14px;background:${hexColor};"></div>
            <div style="width:10px;height:10px;border-radius:9999px;background:${hexColor};"></div>
          </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

/**
 * Schedules `map.invalidateSize()` after initial animation frames settle and tracks
 * container resizes via `ResizeObserver`. Returns a React `useEffect` cleanup callback.
 */
export function attachMapResizeObservers(map: L.Map, container: HTMLElement | null): () => void {
  const earlyTimer = setTimeout(() => map.invalidateSize(), MAP_RESIZE_EARLY_MS);
  const settleTimer = setTimeout(() => map.invalidateSize(), MAP_RESIZE_SETTLE_MS);
  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined' && container) {
    resizeObserver = new ResizeObserver(() => map.invalidateSize());
    resizeObserver.observe(container);
  }
  return () => {
    clearTimeout(earlyTimer);
    clearTimeout(settleTimer);
    resizeObserver?.disconnect();
  };
}
