/**
 * Compact embedded Leaflet map helper used inside cards to preview the household location
 * and nearby OpenAQ station PM2.5 severity pins.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import L from 'leaflet';
import { encodeHtml } from '../../lib/inputGuard.ts';
import type { AirQualitySnapshot, HouseholdProfile } from '../../lib/types.ts';
import { pm25ColorHex, pm25SeverityCode } from '../utils/aqiUi.ts';
import {
  attachMapResizeObservers,
  clearNonTileLayers,
  createHomeMarkerIcon,
  createLeafletMapWithFallback,
  createStationMarkerIcon,
} from '../utils/leafletHelpers.ts';

interface MiniLeafletMapProps {
  profile: HouseholdProfile;
  airQuality: AirQualitySnapshot;
  heightClass?: string;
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
      mapRef.current = createLeafletMapWithFallback({
        container: containerRef.current,
        lat: profile.lat,
        lng: profile.lng,
        zoom: 11,
        primaryAttribution: '(c) OpenStreetMap contributors · OpenAQ',
        fallbackAttribution: '(c) OpenStreetMap contributors · CARTO · OpenAQ',
      });
    }

    const map = mapRef.current;
    map.setView([profile.lat, profile.lng], 11);
    clearNonTileLayers(map);

    const homeIcon = createHomeMarkerIcon('', true);

    L.marker([profile.lat, profile.lng], { icon: homeIcon })
      .addTo(map)
      .bindPopup(`<strong>Home</strong><br/>${encodeHtml(profile.city)}`);

    for (const st of airQuality.nearbyStations) {
      const hex = pm25ColorHex(st.pm25);
      const code = pm25SeverityCode(st.pm25);
      const stIcon = createStationMarkerIcon(st.pm25, code, hex, true);

      L.marker([st.lat, st.lng], { icon: stIcon })
        .addTo(map)
        .bindPopup(
          `<strong>${encodeHtml(st.name)}</strong><br/>PM2.5: ${st.pm25} µg/m³ (${code})<br/>${st.distanceKm} km away`,
        );
    }

    return attachMapResizeObservers(map, containerRef.current);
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
