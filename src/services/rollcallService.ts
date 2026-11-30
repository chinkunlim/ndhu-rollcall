import {
  arrivalStatus,
  closesAtFor,
  isAllowedNdhuEmail,
  normSid,
  sidFromEmail,
  taipeiDate,
  verifyRotatingCode,
} from '../lib/crypto';
import { localDb } from '../lib/db';
import { generatePermissionCode } from '../lib/device';
import { verifyGeofence, type GeoPoint } from '../lib/geo';
import { mergeAttendanceEvents } from '../lib/merge';
import { DEFAULT_GLOBAL_SETTINGS, resolveCourseSettings, setCourseOverride } from '../lib/settings';
import type {
  AttendanceAction,
  AttendanceRecord,
  CheckInEvent,
  CheckInSource,
  Course,
  DevicePermission,
  RollcallSession,
  RollcallSettings,
  SessionPhase,
} from '../types';
import { syncPendingEvents } from './sync';
import { closeSessionInCloud, pushCourseAndSessionToCloud } from './cloudSync';

function newUuid(): string {
  return crypto.randomUUID();
}

/** Seed initial demo courses if local IndexedDB is empty so teacher can test immediately. */
export async function ensureSeededLocalData(): Promise<void> {
  const existingGlobal = await localDb.globalSettings.get('global');
  if (!existingGlobal) {
    await localDb.globalSettings.put({
      id: 'global',
      settings: DEFAULT_GLOBAL_SETTINGS,
      updatedAt: Date.now(),
    });
  }

  const count = await localDb.courses.count();
  if (count > 0) return;

  const now = new Date();
  const day = now.getDay();
  const pad = (n: number) => String(n).padStart(2, '0');
  const startH = pad(now.getHours());
  const endH = pad((now.getHours() + 2) % 24);

  const demoCourses: Course[] = [
    {
      id: '11111111-1111-4111-8111-111111111101',
      code: 'CS101',
      name: '和 AI 一起寫程式',
      roomName: '理工二館 A301',
      gpsLat: 23.8943,
      gpsLng: 121.5431,
      schedules: [{ id: 'sch-1', dayOfWeek: day, startTime: `${startH}:00`, endTime: `${endH}:50` }],
      roster: [
        { sid: '411221001', name: '陳小明', email: '411221001@gms.ndhu.edu.tw' },
        { sid: '411221002', name: '林美玲', email: '411221002@gms.ndhu.edu.tw' },
        { sid: '411221003', name: '王大華', email: '411221003@gms.ndhu.edu.tw' },
        { sid: '411221004', name: '張雅婷', email: '411221004@gms.ndhu.edu.tw' },
        { sid: '411221005', name: '李志豪', email: '411221005@gms.ndhu.edu.tw' },
        { sid: '411221006', name: '黃冠宇', email: '411221006@gms.ndhu.edu.tw' },
      ],
      localOverrides: { attendanceMode: 'both' },
    },
    {
      id: '11111111-1111-4111-8111-111111111102',
      code: 'CS205',
      name: '資料結構與演算法',
      roomName: '工學院 B102',
      gpsLat: 23.8951,
      gpsLng: 121.5442,
      schedules: [{ id: 'sch-2', dayOfWeek: (day + 1) % 7, startTime: '13:10', endTime: '16:00' }],
      roster: [
        { sid: '411221001', name: '陳小明', email: '411221001@gms.ndhu.edu.tw' },
        { sid: '411221007', name: '吳宗憲', email: '411221007@gms.ndhu.edu.tw' },
        { sid: '411221008', name: '周子瑜', email: '411221008@gms.ndhu.edu.tw' },
      ],
      localOverrides: { openMode: 'auto', gpsRequired: false },
    },
  ];

  await localDb.courses.bulkPut(demoCourses);
}

