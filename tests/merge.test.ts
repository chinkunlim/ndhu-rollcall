import { describe, expect, it } from 'vitest';
import { mergeAttendanceEvents } from '../src/lib/merge';
import type { CheckInEvent } from '../src/types';

function ev(partial: Partial<CheckInEvent>): CheckInEvent {
  return {
    eventId: partial.eventId ?? 'ev-1',
    sessionId: 'sess-1',
    courseId: 'c1',
    sid: '411221001',
    email: '411221001@gms.ndhu.edu.tw',
    actor: 'student',
    action: 'present',
    source: 'qr',
    deviceId: 'dev-1',
    gpsDistanceM: 10,
    clientTs: 1000,
    ...partial,
  };
}

describe('conflict-free attendance event merge', () => {
  it('ensures teacher manual decision overrides student check-in regardless of arrival order', () => {
    // Student checked in via 4G at t=1000, teacher offline marked excused at t=900, synced later
    const afterStudent = mergeAttendanceEvents(undefined, [
      ev({ eventId: 'e1', actor: 'student', action: 'present', clientTs: 1000 }),
    ]);
    const afterTeacherSync = mergeAttendanceEvents(afterStudent, [
      ev({ eventId: 'e2', actor: 'teacher', action: 'excused', source: 'offline_sync', clientTs: 900 }),
    ]);
    expect(afterTeacherSync?.status).toBe('excused');
    expect(afterTeacherSync?.markedBy).toBe('teacher');

    // Subsequent student retry at t=1200 cannot override teacher's excused status
    const afterRetry = mergeAttendanceEvents(afterTeacherSync, [
      ev({ eventId: 'e3', actor: 'student', action: 'present', clientTs: 1200 }),
    ]);
    expect(afterRetry?.status).toBe('excused');
  });

  it('upgrades student late to present idempotently without duplicating', () => {
    const late = mergeAttendanceEvents(undefined, [
      ev({ eventId: 'e1', actor: 'student', action: 'late', clientTs: 2000 }),
    ]);
    const upgraded = mergeAttendanceEvents(late, [
      ev({ eventId: 'e2', actor: 'student', action: 'present', clientTs: 1000 }),
    ]);
    expect(upgraded?.status).toBe('present');
    expect(upgraded?.firstSeenAt).toBe(1000);
  });
});
