// Session authentication middleware (server-side validated on every request).
import { findSession, SESSION_COOKIE } from '../services/sessionService.js';
import { ApiError } from '../utils/response.js';

export async function loadSession(req) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  const s = await findSession(token);
  if (!s) return null;
  req.user = { id: s.id, name: s.name, email: s.email, avatar_url: s.avatar_url, role: s.role, email_verified: s.email_verified, created_at: s.created_at };
  req.sessionId = s.session_id;
  req.sessionToken = token;
  return req.user;
}

export async function requireAuth(req, res, next) {
  try {
    const user = await loadSession(req);
    if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Please log in to continue');
    next();
  } catch (err) { next(err); }
}

// CSRF defence for cookie-authenticated state-changing requests:
// the Origin (or Referer) must match the host serving the API.
export function sameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin') || req.get('referer');
  if (!origin) return next(); // non-browser clients (curl) — cookies are not sent cross-site anyway (SameSite=Lax)
  try {
    const o = new URL(origin);
    const host = req.get('x-forwarded-host') || req.get('host');
    if (o.host === host) return next();
  } catch { /* fallthrough */ }
  next(new ApiError(403, 'FORBIDDEN_ORIGIN', 'Cross-site request blocked'));
}
