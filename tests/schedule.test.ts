import { describe, expect, it } from 'vitest';
import { autoSelectCourse, shouldAutoOpenCourse } from '../src/lib/schedule';
import { DEFAULT_GLOBAL_SETTINGS } from '../src/lib/settings';
import type { Course } from '../src/types';

const courses: Course[] = [
  {
    id: 'c1',
    code: 'CS101',
    name: 'AI 與程式設計',
    roomName: '工學院 A201',
    gpsLat: 23.8943,
    gpsLng: 121.5431,
    schedules: [{ id: 's1', dayOfWeek: 1, startTime: '09:10', endTime: '12:00' }], // Monday
    roster: [],
    localOverrides: { openMode: 'auto', autoOpenBeforeMin: 10 },
  },
  {
    id: 'c2',
    code: 'CS202',
    name: '資料庫系統',
    roomName: '理工一館 B101',
    gpsLat: 23.895,
    gpsLng: 121.544,
    schedules: [{ id: 's2', dayOfWeek: 1, startTime: '14:10', endTime: '17:00' }], // Monday afternoon
    roster: [],
    localOverrides: {},
  },
];

describe('schedule auto-select & auto-open', () => {
  it('selects in-class course during class hours', () => {
    // 2026-11-30 is a Monday
    const now = Date.parse('2026-11-30T10:00:00+08:00');
    const match = autoSelectCourse(courses, DEFAULT_GLOBAL_SETTINGS, now);
    expect(match?.course.id).toBe('c1');
    expect(match?.reason).toBe('in_class');
    expect(shouldAutoOpenCourse(courses[0], DEFAULT_GLOBAL_SETTINGS, now)).toBe(true);
    expect(shouldAutoOpenCourse(courses[1], DEFAULT_GLOBAL_SETTINGS, now)).toBe(false);
  });

  it('triggers auto-open within autoOpenBeforeMin window', () => {
    const nineOhTwo = Date.parse('2026-11-30T09:02:00+08:00'); // 8 mins before 09:10
    expect(shouldAutoOpenCourse(courses[0], DEFAULT_GLOBAL_SETTINGS, nineOhTwo)).toBe(true);
  });

  it('selects soonest upcoming course when not currently in class', () => {
    const noonThirty = Date.parse('2026-11-30T12:30:00+08:00');
    const match = autoSelectCourse(courses, DEFAULT_GLOBAL_SETTINGS, noonThirty);
    expect(match?.course.id).toBe('c2');
    expect(match?.reason).toBe('upcoming');
    expect(match?.minutesDelta).toBe(100);
  });
});
