import { localDb } from '../lib/db';
import { isSupabaseConfigured, supabase } from './supabase';

export interface SyncStatus {
  online: boolean;
  pendingCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
}

/**
 * Push all unsynced local events to Supabase via conflict-free `merge_rollcall_events` RPC.
 * Safe to call repeatedly; `event_id` deduplication guarantees idempotency.
 */
export async function syncPendingEvents(): Promise<{ synced: number; error: string | null }> {
  const pending = await localDb.events.filter((e) => !e.synced).toArray();
  if (pending.length === 0) return { synced: 0, error: null };

  if (!navigator.onLine) {
    return { synced: 0, error: '目前處於離線狀態，已保留於本機佇列' };
  }

  if (!isSupabaseConfigured || !supabase) {
    // Local-only mode: mark as locally committed so UI shows clean state
    await localDb.events.bulkPut(pending.map((e) => ({ ...e, synced: true })));
    return { synced: pending.length, error: null };
  }

  const payload = pending.map((ev) => ({
    event_id: ev.eventId,
    session_id: ev.sessionId,
    course_id: ev.courseId,
    sid: ev.sid,
    email: ev.email,
    actor: ev.actor,
    action: ev.action,
    source: ev.source,
    device_id: ev.deviceId,
    gps_distance_m: ev.gpsDistanceM,
    client_ts: new Date(ev.clientTs).toISOString(),
  }));

  const { error } = await supabase.rpc('merge_rollcall_events', { events: payload });
  if (error) {
    return { synced: 0, error: error.message };
  }

  await localDb.events.bulkPut(pending.map((e) => ({ ...e, synced: true })));
  return { synced: pending.length, error: null };
}
