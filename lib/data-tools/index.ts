/**
 * Barrel re-export preserving the public surface of `lib/data-tools.ts` across
 * curated demo seeds, geocoding, OpenAQ station discovery, and live/demo snapshots.
 */
export { buildDemoAirQualitySnapshot, getAirQualityAndForecast } from './airSnapshot.ts';
export {
  getFilteredHacks,
  loadCommunityDemo,
  loadDemoSmogSeed,
  loadHacksLibrary,
} from './demoSeeds.ts';
export { reverseGeocodeCoords, searchCities } from './geocoding.ts';
export {
  fetchNearestOpenAqStations,
  isStationFreshForLiveCurrent,
  selectFreshOpenAqLocations,
  selectNewestValidPm25Reading,
} from './stations.ts';
export { haversineKm, logDataWarning } from './shared.ts';
