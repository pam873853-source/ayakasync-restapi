// Cloudflare "human check" gate shown before any page of the website.
// After a visitor passes Turnstile on /verify, the server sets a signed, HttpOnly
// cookie (HMAC-SHA256 with SESSION_SECRET). Pages are only served with a valid cookie.
// Shared by the Express server (local) and Vercel Routing Middleware (production).
// Uses process.env directly so it can run inside middleware without the app config.
import crypto from 'node:crypto';

export const GATE_COOKIE = 'ayaka_hv';
export const GATE_TTL_SECONDS = 12 * 60 * 60; // 12 hours

export function isGateEnabled(env = process.env) {
  const site = env.TURNSTILE_SITE_KEY || env.CLOUDFLARE_SITE_KEY;
  const secret = env.TURNSTILE_SECRET_KEY || env.CLOUDFLARE_SECRET_KEY;
  return Boolean(site && secret && env.SESSION_SECRET);
}

function sign(payload, env = process.env) {
  return crypto.createHmac('sha256', `${env.SESSION_SECRET}:human-gate`).update(payload).digest('base64url');
}

export function createGateValue(env = process.env) {
  const exp = Math.floor(Date.now() / 1000) + GATE_TTL_SECONDS;
  const nonce = crypto.randomBytes(9).toString('base64url');
  const payload = `${exp}.${nonce}`;
  return `${payload}.${sign(payload, env)}`;
}

export function isValidGateValue(value, env = process.env) {
  if (typeof value !== 'string' || value.length > 200) return false;
  const parts = value.split('.');
  if (parts.length !== 3) return false;
  const [exp, nonce, sig] = parts;
  if (!/^\d{10}$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  const expected = sign(`${exp}.${nonce}`, env);
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function readCookie(header, name) {
  if (!header) return null;
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

// Paths that must stay reachable without the cookie: the gate page itself, its assets,
// the API (API-key clients are machines; auth forms carry their own Turnstile check), icons.
const OPEN_PATH = /^\/(api\/|assets\/|verify(\.html)?$|favicon|robots\.txt$|sitemap\.xml$|\.well-known\/)/;

export function gateRedirectFor(pathname, search, cookieHeader, env = process.env) {
  if (!isGateEnabled(env)) return null;
  if (OPEN_PATH.test(pathname)) return null;
  if (isValidGateValue(readCookie(cookieHeader, GATE_COOKIE), env)) return null;
  const next = `${pathname}${search || ''}`;
  return next === '/' ? '/verify' : `/verify?next=${encodeURIComponent(next)}`;
}

export function safeNextPath(n) {
  return typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') && n.length < 500 ? n : '/';
}
