// Session authentication middleware (server-side validated on every request).
import { findSession, SESSION_COOKIE } from '../services/sessionService.js';
import { ApiError } from '../utils/response.js';
import { publicUser } from '../services/authService.js';

export async function loadSession(req) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  const s = await findSession(token);
  if (!s) return null;
  req.user = publicUser(s);
  req.sessionId = s.session_id;
  req.sessionToken = token;
  return req.user;
}

export async function requireAuth(req, res, next) {
  try {
    const user = await loadSession(req);
    if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Silakan masuk untuk melanjutkan');
    next();
  } catch (err) { next(err); }
}

export async function requireAdmin(req, res, next) {
  try {
    const user = req.user || await loadSession(req);
    if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Silakan masuk untuk melanjutkan');
    if (user.role !== 'admin') throw new ApiError(403, 'ADMIN_ONLY', 'Area ini hanya tersedia untuk administrator');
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
  next(new ApiError(403, 'FORBIDDEN_ORIGIN', 'Request lintas situs diblokir'));
}