export async function getGlobalSettings(): Promise<RollcallSettings> {
  const row = await localDb.globalSettings.get('global');
  return row?.settings ?? DEFAULT_GLOBAL_SETTINGS;
}

export async function saveGlobalSettings(settings: RollcallSettings): Promise<void> {
  await localDb.globalSettings.put({ id: 'global', settings, updatedAt: Date.now() });
}

export async function applyGlobalToAllCourses(clearOverrides: boolean): Promise<void> {
  if (!clearOverrides) return;
  const courses = await localDb.courses.toArray();
  await localDb.courses.bulkPut(courses.map((c) => ({ ...c, localOverrides: {} })));
}

export async function openOrResumeSession(
  course: Course,
  phase: SessionPhase,
  globalSettings: RollcallSettings,
  nowMs = Date.now()
): Promise<RollcallSession> {
  const dateStr = taipeiDate(nowMs);
  const existing = await localDb.sessions
    .where('courseId')
    .equals(course.id)
    .filter((s) => s.sessionDate === dateStr && s.phase === phase)
    .first();

  const effective = resolveCourseSettings(globalSettings, course.localOverrides);

  if (existing) {
    if (existing.status === 'open') {
      void pushCourseAndSessionToCloud(course, existing);
      return existing;
    }
    const reopened: RollcallSession = {
      ...existing,
      status: 'open',
      closesAtMs: closesAtFor(nowMs, effective.durationMin),
    };
    await localDb.sessions.put(reopened);
    void pushCourseAndSessionToCloud(course, reopened);
    return reopened;
  }

  const session: RollcallSession = {
    id: newUuid(),
    courseId: course.id,
    courseName: course.name,
    sessionDate: dateStr,
    phase,
    status: 'open',
    openedAtMs: nowMs,
    closesAtMs: closesAtFor(nowMs, effective.durationMin),
    secret: newUuid() + newUuid(),
    rotateSec: effective.rotateSec,
    lateAfterMin: effective.lateAfterMin,
    gpsRequired: effective.gpsRequired,
    gpsLat: course.gpsLat,
    gpsLng: course.gpsLng,
    gpsRadiusM: effective.gpsRadiusM,
    deviceLockEnabled: effective.deviceLockEnabled,
    allowUnlisted: effective.allowUnlisted,
  };

  await localDb.sessions.put(session);
  void pushCourseAndSessionToCloud(course, session);
  return session;
}

export async function closeSession(sessionId: string): Promise<void> {
  const s = await localDb.sessions.get(sessionId);
  if (!s) return;
  await localDb.sessions.put({ ...s, status: 'closed', closesAtMs: Date.now() });
  void closeSessionInCloud(sessionId);
}

export async function toggleCourseSessionFlag(
  course: Course,
  session: RollcallSession | null,
  globalSettings: RollcallSettings,
  field: 'gpsRequired' | 'allowUnlisted',
  value: boolean
): Promise<RollcallSession | null> {
  const nextOverrides = setCourseOverride(globalSettings, course.localOverrides, field, value);
  await localDb.courses.put({ ...course, localOverrides: nextOverrides });
  if (session) {
    const updated: RollcallSession = { ...session, [field]: value };
    await localDb.sessions.put(updated);
    void pushCourseAndSessionToCloud(course, updated);
    return updated;
  }
  return null;
}

export async function updateCourseLocation(
  course: Course,
  session: RollcallSession | null,
  lat: number,
  lng: number
): Promise<RollcallSession | null> {
  const cleanLat = Number(lat.toFixed(6));
  const cleanLng = Number(lng.toFixed(6));
  await localDb.courses.put({ ...course, gpsLat: cleanLat, gpsLng: cleanLng });
  if (session) {
    const updated: RollcallSession = { ...session, gpsLat: cleanLat, gpsLng: cleanLng };
    await localDb.sessions.put(updated);
    void pushCourseAndSessionToCloud(course, updated);
    return updated;
  }
  return null;
}

