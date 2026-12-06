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

// Username: 3-40 chars, letters/numbers/space/_ . -  (must start and end with a letter or number).
export const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{1,38}[A-Za-z0-9]$/;

export function validateUsername(username, { optional = false } = {}) {
  if (username === null || username === undefined || String(username).trim() === '') {
    if (optional) return null;
    throw new ApiError(400, 'INVALID_USERNAME', 'Username is required');
  }
  const u = String(username).trim().replace(/\s+/g, ' ');
  if (!USERNAME_RE.test(u)) {
    throw new ApiError(400, 'INVALID_USERNAME', 'Username must be 3-40 characters: letters, numbers, spaces, "_", "." or "-", starting and ending with a letter or number');
  }
  return u;
}

export function validateBio(bio) {
  if (bio === null || bio === undefined) return null;
  const b = String(bio).trim();
  if (b.length > 300) throw new ApiError(400, 'INVALID_BIO', 'Bio must be at most 300 characters');
  return b || null;
}

const AVATAR_MAX_BYTES = 300 * 1024;
// Accepts "data:image/(png|jpeg|webp);base64,..." and verifies the real file signature.
export function parseAvatarDataUrl(v) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(v || ''));
  if (!m) throw new ApiError(400, 'INVALID_AVATAR', 'Avatar must be a PNG, JPEG or WebP image');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > AVATAR_MAX_BYTES) throw new ApiError(400, 'INVALID_AVATAR', 'Avatar image must be smaller than 300 KB');
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp = buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  const mime = isPng ? 'image/png' : isJpeg ? 'image/jpeg' : isWebp ? 'image/webp' : null;
  if (!mime) throw new ApiError(400, 'INVALID_AVATAR', 'Avatar file content is not a valid PNG, JPEG or WebP image');
  return { buffer: buf, mime };
}
