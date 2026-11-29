import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Clock,
  Compass,
  Download,
  Droplets,
  Navigation,
  Radio,
  Thermometer,
  Wind,
} from 'lucide-react';
import { encodeHtml } from '../../lib/inputGuard.ts';
import type { AirQualitySnapshot, ForecastHour, HouseholdProfile } from '../../lib/types.ts';
import type { I18nDict } from '../i18n/index.ts';
import {
  AQI_LEVEL_VISUALS,
  degToCardinal,
  formatHourFull,
  formatHourShort,
  pm25ColorHex,
  resolveAqiDisplay,
  type AqiStandard,
} from '../utils/aqiUi.ts';

interface LiveMapViewProps {
  profile: HouseholdProfile;
  airQuality: AirQualitySnapshot | null;
  loading: boolean;
  dataSaver?: boolean;
  aqiStandard?: AqiStandard;
  dict: I18nDict;
}

function pm25SeverityCode(pm25: number): string {
  if (pm25 <= 15) return 'LOW';
  if (pm25 <= 55) return 'MOD';
  if (pm25 <= 150) return 'HIGH';
  return 'SEV';
}

export function LiveMapView({
  profile,
  airQuality,
  loading,
  dataSaver = false,
  aqiStandard = 'india',
  dict,
}: LiveMapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const [selectedHour, setSelectedHour] = useState<ForecastHour | null>(null);

  useEffect(() => {
    // Tear down map when switching into Data-Saver mode or while loading skeleton replaces the container.
    if (dataSaver || loading || !airQuality || !mapContainerRef.current) {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
      return;
    }

    // Defensive guard: if React mounted a fresh container div, discard any stale detached Leaflet instance.
    if (
      mapInstanceRef.current &&
      mapInstanceRef.current.getContainer() !== mapContainerRef.current
    ) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [profile.lat, profile.lng],
        zoom: 12,
        zoomControl: true,
        scrollWheelZoom: false,
      });
      mapInstanceRef.current = map;

      const osmAttr =
        '(c) <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · Station data from <a href="https://openaq.org" target="_blank" rel="noreferrer">OpenAQ</a>';
      const primaryLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: osmAttr,
      }).addTo(map);

      let switchedToFallback = false;
      let tileErrorCount = 0;
      primaryLayer.on('tileerror', () => {
        tileErrorCount += 1;
        if (!switchedToFallback && tileErrorCount >= 2) {
          switchedToFallback = true;
          map.removeLayer(primaryLayer);
          L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: `${osmAttr} · CARTO`,
          }).addTo(map);
        }
      });
    }

    const map = mapInstanceRef.current;
    map.setView([profile.lat, profile.lng], 12);

    map.eachLayer((layer) => {
      if (!(layer instanceof L.TileLayer)) {
        map.removeLayer(layer);
      }
    });

    const safeCityTitle = encodeHtml(profile.city.split(',')[0] ?? '');
    const safeCityFull = encodeHtml(profile.city);

    const homeIcon = L.divIcon({
      className: 'airally-home-pin',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:#0369A1;color:#FFFFFF;font-weight:700;font-size:11px;padding:4px 9px;border-radius:8px;white-space:nowrap;box-shadow:0 6px 16px rgba(3,105,161,0.38);border:1.5px solid #FFFFFF;">★ HOME · ${safeCityTitle}</div>
        <div style="width:2px;height:16px;background:#0369A1;"></div>
        <div style="width:12px;height:12px;border-radius:9999px;background:#0369A1;border:2px solid #FFFFFF;"></div>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    L.marker([profile.lat, profile.lng], { icon: homeIcon })
      .addTo(map)
      .bindPopup(
        `<div style="font-family:inherit;min-width:170px;">
          <div style="font-weight:700;font-size:13px;">Your Home</div>
          <div style="font-size:12px;margin-top:2px;">${safeCityFull}</div>
          <div style="font-size:11px;margin-top:6px;font-family:monospace;">${profile.lat.toFixed(4)}, ${profile.lng.toFixed(4)}</div>
        </div>`,
      );

    if (airQuality.nearbyStations.length > 0) {
      for (const st of airQuality.nearbyStations) {
        const hex = pm25ColorHex(st.pm25);
        const code = pm25SeverityCode(st.pm25);
        const stDisplay = resolveAqiDisplay(st.pm25, st.aqi, aqiStandard);
        const safeStationName = encodeHtml(st.name);
        const safeScaleLabel = encodeHtml(stDisplay.label);
        const stIcon = L.divIcon({
          className: 'airally-station-pin',
          html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
            <div style="background:#FFFFFF;color:#0F172A;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;padding:3px 7px;border-radius:7px;border:2px solid ${hex};white-space:nowrap;box-shadow:0 4px 12px rgba(15,23,42,0.18);">
              ${Math.round(st.pm25)} µg/m³ · ${code}
            </div>
            <div style="width:2px;height:14px;background:${hex};"></div>
            <div style="width:10px;height:10px;border-radius:9999px;background:${hex};"></div>
          </div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });

        L.marker([st.lat, st.lng], { icon: stIcon })
          .addTo(map)
          .bindPopup(
            `<div style="font-family:inherit;min-width:190px;">
              <div style="font-weight:700;font-size:13px;">${safeStationName}</div>
              <div style="font-size:12px;margin-top:4px;">PM2.5: <strong>${st.pm25} µg/m³ (${code})</strong> · ${safeScaleLabel} <strong>${stDisplay.value}</strong></div>
              <div style="font-size:11px;margin-top:4px;">${st.distanceKm} km from home · OpenAQ</div>
            </div>`,
          );

        L.polyline(
          [
            [profile.lat, profile.lng],
            [st.lat, st.lng],
          ],
          { color: '#0369A1', weight: 1.5, opacity: 0.45, dashArray: '4 6' },
        ).addTo(map);
      }
    }

    const rad = ((airQuality.currentWeather.windDirDeg + 180) * Math.PI) / 180;
    const lenDeg = 0.03;
    const endLat = profile.lat + Math.cos(rad) * lenDeg;
    const endLng = profile.lng + Math.sin(rad) * lenDeg;
    L.polyline(
      [
        [profile.lat, profile.lng],
        [endLat, endLng],
      ],
      { color: '#0369A1', weight: 3, opacity: 0.85 },
    ).addTo(map);

    const t1 = setTimeout(() => map.invalidateSize(), 80);
    const t2 = setTimeout(() => map.invalidateSize(), 350);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
      ro = new ResizeObserver(() => map.invalidateSize());
      ro.observe(mapContainerRef.current);
    }

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      ro?.disconnect();
    };
  }, [profile.lat, profile.lng, profile.city, airQuality, aqiStandard, loading, dataSaver]);

  // Fire invalidateSize after every render when a map exists (catches tab-switch and resize).
  useLayoutEffect(() => {
    if (mapInstanceRef.current) mapInstanceRef.current.invalidateSize();
  });

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  const handleExportHourlyCsv = () => {
    if (!airQuality) return;
    const rows = [
      [
        'Hour',
        'PM2.5 (ug/m3)',
        aqiStandard === 'india' ? 'India AQI (CPCB)' : 'US AQI',
        'Temp (C)',
        'Wind (km/h)',
        'Humidity (%)',
        'Inversion Risk',
      ],
      ...airQuality.hourly.map((h) => [
        formatHourFull(h.hour),
        h.pm25,
        resolveAqiDisplay(h.pm25, h.aqi, aqiStandard).value,
        h.tempC,
        h.windKmh,
        h.humidity,
        h.inversionRisk,
      ]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `airally-24h-forecast-${profile.pincode || 'local'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading || !airQuality) {
    return (
      <div className="space-y-4">
        <div className="h-[340px] rounded-2xl frosted-panel animate-pulse" />
        <div className="h-44 rounded-2xl frosted-panel animate-pulse" />
      </div>
    );
  }

  const aqiDisplay = resolveAqiDisplay(airQuality.pm25, airQuality.aqi, aqiStandard);
  const levelVis = AQI_LEVEL_VISUALS[aqiDisplay.level];
  const maxPm = Math.max(100, ...airQuality.hourly.map((h) => h.pm25));
  const inspected =
    selectedHour ?? airQuality.hourly[airQuality.bestWindow.startHour] ?? airQuality.hourly[0];
  const locationTime = new Date(airQuality.timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="retro-editorial-scope space-y-6">
      <div className="retro-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--retro-ink)]">
              Live Air &amp; Map
            </h1>
            <span className="retro-highlight-bar text-xs">
              {airQuality.demoMode ? (
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {airQuality.demoMode ? dict.badges.demo : dict.badges.live} · {locationTime}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[var(--retro-ink-soft)]">
            Inspect nearby monitoring stations, wind drift, and the safest ventilation slots for the
            next 24 hours.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportHourlyCsv}
          className="retro-btn retro-btn-lilac text-xs whitespace-nowrap self-start md:self-center"
        >
          <span>Export 24h CSV</span>
          <span className="retro-btn-circle">
            <Download className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>

      {/* Location Status Card + Leaflet Map (Single column below 768px) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
        <div className="md:col-span-4 retro-card p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b-[1.5px] border-[var(--retro-border)]">
              <span
                className={`retro-display text-sm font-extrabold inline-flex items-center gap-1.5 ${levelVis.textClass}`}
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {aqiDisplay.categoryLabel}
              </span>
              <span className="text-xs font-mono-tabular font-bold text-[var(--retro-muted)]">
                {airQuality.demoMode ? dict.badges.demo : dict.badges.live} · {locationTime}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="retro-card-obsidian p-4">
                <div className="text-[11px] font-bold uppercase text-slate-300">
                  {aqiDisplay.label}
                </div>
                <div className="text-3xl font-extrabold font-mono-tabular text-white mt-1">
                  {aqiDisplay.value}
                </div>
              </div>
              <div className="retro-card-obsidian p-4">
                <div className="text-[11px] font-bold uppercase text-slate-300">PM2.5 µg/m³</div>
                <div className="text-3xl font-extrabold font-mono-tabular text-[#f3fa8e] mt-1">
                  {airQuality.pm25}
                </div>
              </div>
            </div>

            <div className="retro-card-lilac p-3.5 grid grid-cols-3 gap-2">
              <div>
                <div className="text-[10px] font-bold uppercase text-[#111111] flex items-center gap-1">
                  <Thermometer className="w-3 h-3" /> Temp
                </div>
                <div className="text-sm font-extrabold font-mono-tabular text-[#111111] mt-0.5">
                  {airQuality.currentWeather.tempC}°C
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#111111] flex items-center gap-1">
                  <Wind className="w-3 h-3" /> Wind
                </div>
                <div className="text-sm font-extrabold font-mono-tabular text-[#111111] mt-0.5">
                  {airQuality.currentWeather.windKmh} km/h
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#111111] flex items-center gap-1">
                  <Droplets className="w-3 h-3" /> RH
                </div>
                <div className="text-sm font-extrabold font-mono-tabular text-[#111111] mt-0.5">
                  {airQuality.currentWeather.humidity}%
                </div>
              </div>
            </div>
          </div>

          <div className="text-xs text-[var(--retro-ink-soft)] leading-relaxed space-y-1.5 retro-dashed-rule pt-3.5">
            <div className="flex items-start gap-2">
              <Radio className="w-3.5 h-3.5 text-[var(--retro-ink)] mt-0.5 shrink-0" />
              <span>{airQuality.sourceLabel}</span>
            </div>
            <div className="flex items-center gap-2 text-[var(--retro-muted)]">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono-tabular font-bold">{locationTime}</span>
              <span aria-hidden="true">·</span>
              <span>
                Inversion:{' '}
                <strong className="text-[var(--retro-ink)] capitalize">
                  {airQuality.currentWeather.inversionRisk}
                </strong>
              </span>
            </div>
          </div>
        </div>

        <div
          className="md:col-span-8 retro-card overflow-hidden relative flex flex-col"
          style={{ minHeight: '360px' }}
        >
          {dataSaver ? (
            <div className="p-5 space-y-3" data-testid="live-map-data-saver">
              <div className="retro-sticky-note p-4 space-y-1.5">
                <div className="retro-display text-sm font-extrabold">
                  Data-Saver Mode Active — Map Tiles Skipped
                </div>
                <p className="text-xs">
                  Showing lightweight station readings for {profile.city} (
                  {airQuality.nearbyStations.length} station(s) within 25 km):
                </p>
              </div>
              {airQuality.nearbyStations.length === 0 ? (
                <p className="text-xs text-[var(--retro-muted)]">
                  No nearby OpenAQ ground stations found; using modelled PM2.5 ({airQuality.pm25}{' '}
                  µg/m³).
                </p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {airQuality.nearbyStations.map((st, idx) => (
                    <li
                      key={st.id}
                      className="kpi-tile p-3 flex items-center justify-between gap-2"
                    >
                      <span className="font-bold text-[var(--retro-ink)] flex items-center gap-2">
                        <span className="retro-step-num text-sm">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {st.name}
                      </span>
                      <span className="retro-highlight-bar text-xs">
                        {st.pm25} µg/m³ · {st.distanceKm} km
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <>
              <div
                ref={mapContainerRef}
                data-testid="live-map-canvas"
                className="airally-map w-full flex-1 z-0"
                style={{ minHeight: '360px' }}
              />

              <div className="absolute top-3 right-3 z-[400] bg-[var(--retro-card)] border-[1.5px] border-[var(--retro-border)] shadow-[0_3px_0_var(--retro-shadow)] rounded-2xl px-3 py-2 flex items-center gap-2.5">
                <div
                  className="w-8 h-8 rounded-full bg-[#f3fa8e] border-[1.5px] border-[#111111] flex items-center justify-center"
                  title={`Wind from ${degToCardinal(airQuality.currentWeather.windDirDeg)}`}
                >
                  <Navigation
                    className="w-4 h-4 text-[#111111]"
                    style={{
                      transform: `rotate(${airQuality.currentWeather.windDirDeg + 180}deg)`,
                    }}
                  />
                </div>
                <div>
                  <div className="text-xs font-extrabold font-mono-tabular text-[var(--retro-ink)]">
                    {airQuality.currentWeather.windKmh} km/h{' '}
                    {degToCardinal(airQuality.currentWeather.windDirDeg)}
                  </div>
                  <div className="text-[11px] text-[var(--retro-muted)] flex items-center gap-1">
                    <Compass className="w-3 h-3" /> Wind drift
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 24-Hour PM2.5 & Wind Timeline Chart (Non-colour-only: ★ Best, ! Peak, hatched Severe bars) */}
      <section className="retro-card p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3.5 border-b-[1.5px] border-[var(--retro-border)]">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
              24-Hour PM2.5 &amp; Wind Windows
            </h2>
            <p className="text-xs text-[var(--retro-ink-soft)] mt-0.5">
              ★ Best window:{' '}
              <span className="text-[var(--accent-emerald)] font-bold font-mono-tabular">
                {formatHourFull(airQuality.bestWindow.startHour)} –{' '}
                {formatHourFull(airQuality.bestWindow.endHour)} ({airQuality.bestWindow.avgPm25}{' '}
                µg/m³)
              </span>
              {' · '}! Peak smog:{' '}
              <span className="text-[var(--accent-crimson)] font-bold font-mono-tabular">
                {formatHourFull(airQuality.worstWindow.startHour)} –{' '}
                {formatHourFull(airQuality.worstWindow.endHour)} ({airQuality.worstWindow.avgPm25}{' '}
                µg/m³)
              </span>
            </p>
          </div>

          {inspected && (
            <div className="retro-highlight-bar text-xs px-3 py-1.5 shrink-0">
              <strong>{formatHourFull(inspected.hour)}</strong>
              {' · '}PM2.5 {inspected.pm25} µg/m³ ({pm25SeverityCode(inspected.pm25)}) · Wind{' '}
              {inspected.windKmh} km/h
            </div>
          )}
        </div>

        <div className="mt-5 overflow-x-auto pb-2">
          <div className="min-w-[540px] grid grid-cols-24 gap-1 items-end h-40">
            {airQuality.hourly.slice(0, 24).map((h) => {
              const heightPct = Math.max(12, Math.round((h.pm25 / maxPm) * 100));
              const isBest =
                h.hour >= airQuality.bestWindow.startHour &&
                h.hour < airQuality.bestWindow.startHour + 3;
              const isWorst =
                h.hour >= airQuality.worstWindow.startHour &&
                h.hour < airQuality.worstWindow.startHour + 3;
              const isSelected = inspected?.hour === h.hour;

              return (
                <button
                  key={h.hour}
                  type="button"
                  onClick={() => setSelectedHour(h)}
                  onMouseEnter={() => setSelectedHour(h)}
                  aria-label={`${formatHourFull(h.hour)}: PM2.5 ${h.pm25} micrograms, ${pm25SeverityCode(h.pm25)}, wind ${h.windKmh} km/h`}
                  className={`flex flex-col items-center justify-end h-full rounded-md pt-1 cursor-pointer ${
                    isSelected
                      ? 'ring-2 ring-[var(--retro-ink)] bg-[#f3fa8e]/45 dark:bg-[#b287f5]/25'
                      : ''
                  }`}
                >
                  <span
                    className="text-[10px] font-bold leading-none mb-1 h-3 text-[var(--retro-ink)]"
                    aria-hidden="true"
                  >
                    {isBest ? '★' : isWorst ? '!' : ''}
                  </span>
                  <div className="w-full px-0.5 flex-1 flex items-end">
                    <div
                      className="w-full rounded-t-sm border-[1.5px] border-[#111111]"
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: isBest ? '#047857' : pm25ColorHex(h.pm25),
                        backgroundImage:
                          h.pm25 >= 150
                            ? 'repeating-linear-gradient(-45deg, rgba(255,255,255,0.3) 0 3px, transparent 3px 6px)'
                            : undefined,
                        opacity: isSelected ? 1 : isBest ? 0.96 : 0.82,
                      }}
                    />
                  </div>
                  <span className="text-[10px] font-mono-tabular font-bold text-[var(--retro-muted)] mt-1.5">
                    {h.hour % 3 === 0 ? formatHourShort(h.hour) : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Hourly Forecast Summary Table (Serrated Typewriter Receipt) */}
      <section className="retro-receipt p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-[1.5px] border-dashed border-[var(--retro-border)]">
          <h2 className="text-lg font-extrabold text-[var(--retro-ink)]">
            Hourly Forecast Summary
          </h2>
          <span className="text-xs font-mono-tabular text-[var(--retro-muted)]">
            Inversion proxy:{' '}
            {airQuality.currentWeather.inversionProxyUsed === 'boundary_layer_height'
              ? 'Boundary-layer height'
              : 'Cold temp + low wind'}
          </span>
        </div>

        <div className="overflow-x-auto rounded-xl border-[1.5px] border-[var(--retro-border)] bg-[var(--retro-card)]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[var(--retro-card-alt)] border-b-[1.5px] border-[var(--retro-border)] text-[var(--retro-ink)] uppercase text-[11px]">
                <th className="py-2.5 px-3.5 font-extrabold">Time</th>
                <th className="py-2.5 px-3.5 font-extrabold text-right">PM2.5 (µg/m³)</th>
                <th className="py-2.5 px-3.5 font-extrabold text-right">
                  {aqiStandard === 'india' ? 'India AQI' : 'US AQI'}
                </th>
                <th className="py-2.5 px-3.5 font-extrabold text-right">Wind (km/h)</th>
                <th className="py-2.5 px-3.5 font-extrabold text-right">Temp (°C)</th>
                <th className="py-2.5 px-3.5 font-extrabold">Inversion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dashed divide-[var(--retro-rule)] font-mono-tabular">
              {airQuality.hourly
                .filter((_, idx) => idx % 2 === 0)
                .map((h) => {
                  const isBest =
                    h.hour >= airQuality.bestWindow.startHour &&
                    h.hour < airQuality.bestWindow.startHour + 3;
                  return (
                    <tr
                      key={h.hour}
                      className={
                        isBest
                          ? 'bg-[#f3fa8e]/45 dark:bg-[#b287f5]/15'
                          : 'hover:bg-[var(--retro-card-alt)]'
                      }
                    >
                      <td className="py-2.5 px-3.5 font-bold text-[var(--retro-ink)]">
                        {formatHourFull(h.hour)}
                        {isBest && (
                          <span className="ml-2 retro-highlight-bar text-[10px]">★ Best slot</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-bold text-[var(--retro-ink)]">
                        {h.pm25.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right text-[var(--retro-ink)]">
                        {resolveAqiDisplay(h.pm25, h.aqi, aqiStandard).value}
                      </td>
                      <td className="py-2.5 px-3.5 text-right text-[var(--retro-ink-soft)]">
                        {h.windKmh.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right text-[var(--retro-ink-soft)]">
                        {h.tempC.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-3.5 capitalize font-bold">
                        <span
                          className={
                            h.inversionRisk === 'high'
                              ? 'text-[var(--accent-crimson)]'
                              : h.inversionRisk === 'moderate'
                                ? 'text-[var(--accent-amber)]'
                                : 'text-[var(--accent-emerald)]'
                          }
                        >
                          {h.inversionRisk}
                        </span>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
