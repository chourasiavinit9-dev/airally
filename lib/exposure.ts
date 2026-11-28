/**
 * Deterministic exposure and India/US AQI math exports for server modules.
 * Thin re-export layer delegating all calculations to `src/lib/impactEngine.ts`.
 */
export {
  aqiToLevel,
  buildBaselineSchedule,
  buildPlannedSchedule,
  calculateExposureReceipt,
  computeCigaretteEquivalentAid,
  getActivityForCommute,
  indiaAqiCategoryLabel,
  indiaAqiToLevel,
  pm25ToIndiaAqi,
  pm25ToUsAqi,
  selectDefaultInterventions,
  type CigaretteEquivalentAid,
  type HourlyScheduleSlot,
  type PlanInterventionFlags,
} from '../src/lib/impactEngine.ts';
