import { describe, expect, it } from 'vitest';
import {
  clearCourseOverride,
  DEFAULT_GLOBAL_SETTINGS,
  isFieldOverridden,
  resolveCourseSettings,
  setCourseOverride,
} from '../src/lib/settings';

describe('global & local override settings', () => {
  it('inherits global settings and supports per-field local override', () => {
    const global = { ...DEFAULT_GLOBAL_SETTINGS, durationMin: 15, attendanceMode: 'checkin_only' as const };
    let overrides = setCourseOverride(global, {}, 'attendanceMode', 'both');
    overrides = setCourseOverride(global, overrides, 'gpsRequired', false);

    expect(isFieldOverridden({ localOverrides: overrides }, 'attendanceMode')).toBe(true);
    expect(isFieldOverridden({ localOverrides: overrides }, 'durationMin')).toBe(false);

    const effective = resolveCourseSettings(global, overrides);
    expect(effective.attendanceMode).toBe('both');
    expect(effective.gpsRequired).toBe(false);
    expect(effective.durationMin).toBe(15);

    // Setting back to global value removes the override cleanly
    overrides = setCourseOverride(global, overrides, 'gpsRequired', true);
    expect(isFieldOverridden({ localOverrides: overrides }, 'gpsRequired')).toBe(false);

    // Explicit reset
    overrides = clearCourseOverride(overrides, 'attendanceMode');
    expect(resolveCourseSettings(global, overrides).attendanceMode).toBe('checkin_only');
  });
});