export async function toggleStudentDropped(course: Course, sid: string, dropped: boolean): Promise<Course> {
  const nextRoster = course.roster.map((st) => (st.sid === sid ? { ...st, dropped } : st));
  const updated = { ...course, roster: nextRoster };
  await localDb.courses.put(updated);
  return updated;
}

export async function addUnlistedStudentToRoster(course: Course, sid: string, name = ''): Promise<Course> {
  const cleanSid = normSid(sid);
  if (course.roster.some((st) => st.sid === cleanSid)) return course;
  const nextRoster = [
    ...course.roster,
    { sid: cleanSid, name: name || cleanSid, email: `${cleanSid.toLowerCase()}@gms.ndhu.edu.tw` },
  ];
  const updated = { ...course, roster: nextRoster };
  await localDb.courses.put(updated);
  return updated;
}

export async function recordTeacherAction(
  session: RollcallSession,
  sid: string,
  action: AttendanceAction
): Promise<AttendanceRecord | undefined> {
  const cleanSid = normSid(sid);
  const event: CheckInEvent = {
    eventId: newUuid(),
    sessionId: session.id,
    courseId: session.courseId,
    sid: cleanSid,
    email: `${cleanSid.toLowerCase()}@gms.ndhu.edu.tw`,
    actor: 'teacher',
    action,
    source: navigator.onLine ? 'roster' : 'offline_sync',
    deviceId: 'teacher-console',
    gpsDistanceM: null,
    clientTs: Date.now(),
    synced: false,
  };
  await localDb.events.put(event);
  const existing = await localDb.attendance.get([session.id, cleanSid]);
  const next = mergeAttendanceEvents(existing, [event]);
  if (next) await localDb.attendance.put(next);
  void syncPendingEvents();
  return next;
}

export async function issueDevicePermission(sessionId: string): Promise<DevicePermission> {
  const perm: DevicePermission = {
    id: newUuid(),
    sessionId,
    code: generatePermissionCode(),
    usedBySid: null,
    expiresAtMs: Date.now() + 10 * 60_000, // 10 minutes
  };
  await localDb.permissions.put(perm);
  return perm;
}

export interface StudentCheckInInput {
  session: RollcallSession;
  email: string;
  code: string;
  source: CheckInSource;
  deviceId: string;
  studentGeo: GeoPoint | null;
  permissionCode?: string;
}

export interface StudentCheckInResult {
  ok: boolean;
  status?: 'present' | 'late';
  reason?:
    | 'unauthorized_domain'
    | 'session_closed'
    | 'invalid_code'
    | 'dropped'
    | 'not_in_roster'
    | 'gps_required'
    | 'gps_out_of_range'
    | 'device_locked';
  distanceM?: number | null;
  message: string;
}

