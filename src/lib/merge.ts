import type { AttendanceRecord, AttendanceStatus, CheckInEvent } from '../types';

function actionToStatus(action: CheckInEvent['action']): AttendanceStatus {
  return action === 'cancel' ? 'cancelled' : action;
}

/**
 * Deterministic, conflict-free reducer for rollcall events.
 * Mirrors the exact PostgreSQL `merge_rollcall_events` RPC rules so local IndexedDB
 * and cloud Postgres always converge to the identical state:
 * 1. Teacher manual actions always override student actions.
 * 2. Newer teacher actions override older teacher actions.
 * 3. Student actions never override a teacher decision.
 * 4. Among student actions, 'present' upgrades 'late' (idempotent).
 */
export function mergeAttendanceEvents(
  existing: AttendanceRecord | undefined,
  events: CheckInEvent[]
): AttendanceRecord | undefined {
  let current = existing ? { ...existing } : undefined;
  const sorted = [...events].sort((a, b) => a.clientTs - b.clientTs);

  for (const ev of sorted) {
    const nextStatus = actionToStatus(ev.action);
    if (!current) {
      current = {
        sessionId: ev.sessionId,
        sid: ev.sid,
        status: nextStatus,
        markedBy: ev.actor,
        firstSeenAt: ev.clientTs,
        updatedAt: ev.clientTs,
        lastEventId: ev.eventId,
      };
      continue;
    }

    if (ev.actor === 'teacher') {
      if (current.markedBy === 'student' || ev.clientTs >= current.updatedAt) {
        current = {
          ...current,
          status: nextStatus,
          markedBy: 'teacher',
          updatedAt: ev.clientTs,
          lastEventId: ev.eventId,
        };
      }
    } else if (current.markedBy === 'student') {
      if (current.status === 'late' && nextStatus === 'present') {
        current = {
          ...current,
          status: 'present',
          firstSeenAt: Math.min(current.firstSeenAt, ev.clientTs),
          updatedAt: Math.max(current.updatedAt, ev.clientTs),
          lastEventId: ev.eventId,
        };
      }
    }
  }

  return current;
}
