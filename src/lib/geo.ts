export interface GeoPoint {
  lat: number;
  lng: number;
  accuracyM?: number;
}

const EARTH_RADIUS_M = 6_371_000;

/** Haversine great-circle distance in meters between two WGS84 coordinates. */
export function haversineDistanceM(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface GpsCheckResult {
  ok: boolean;
  distanceM: number | null;
  reason?: 'missing_classroom_gps' | 'missing_student_gps' | 'out_of_range';
}

/**
 * Verify student GPS against classroom coordinates.
 * Allows a capped accuracy buffer (up to 35m) to reduce indoor GPS drift false-rejects.
 */
export function verifyGeofence(
  classroom: GeoPoint | null,
  student: GeoPoint | null,
  radiusM: number
): GpsCheckResult {
  if (!classroom || !Number.isFinite(classroom.lat) || !Number.isFinite(classroom.lng)) {
    return { ok: true, distanceM: null, reason: 'missing_classroom_gps' };
  }
  if (!student || !Number.isFinite(student.lat) || !Number.isFinite(student.lng)) {
    return { ok: false, distanceM: null, reason: 'missing_student_gps' };
  }
  const dist = Math.round(haversineDistanceM(classroom, student));
  const accuracyBuffer = Math.min(35, Math.max(0, (student.accuracyM ?? 0) * 0.25));
  if (dist <= radiusM + accuracyBuffer) {
    return { ok: true, distanceM: dist };
  }
  return { ok: false, distanceM: dist, reason: 'out_of_range' };
}