export async function submitStudentCheckIn(
  input: StudentCheckInInput,
  nowMs = Date.now()
): Promise<StudentCheckInResult> {
  const { session, email, code, source, deviceId, studentGeo, permissionCode } = input;

  if (!isAllowedNdhuEmail(email)) {
    return {
      ok: false,
      reason: 'unauthorized_domain',
      message: '僅限使用東華大學 @gms.ndhu.edu.tw 帳號點名。',
    };
  }
  const sid = sidFromEmail(email);

  if (session.status !== 'open' || nowMs >= session.closesAtMs) {
    return { ok: false, reason: 'session_closed', message: '本場次點名已結束或尚未開放。' };
  }

  // Add/Drop enrollment check against course roster
  const course = await localDb.courses.get(session.courseId);
  if (course) {
    const rosterEntry = course.roster.find((st) => normSid(st.sid) === sid);
    if (rosterEntry?.dropped) {
      return { ok: false, reason: 'dropped', message: '您在此課程已被標記為「退選」，無法進行點名。' };
    }
    if (!rosterEntry && !session.allowUnlisted) {
      return {
        ok: false,
        reason: 'not_in_roster',
        message: '您不在此課程名冊中；若為加選學生，請通知老師於點名台開啟「允許非名冊點名」。',
      };
    }
  }

  const codeCheck = await verifyRotatingCode(code, session, nowMs);
  if (!codeCheck.ok) {
    return { ok: false, reason: 'invalid_code', message: '驗證碼錯誤或已過期，請重新掃描或輸入最新 6 碼。' };
  }

  let gpsDistanceM: number | null = null;
  if (session.gpsRequired && session.gpsLat != null && session.gpsLng != null) {
    const geo = verifyGeofence(
      { lat: session.gpsLat, lng: session.gpsLng },
      studentGeo,
      session.gpsRadiusM
    );
    gpsDistanceM = geo.distanceM;
    if (!geo.ok) {
      await localDb.blockedAttempts.put({
        id: newUuid(),
        sessionId: session.id,
        sid,
        reason: geo.reason ?? 'out_of_range',
        gpsDistanceM,
        deviceId,
        createdAtMs: nowMs,
      });
      return {
        ok: false,
        reason: geo.reason === 'missing_student_gps' ? 'gps_required' : 'gps_out_of_range',
        distanceM: gpsDistanceM,
        message:
          geo.reason === 'missing_student_gps'
            ? '本課程需要開啟 GPS 定位才能點名，請允許瀏覽器存取位置。'
            : `距離教室約 ${gpsDistanceM} 公尺，超出允許範圍（${session.gpsRadiusM} 公尺）。`,
      };
    }
  }

  // 1-device-1-checkin check (with optional teacher-issued one-time permission code)
  if (session.deviceLockEnabled) {
    const lockKey = `${session.id}:${deviceId}`;
    const existingLock = await localDb.deviceLocks.get(lockKey);
    if (existingLock && existingLock.sid !== sid) {
      const cleanPerm = (permissionCode ?? '').trim().toUpperCase();
      if (!cleanPerm) {
        await localDb.blockedAttempts.put({
          id: newUuid(),
          sessionId: session.id,
          sid,
          reason: 'device_locked',
          gpsDistanceM,
          deviceId,
          createdAtMs: nowMs,
        });
        return {
          ok: false,
          reason: 'device_locked',
          message: '此裝置已為其他同學點過名。若需借用裝置，請向老師索取「裝置例外授權碼」。',
        };
      }

      const perm = await localDb.permissions
        .where('sessionId')
        .equals(session.id)
        .filter((p) => p.code === cleanPerm && !p.usedBySid && p.expiresAtMs >= nowMs)
        .first();
      if (!perm) {
        return {
          ok: false,
          reason: 'device_locked',
          message: '裝置例外授權碼無效或已過期，請向老師重新申請。',
        };
      }
      await localDb.permissions.put({ ...perm, usedBySid: sid });
    } else if (!existingLock) {
      await localDb.deviceLocks.put({
        key: lockKey,
        sessionId: session.id,
        deviceId,
        sid,
        createdAt: nowMs,
      });
    }
  }

  const status = arrivalStatus(session.openedAtMs, session.lateAfterMin, nowMs);
  const ev: CheckInEvent = {
    eventId: newUuid(),
    sessionId: session.id,
    courseId: session.courseId,
    sid,
    email,
    actor: 'student',
    action: status,
    source,
    deviceId,
    gpsDistanceM,
    clientTs: nowMs,
    synced: false,
  };
  await localDb.events.put(ev);
  const existingRec = await localDb.attendance.get([session.id, sid]);
  const nextRec = mergeAttendanceEvents(existingRec, [ev]);
  if (nextRec) await localDb.attendance.put(nextRec);
  await syncPendingEvents();

  return {
    ok: true,
    status,
    distanceM: gpsDistanceM,
    message: status === 'late' ? '點名成功（遲到）' : '點名成功（準時）',
  };
}
