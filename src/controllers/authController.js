import * as auth from '../services/authService.js';
import { SESSION_COOKIE, cookieOptions, deleteSessionByToken, listSessions, deleteSession, deleteAllSessions } from '../services/sessionService.js';
import { sendSuccess, ApiError } from '../utils/response.js';
import { requireUuid, isUuid } from '../utils/validators.js';
import { turnstilePublicConfig } from '../services/turnstileService.js';
import { getMaintenance } from '../services/maintenanceService.js';
import { loadSession } from '../middleware/auth.js';
import config from '../utils/config.js';
import {
  OAUTH_COOKIE, isGithubConfigured, githubCallbackUrl, createOAuthState, readOAuthState, authorizeUrl, fetchGithubProfile, completeGithubAuth, unlinkGithub
} from '../services/githubService.js';

const setCookie = (res, session) => res.cookie(SESSION_COOKIE, session.token, cookieOptions());
const clearCookie = (res) => res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });

export async function register(req, res) {
  const { user, session } = await auth.register(req.body || {}, req);
  setCookie(res, session);
  sendSuccess(req, res, { user }, 201);
}

export async function login(req, res) {
  const { user, session } = await auth.login(req.body || {}, req);
  const m = await getMaintenance();
  if (m.enabled && user.role !== 'admin') {
    // Credentials were valid, but only administrators may sign in during maintenance.
    await deleteSession(user.id, session.id).catch(() => {});
    throw new ApiError(503, 'MAINTENANCE_MODE', m.message);
  }
  setCookie(res, session);
  sendSuccess(req, res, { user });
}

export async function logout(req, res) {
  await deleteSessionByToken(req.cookies?.[SESSION_COOKIE]);
  clearCookie(res);
  sendSuccess(req, res, { logged_out: true });
}

export async function logoutAll(req, res) {
  const count = await deleteAllSessions(req.user.id);
  clearCookie(res);
  sendSuccess(req, res, { logged_out: true, sessions_revoked: count });
}

export async function me(req, res) {
  const m = await getMaintenance();
  sendSuccess(req, res, {
    user: req.user, session_id: req.sessionId,
    maintenance: { enabled: m.enabled, message: m.message, updated_at: m.updated_at },
    providers: { github: isGithubConfigured() }
  });
}

export async function providers(req, res) {
  const m = await getMaintenance();
  sendSuccess(req, res, {
    github: { configured: isGithubConfigured(), callback_url: githubCallbackUrl() },
    turnstile: turnstilePublicConfig(),
    maintenance: { enabled: m.enabled, message: m.message }
  });
}

export async function avatar(req, res) {
  if (!isUuid(req.params.id)) throw new ApiError(404, 'AVATAR_NOT_FOUND', 'Avatar tidak ditemukan');
  const a = await auth.getAvatar(req.params.id);
  if (!a) throw new ApiError(404, 'AVATAR_NOT_FOUND', 'Avatar tidak ditemukan');
  res.setHeader('Content-Type', a.avatar_mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // URL contains a version token
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
  res.end(a.avatar_data);
}

// ---------- GitHub OAuth ----------
const oauthCookieOpts = () => ({ httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/api/auth/github', maxAge: 10 * 60 * 1000 });
const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.includes('\\') && n.length < 200 ? n : '/dashboard.html');

export async function githubStart(req, res) {
  const mode = req.query.mode === 'link' ? 'link' : 'login';
  if (!isGithubConfigured()) {
    return res.redirect(302, mode === 'link' ? '/dashboard.html?github_error=GITHUB_NOT_CONFIGURED#settings' : '/login.html?error=GITHUB_NOT_CONFIGURED');
  }
  if (mode === 'link' && !(await loadSession(req))) return res.redirect(302, '/login.html?next=%2Fdashboard.html%23settings');
  const { state, cookie } = createOAuthState({ mode, next: safeNext(req.query.next) });
  res.cookie(OAUTH_COOKIE, cookie, oauthCookieOpts());
  res.redirect(302, authorizeUrl(state));
}

export async function githubCallback(req, res) {
  const raw = req.cookies?.[OAUTH_COOKIE];
  res.clearCookie(OAUTH_COOKIE, { ...oauthCookieOpts(), maxAge: undefined });
  const st = readOAuthState(raw, typeof req.query.state === 'string' ? req.query.state : '');
  const fail = (code, mode) => res.redirect(302, mode === 'link' ? `/dashboard.html?github_error=${encodeURIComponent(code)}#settings` : `/login.html?error=${encodeURIComponent(code)}`);
  if (!st) return fail('GITHUB_STATE_INVALID');
  if (req.query.error) return fail(req.query.error === 'access_denied' ? 'GITHUB_ACCESS_DENIED' : 'GITHUB_AUTH_FAILED', st.mode);
  try {
    const gh = await fetchGithubProfile(req.query.code);
    const currentUser = st.mode === 'link' ? await loadSession(req) : null;
    const result = await completeGithubAuth(gh, { mode: st.mode, currentUser, maintenance: await getMaintenance() }, req);
    if (result.linked) return res.redirect(302, '/dashboard.html?github=connected#settings');
    setCookie(res, result.session);
    return res.redirect(302, result.created ? '/dashboard.html?welcome=github#api-keys' : st.next);
  } catch (err) {
    if (!(err instanceof ApiError)) console.error(`[github] ${req.id} callback error:`, err?.message || err);
    return fail(err instanceof ApiError ? err.code : 'GITHUB_AUTH_FAILED', st.mode);
  }
}

export async function githubUnlink(req, res) {
  sendSuccess(req, res, { user: await unlinkGithub(req.user.id) });
}

export async function updateProfile(req, res) {
  const user = await auth.updateProfile(req.user.id, req.body || {});
  sendSuccess(req, res, { user });
}

export async function changePassword(req, res) {
  const result = await auth.changePassword(req.user.id, req.sessionId, req.body || {});
  sendSuccess(req, res, { changed: true, ...result });
}

export async function forgotPassword(req, res) {
  const { dev_reset_url } = await auth.requestPasswordReset(req.body?.email);
  const data = { message: 'Jika akun dengan email ini ada, link reset password telah dikirim.' };
  if (dev_reset_url) data.dev_reset_url = dev_reset_url; // development only, never in production
  sendSuccess(req, res, data);
}

export async function resetPassword(req, res) {
  await auth.resetPassword(req.body || {});
  sendSuccess(req, res, { reset: true, message: 'Password diperbarui. Silakan masuk dengan password baru Anda.' });
}

export async function sessions(req, res) {
  sendSuccess(req, res, { sessions: await listSessions(req.user.id, req.sessionId) });
}

export async function revokeSession(req, res) {
  const id = requireUuid(req.params.id, 'session id');
  if (id === req.sessionId) throw new ApiError(400, 'CURRENT_SESSION', 'Gunakan logout untuk mengakhiri sesi saat ini');
  const ok = await deleteSession(req.user.id, id);
  if (!ok) throw new ApiError(404, 'SESSION_NOT_FOUND', 'Sesi tidak ditemukan');
  sendSuccess(req, res, { revoked: true });
}

export async function deleteAccount(req, res) {
  await auth.deleteAccount(req.user.id, req.body || {});
  clearCookie(res);
  sendSuccess(req, res, { deleted: true });
}
