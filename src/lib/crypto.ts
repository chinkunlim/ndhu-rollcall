import type { SessionPhase } from '../types';

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 6;
export const GRACE_WINDOWS = 2;
export const ALLOWED_DOMAIN = '@gms.ndhu.edu.tw';
export const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Normalize a student ID (matches reference-class-rollcall behavior). */
export function normSid(raw: unknown): string {
  return raw == null ? '' : String(raw).replace(/\s/g, '').replace(/^ndhu_/i, '').toUpperCase();
}

/** Extract student ID from an @gms.ndhu.edu.tw email, or '' if unauthorized domain. */
export function sidFromEmail(email: string | null | undefined): string {
  const addr = String(email ?? '').replace(/\s/g, '').toLowerCase();
  return addr.endsWith(ALLOWED_DOMAIN) ? normSid(addr.slice(0, -ALLOWED_DOMAIN.length)) : '';
}

export function isAllowedNdhuEmail(email: string | null | undefined): boolean {
  return sidFromEmail(email).length > 0;
}

export function taipeiDate(ms: number): string {
  return new Date(ms + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

export function taipeiDayEndMs(nowMs: number): number {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const local = nowMs + TAIPEI_OFFSET_MS;
  return local - (((local % DAY_MS) + DAY_MS) % DAY_MS) + DAY_MS - TAIPEI_OFFSET_MS;
}

export function closesAtFor(nowMs: number, durationMin: number): number {
  const dayEnd = taipeiDayEndMs(nowMs);
  return durationMin > 0 ? Math.min(nowMs + durationMin * 60_000, dayEnd) : dayEnd;
}

export function windowIndex(nowMs: number, openedAtMs: number, rotateSec: number): number {
  return rotateSec <= 0 ? 0 : Math.max(0, Math.floor((nowMs - openedAtMs) / (rotateSec * 1000)));
}

/** Compute HMAC-SHA256 bytes using Web Crypto API (works in browser & Node 22+). */
export async function hmacSha256(message: string, secret: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return new Uint8Array(sig);
}

export function codeFromBytes(bytes: Uint8Array): string {
  let code = '';
  for (let i = 0; i < CODE_LEN; i++) {
    code += CODE_ALPHABET[(bytes[i] & 0xff) % CODE_ALPHABET.length];
  }
  return code;
}

export async function generateRotatingCode(
  sessionId: string,
  phase: SessionPhase,
  secret: string,
  windowIdx: number
): Promise<string> {
  const bytes = await hmacSha256(`${sessionId}:${phase}:${windowIdx}`, secret);
  return codeFromBytes(bytes);
}

export async function verifyRotatingCode(
  input: string,
  session: { id: string; phase: SessionPhase; secret: string; openedAtMs: number; rotateSec: number },
  nowMs: number
): Promise<{ ok: boolean; reason: '' | 'format' | 'wrong' }> {
  const code = String(input ?? '').replace(/\s/g, '').toUpperCase();
  if (code.length !== CODE_LEN || [...code].some((c) => !CODE_ALPHABET.includes(c))) {
    return { ok: false, reason: 'format' };
  }
  const current = windowIndex(nowMs, session.openedAtMs, session.rotateSec);
  for (let w = current; w >= Math.max(0, current - GRACE_WINDOWS); w--) {
    const expected = await generateRotatingCode(session.id, session.phase, session.secret, w);
    if (code === expected) return { ok: true, reason: '' };
  }
  return { ok: false, reason: 'wrong' };
}

export function arrivalStatus(openedAtMs: number, lateAfterMin: number, nowMs: number): 'present' | 'late' {
  return lateAfterMin > 0 && nowMs > openedAtMs + lateAfterMin * 60_000 ? 'late' : 'present';
}
