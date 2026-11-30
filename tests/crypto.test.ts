import { describe, expect, it } from 'vitest';
import {
  arrivalStatus,
  closesAtFor,
  generateRotatingCode,
  isAllowedNdhuEmail,
  sidFromEmail,
  taipeiDate,
  verifyRotatingCode,
} from '../src/lib/crypto';

describe('crypto & domain rules', () => {
  it('enforces @gms.ndhu.edu.tw and extracts normalized student ID', () => {
    expect(isAllowedNdhuEmail('411221001@gms.ndhu.edu.tw')).toBe(true);
    expect(sidFromEmail('411221001@gms.ndhu.edu.tw')).toBe('411221001');
    expect(sidFromEmail('ndhu_411221001@gms.ndhu.edu.tw')).toBe('411221001');
    expect(isAllowedNdhuEmail('student@gmail.com')).toBe(false);
    expect(sidFromEmail('student@gmail.com')).toBe('');
  });

  it('generates and verifies rotating codes within grace windows and isolates phases', async () => {
    const openedAtMs = 1_700_000_000_000;
    const session = {
      id: 'sess-1',
      phase: 'checkin' as const,
      secret: 'super-secret-key',
      openedAtMs,
      rotateSec: 20,
    };

    const codeW0 = await generateRotatingCode(session.id, 'checkin', session.secret, 0);
    expect(codeW0).toHaveLength(6);

    // Valid at window 0 and window 2 (within GRACE_WINDOWS = 2)
    expect((await verifyRotatingCode(codeW0, session, openedAtMs + 5_000)).ok).toBe(true);
    expect((await verifyRotatingCode(codeW0, session, openedAtMs + 45_000)).ok).toBe(true);
    // Expired at window 3 (65s)
    expect((await verifyRotatingCode(codeW0, session, openedAtMs + 65_000)).ok).toBe(false);

    // Checkout phase cannot reuse checkin token
    const checkoutCheck = await verifyRotatingCode(
      codeW0,
      { ...session, phase: 'checkout' },
      openedAtMs + 5_000
    );
    expect(checkoutCheck.ok).toBe(false);
  });

  it('computes Taipei date, closesAt, and late status', () => {
    // 2026-11-30 09:00:00+08:00
    const ms = Date.parse('2026-11-30T09:00:00+08:00');
    expect(taipeiDate(ms)).toBe('2026-11-30');
    expect(closesAtFor(ms, 15)).toBe(ms + 15 * 60_000);
    expect(arrivalStatus(ms, 10, ms + 5 * 60_000)).toBe('present');
    expect(arrivalStatus(ms, 10, ms + 11 * 60_000)).toBe('late');
  });
});
