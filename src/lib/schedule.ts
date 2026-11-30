import type { Course, RollcallSettings } from '../types';
import { TAIPEI_OFFSET_MS } from './crypto';
import { resolveCourseSettings } from './settings';

function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

/** Get Taipei local day-of-week (0..6) and minutes since midnight (0..1439). */
export function getTaipeiClock(nowMs: number): { dayOfWeek: number; minutesOfDay: number } {
  const d = new Date(nowMs + TAIPEI_OFFSET_MS);
  return {
    dayOfWeek: d.getUTCDay(),
    minutesOfDay: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

export interface CourseMatch {
  course: Course;
  reason: 'in_class' | 'upcoming';
  minutesDelta: number; // 0 if in_class; >0 if upcoming
}

/**
 * Automatically pick the most relevant course for the current time.
 * Priority: currently in-session (including autoOpenBeforeMin buffer) > soonest upcoming today > null.
 */
export function autoSelectCourse(
  courses: Course[],
  globalSettings: RollcallSettings,
  nowMs: number,
  preWindowMin = 15
): CourseMatch | null {
  const { dayOfWeek, minutesOfDay } = getTaipeiClock(nowMs);
  let bestUpcoming: CourseMatch | null = null;

  for (const course of courses) {
    if (course.archived) continue;
    const effective = resolveCourseSettings(globalSettings, course.localOverrides);
    const buffer = Math.max(preWindowMin, effective.autoOpenBeforeMin);

    for (const sched of course.schedules) {
      if (sched.dayOfWeek !== dayOfWeek) continue;
      const start = parseHHMM(sched.startTime);
      const end = parseHHMM(sched.endTime);
      if (start < 0 || end < 0) continue;

      if (minutesOfDay >= start - buffer && minutesOfDay <= end) {
        return { course, reason: 'in_class', minutesDelta: 0 };
      }

      if (minutesOfDay < start) {
        const delta = start - minutesOfDay;
        if (!bestUpcoming || delta < bestUpcoming.minutesDelta) {
          bestUpcoming = { course, reason: 'upcoming', minutesDelta: delta };
        }
      }
    }
  }
  return bestUpcoming;
}

/** Determine whether an auto-open course should currently have an open session. */
export function shouldAutoOpenCourse(
  course: Course,
  globalSettings: RollcallSettings,
  nowMs: number
): boolean {
  if (course.archived) return false;
  const effective = resolveCourseSettings(globalSettings, course.localOverrides);
  if (effective.openMode !== 'auto') return false;

  const { dayOfWeek, minutesOfDay } = getTaipeiClock(nowMs);
  return course.schedules.some((sched) => {
    if (sched.dayOfWeek !== dayOfWeek) return false;
    const start = parseHHMM(sched.startTime);
    const end = parseHHMM(sched.endTime);
    if (start < 0 || end < 0) return false;
    return minutesOfDay >= start - effective.autoOpenBeforeMin && minutesOfDay <= end;
  });
}
