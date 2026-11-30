import { localDb } from '../lib/db';
import type { AttendanceRecord, Course, RollcallSession } from '../types';
import { getVerifiedNdhuUser, isSupabaseConfigured, supabase } from './supabase';

function mapRowToSession(row: Record<string, unknown>): RollcallSession {
  return {
    id: String(row.id),
    courseId: String(row.course_id),
    courseName: String(row.course_name ?? '課堂點名'),
    sessionDate: String(row.session_date),
    phase: (row.phase as RollcallSession['phase']) ?? 'checkin',
    status: (row.status as RollcallSession['status']) ?? 'open',
    openedAtMs: Date.parse(String(row.opened_at)),
    closesAtMs: Date.parse(String(row.closes_at)),
    secret: String(row.secret),
    rotateSec: Number(row.rotate_sec ?? 20),
    lateAfterMin: Number(row.late_after_min ?? 10),
    gpsRequired: Boolean(row.gps_required),
    gpsLat: row.gps_lat != null ? Number(row.gps_lat) : null,
    gpsLng: row.gps_lng != null ? Number(row.gps_lng) : null,
    gpsRadiusM: Number(row.gps_radius_m ?? 100),
    deviceLockEnabled: Boolean(row.device_lock_enabled ?? true),
    allowUnlisted: Boolean(row.allow_unlisted ?? false),
  };
}

/** Push course & session to Supabase so students on phones can discover and verify the session. */
export async function pushCourseAndSessionToCloud(
  course: Course,
  session: RollcallSession
): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase || !navigator.onLine) return null;
  const user = await getVerifiedNdhuUser();
  if (!user) return '請先於右上角登入東華 Google 帳號，才能將點名場次同步至雲端供學生手機掃碼。';

  const { error: courseErr } = await supabase.from('courses').upsert({
    id: course.id,
    teacher_id: user.id,
    code: course.code,
    name: course.name,
    room_name: course.roomName,
    gps_lat: course.gpsLat,
    gps_lng: course.gpsLng,
    local_overrides: course.localOverrides,
    archived: Boolean(course.archived),
  });
  if (courseErr) return courseErr.message;

  const { error: sessErr } = await supabase.from('rollcall_sessions').upsert({
    id: session.id,
    course_id: session.courseId,
    teacher_id: user.id,
    session_date: session.sessionDate,
    phase: session.phase,
    status: session.status,
    opened_at: new Date(session.openedAtMs).toISOString(),
    closes_at: new Date(session.closesAtMs).toISOString(),
    secret: session.secret,
    rotate_sec: session.rotateSec,
    late_after_min: session.lateAfterMin,
    gps_required: session.gpsRequired,
    gps_lat: session.gpsLat,
    gps_lng: session.gpsLng,
    gps_radius_m: session.gpsRadiusM,
    device_lock_enabled: session.deviceLockEnabled,
  });
  if (sessErr) return sessErr.message;
  return null;
}

export async function closeSessionInCloud(sessionId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !navigator.onLine) return;
  const user = await getVerifiedNdhuUser();
  if (!user) return;
  await supabase
    .from('rollcall_sessions')
    .update({ status: 'closed', closes_at: new Date().toISOString() })
    .eq('id', sessionId);
}

/** Fetch open sessions from Supabase for student phones (falls back to empty if offline). */
export async function fetchOpenSessionsFromCloud(sessionIdHint?: string): Promise<RollcallSession[]> {
  if (!isSupabaseConfigured || !supabase || !navigator.onLine) return [];

  let query = supabase
    .from('rollcall_sessions')
    .select('*, courses(name)')
    .eq('status', 'open');

  if (sessionIdHint) {
    query = query.eq('id', sessionIdHint);
  }

  const { data, error } = await query;
  if (error || !data) return [];

  return data.map((row: Record<string, unknown>) => {
    const courseObj = row.courses as { name?: string } | null;
    return mapRowToSession({
      ...row,
      course_name: courseObj?.name ?? '課堂點名',
    });
  });
}

/** Pull latest attendance_records from Supabase into local IndexedDB for TeacherDashboard. */
export async function pullAttendanceFromCloud(sessionId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !navigator.onLine) return;
  const user = await getVerifiedNdhuUser();
  if (!user) return;

  const { data, error } = await supabase
    .from('attendance_records')
    .select('*')
    .eq('session_id', sessionId);

  if (error || !data) return;

  for (const row of data) {
    const cloudRec: AttendanceRecord = {
      sessionId: row.session_id,
      sid: row.sid,
      status: row.status,
      markedBy: row.marked_by,
      firstSeenAt: Date.parse(row.first_seen_at),
      updatedAt: Date.parse(row.updated_at),
      lastEventId: row.last_event_id,
    };
    const localRec = await localDb.attendance.get([sessionId, row.sid]);
    if (!localRec || cloudRec.updatedAt > localRec.updatedAt) {
      await localDb.attendance.put(cloudRec);
    }
  }
}
