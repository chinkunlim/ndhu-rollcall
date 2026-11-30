export type AttendanceMode = 'checkin_only' | 'checkout_only' | 'both';
export type OpenMode = 'auto' | 'manual';
export type SessionPhase = 'checkin' | 'checkout';
export type SessionStatus = 'open' | 'closed';
export type ActorType = 'student' | 'teacher';
export type AttendanceAction = 'present' | 'late' | 'absent' | 'excused' | 'cancel';
export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused' | 'cancelled';
export type CheckInSource = 'qr' | 'code' | 'roster' | 'offline_sync';

export interface RollcallSettings {
  durationMin: number; // 0 = until midnight, 1..180 = minutes
  rotateSec: number;
  lateAfterMin: number;
  attendanceMode: AttendanceMode;
  openMode: OpenMode;
  autoOpenBeforeMin: number;
  gpsRequired: boolean;
  gpsRadiusM: number;
  deviceLockEnabled: boolean;
  allowUnlisted: boolean;
}

export type CourseOverrides = Partial<RollcallSettings>;

export interface CourseSchedule {
  id: string;
  dayOfWeek: number; // 0 (Sun) .. 6 (Sat)
  startTime: string; // 'HH:MM'
  endTime: string;   // 'HH:MM'
}

export interface RosterStudent {
  sid: string;
  name: string;
  email: string;
  dropped?: boolean;
}

export interface Course {
  id: string;
  code: string;
  name: string;
  roomName: string;
  gpsLat: number | null;
  gpsLng: number | null;
  schedules: CourseSchedule[];
  roster: RosterStudent[];
  localOverrides: CourseOverrides;
  archived?: boolean;
}

export interface RollcallSession {
  id: string;
  courseId: string;
  courseName: string;
  sessionDate: string; // YYYY-MM-DD (Asia/Taipei)
  phase: SessionPhase;
  status: SessionStatus;
  openedAtMs: number;
  closesAtMs: number;
  secret: string;
  rotateSec: number;
  lateAfterMin: number;
  gpsRequired: boolean;
  gpsLat: number | null;
  gpsLng: number | null;
  gpsRadiusM: number;
  deviceLockEnabled: boolean;
  allowUnlisted: boolean;
}

export interface CheckInEvent {
  eventId: string;
  sessionId: string;
  courseId: string;
  sid: string;
  email: string;
  actor: ActorType;
  action: AttendanceAction;
  source: CheckInSource;
  deviceId: string;
  gpsDistanceM: number | null;
  clientTs: number;
  synced?: boolean;
}

export interface AttendanceRecord {
  sessionId: string;
  sid: string;
  status: AttendanceStatus;
  markedBy: ActorType;
  firstSeenAt: number;
  updatedAt: number;
  lastEventId: string;
}

export interface DevicePermission {
  id: string;
  sessionId: string;
  code: string;
  usedBySid: string | null;
  expiresAtMs: number;
}

export interface BlockedAttempt {
  id: string;
  sessionId: string;
  sid: string;
  reason: string;
  gpsDistanceM: number | null;
  deviceId: string;
  createdAtMs: number;
}
