import type { Course, CourseOverrides, RollcallSettings } from '../types';

export const DEFAULT_GLOBAL_SETTINGS: RollcallSettings = {
  durationMin: 15,
  rotateSec: 20,
  lateAfterMin: 10,
  attendanceMode: 'checkin_only',
  openMode: 'manual',
  autoOpenBeforeMin: 5,
  gpsRequired: true,
  gpsRadiusM: 100,
  deviceLockEnabled: true,
  allowUnlisted: false,
};

/** Resolve effective settings for a course by merging Global defaults with Local overrides. */
export function resolveCourseSettings(
  globalSettings: RollcallSettings,
  localOverrides: CourseOverrides
): RollcallSettings {
  const merged = { ...globalSettings };
  (Object.keys(localOverrides) as (keyof RollcallSettings)[]).forEach((key) => {
    const val = localOverrides[key];
    if (val !== undefined) {
      (merged as Record<string, unknown>)[key] = val;
    }
  });
  return merged;
}

/** Check whether a specific field is locally overridden on a course. */
export function isFieldOverridden<K extends keyof RollcallSettings>(
  course: Pick<Course, 'localOverrides'>,
  field: K
): boolean {
  return course.localOverrides[field] !== undefined;
}

/** Return updated localOverrides with a single field set (or cleared if it matches global). */
export function setCourseOverride<K extends keyof RollcallSettings>(
  globalSettings: RollcallSettings,
  localOverrides: CourseOverrides,
  field: K,
  value: RollcallSettings[K]
): CourseOverrides {
  const next = { ...localOverrides };
  if (globalSettings[field] === value) {
    delete next[field];
  } else {
    next[field] = value;
  }
  return next;
}

/** Reset a single field back to Global inheritance. */
export function clearCourseOverride<K extends keyof RollcallSettings>(
  localOverrides: CourseOverrides,
  field: K
): CourseOverrides {
  const next = { ...localOverrides };
  delete next[field];
  return next;
}
