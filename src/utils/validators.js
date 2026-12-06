// Input validation helpers (no external dependency).
import { ApiError } from './response.js';

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function validateEmail(email) {
  const e = normalizeEmail(email);
  if (!e || e.length > 254 || !EMAIL_RE.test(e)) throw new ApiError(400, 'INVALID_EMAIL', 'Please provide a valid email address');
  const tld = e.split('.').pop();
  if (tld.length < 2) throw new ApiError(400, 'INVALID_EMAIL', 'Please provide a valid email address');
  return e;
}

export function validatePassword(password) {
  const p = String(password || '');
  if (p.length < 8 || p.length > 128) throw new ApiError(400, 'WEAK_PASSWORD', 'Password must be 8-128 characters long');
  if (!/[a-zA-Z]/.test(p) || !/[0-9]/.test(p)) throw new ApiError(400, 'WEAK_PASSWORD', 'Password must contain letters and numbers');
  return p;
}

export function validateName(name) {
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  if (n.length < 2 || n.length > 80) throw new ApiError(400, 'INVALID_NAME', 'Name must be 2-80 characters long');
  if (/[<>]/.test(n)) throw new ApiError(400, 'INVALID_NAME', 'Name contains invalid characters');
  return n;
}

export function validateKeyName(name) {
  const n = String(name || '').trim();
  if (n.length < 1 || n.length > 60) throw new ApiError(400, 'INVALID_KEY_NAME', 'API key name must be 1-60 characters long');
  if (/[<>]/.test(n)) throw new ApiError(400, 'INVALID_KEY_NAME', 'API key name contains invalid characters');
  return n;
}

export function isUuid(v) {
  return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

export function requireUuid(v, what = 'id') {
  if (!isUuid(v)) throw new ApiError(400, 'INVALID_ID', `Invalid ${what}`);
  return v;
}

export function validateHttpsUrlOptional(v, field = 'url') {
  if (v === null || v === undefined || v === '') return null;
  let u;
  try { u = new URL(String(v)); } catch { throw new ApiError(400, 'INVALID_URL', `${field} must be a valid URL`); }
  if (u.protocol !== 'https:') throw new ApiError(400, 'INVALID_URL', `${field} must use https`);
  if (u.href.length > 500) throw new ApiError(400, 'INVALID_URL', `${field} is too long`);
  return u.href;
}

export function isValidTimezone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
