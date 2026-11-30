import Dexie, { type Table } from 'dexie';
import type {
  AttendanceRecord,
  BlockedAttempt,
  CheckInEvent,
  Course,
  DevicePermission,
  RollcallSession,
  RollcallSettings,
} from '../types';

export interface GlobalSettingsRow {
  id: 'global';
  settings: RollcallSettings;
  updatedAt: number;
}

export interface DeviceLockRow {
  key: string; // `${sessionId}:${deviceId}`
  sessionId: string;
  deviceId: string;
  sid: string;
  createdAt: number;
}

export class RollcallLocalDB extends Dexie {
  globalSettings!: Table<GlobalSettingsRow, string>;
  courses!: Table<Course, string>;
  sessions!: Table<RollcallSession, string>;
  events!: Table<CheckInEvent, string>;
  attendance!: Table<AttendanceRecord, [string, string]>;
  deviceLocks!: Table<DeviceLockRow, string>;
  permissions!: Table<DevicePermission, string>;
  blockedAttempts!: Table<BlockedAttempt, string>;

  constructor() {
    super('ndhu_rollcall_local_v1');
    this.version(1).stores({
      globalSettings: 'id',
      courses: 'id, code, archived',
      sessions: 'id, courseId, sessionDate, phase, status',
      events: 'eventId, sessionId, sid, synced, clientTs',
      attendance: '[sessionId+sid], sessionId, sid',
      deviceLocks: 'key, sessionId, deviceId',
      permissions: 'id, sessionId, code',
      blockedAttempts: 'id, sessionId, createdAtMs',
    });
  }
}

export const localDb = new RollcallLocalDB();
