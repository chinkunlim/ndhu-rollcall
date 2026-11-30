import { CODE_ALPHABET, CODE_LEN } from './crypto';

const DEVICE_STORAGE_KEY = 'ndhu_rollcall_device_id_v1';

/** Generate or retrieve a persistent device identifier for 1-device-1-checkin enforcement. */
export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server-device';
  let existing = window.localStorage.getItem(DEVICE_STORAGE_KEY);
  if (existing && existing.length >= 16) return existing;

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  existing = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  window.localStorage.setItem(DEVICE_STORAGE_KEY, existing);
  return existing;
}

/** Detect in-app browsers (Line / FB / IG) where Google OAuth & GPS often fail. */
export function detectInAppBrowser(userAgent: string): { isInApp: boolean; appName: string } {
  const ua = userAgent || '';
  if (/Line\//i.test(ua)) return { isInApp: true, appName: 'LINE' };
  if (/FBAN|FBAV/i.test(ua)) return { isInApp: true, appName: 'Facebook' };
  if (/Instagram/i.test(ua)) return { isInApp: true, appName: 'Instagram' };
  return { isInApp: false, appName: '' };
}

/** Generate a random 6-char one-time teacher permission code for device override. */
export function generatePermissionCode(): string {
  const bytes = new Uint8Array(CODE_LEN);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < CODE_LEN; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}
