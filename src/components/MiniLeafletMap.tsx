import { useEffect, useLayoutEffect, useRef } from 'react';
import L from 'leaflet';
import { encodeHtml } from '../../lib/inputGuard.ts';
import type { AirQualitySnapshot, HouseholdProfile } from '../../lib/types.ts';
import { pm25ColorHex } from '../utils/aqiUi.ts';

interface MiniLeafletMapProps {
  profile: HouseholdProfile;
  airQuality: AirQualitySnapshot;
  heightClass?: string;
}

function pm25SeverityCode(pm25: number): string {
  if (pm25 <= 15) return 'LOW';
  if (pm25 <= 55) return 'MOD';
  if (pm25 <= 150) return 'HIGH';
  return 'SEV';
}

/**
 * Compact Leaflet map (OpenStreetMap tiles) showing the home pin and nearest
 * OpenAQ monitoring stations coloured by PM2.5 + text severity codes so it never relies on colour alone.
 */
export function MiniLeafletMap({ profile, airQuality, heightClass = 'h-48' }: MiniLeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    if (mapRef.current && mapRef.current.getContainer() !== containerRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    if (!mapRef.current) {
      const map = L.map(containerRef.current, {
        center: [profile.lat, profile.lng],
        zoom: 11,
        zoomControl: true,
        scrollWheelZoom: false,
      });
      mapRef.current = map;

      const primaryLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '(c) OpenStreetMap contributors · OpenAQ',
      }).addTo(map);

      let switched = false;
      let errCount = 0;
      primaryLayer.on('tileerror', () => {
        errCount += 1;
        if (!switched && errCount >= 2) {
          switched = true;
          map.removeLayer(primaryLayer);
          L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '(c) OpenStreetMap contributors · CARTO · OpenAQ',
          }).addTo(map);
        }
      });
    }

    const map = mapRef.current;
    map.setView([profile.lat, profile.lng], 11);

    map.eachLayer((layer) => {
      if (!(layer instanceof L.TileLayer)) {
        map.removeLayer(layer);
      }
    });

    const homeIcon = L.divIcon({
      className: 'airally-home-mini',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:#0369A1;color:#FFFFFF;font-weight:700;font-size:10px;padding:3px 7px;border-radius:6px;white-space:nowrap;border:1.5px solid #FFFFFF;box-shadow:0 3px 8px rgba(0,0,0,0.28);">★ HOME</div>
        <div style="width:2px;height:10px;background:#0369A1;"></div>
        <div style="width:9px;height:9px;border-radius:9999px;background:#0369A1;border:1.5px solid #FFFFFF;"></div>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    L.marker([profile.lat, profile.lng], { icon: homeIcon })
      .addTo(map)
      .bindPopup(`<strong>Home</strong><br/>${encodeHtml(profile.city)}`);

    for (const st of airQuality.nearbyStations) {
      const hex = pm25ColorHex(st.pm25);
      const code = pm25SeverityCode(st.pm25);
      const stIcon = L.divIcon({
        className: 'airally-station-mini',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="background:#FFFFFF;color:#0F172A;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;padding:2px 6px;border-radius:6px;border:2px solid ${hex};white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.2);">
            ${Math.round(st.pm25)} · ${code}
          </div>
          <div style="width:2px;height:8px;background:${hex};"></div>
          <div style="width:8px;height:8px;border-radius:9999px;background:${hex};"></div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      L.marker([st.lat, st.lng], { icon: stIcon })
        .addTo(map)
        .bindPopup(
          `<strong>${encodeHtml(st.name)}</strong><br/>PM2.5: ${st.pm25} µg/m³ (${code})<br/>${st.distanceKm} km away`,
        );
    }

    const t1 = setTimeout(() => map.invalidateSize(), 80);
    const t2 = setTimeout(() => map.invalidateSize(), 350);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(() => map.invalidateSize());
      ro.observe(containerRef.current);
    }
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      ro?.disconnect();
    };
  }, [profile.lat, profile.lng, profile.city, airQuality]);

  useLayoutEffect(() => {
    if (mapRef.current) mapRef.current.invalidateSize();
  });

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  return (
    <div
      className={`w-full ${heightClass} rounded-xl overflow-hidden border border-[var(--border-hairline)] relative`}
      style={{ minHeight: '200px' }}
    >
      <div
        ref={containerRef}
        className="airally-map w-full h-full z-0"
        style={{ minHeight: '200px' }}
      />
    </div>
  );
}
