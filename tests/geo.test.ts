import { describe, expect, it } from 'vitest';
import { haversineDistanceM, verifyGeofence } from '../src/lib/geo';

describe('geo geofencing', () => {
  const classroom = { lat: 23.8943, lng: 121.5431 };

  it('accepts student within radius and rejects far-away student', () => {
    const inside = { lat: 23.8945, lng: 121.5433, accuracyM: 12 };
    const far = { lat: 23.9043, lng: 121.5531, accuracyM: 15 };

    expect(haversineDistanceM(classroom, inside)).toBeLessThan(50);
    expect(verifyGeofence(classroom, inside, 100).ok).toBe(true);
    const resFar = verifyGeofence(classroom, far, 100);
    expect(resFar.ok).toBe(false);
    expect(resFar.reason).toBe('out_of_range');
  });

  it('rejects missing student GPS when classroom GPS is configured', () => {
    const res = verifyGeofence(classroom, null, 100);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('missing_student_gps');
  });
});
