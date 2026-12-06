import * as auth from '../services/authService.js';
import { SESSION_COOKIE, cookieOptions, deleteSessionByToken, listSessions, deleteSession, deleteAllSessions } from '../services/sessionService.js';
import { sendSuccess, ApiError } from '../utils/response.js';
import { requireUuid } from '../utils/validators.js';

const setCookie = (res, session) => res.cookie(SESSION_COOKIE, session.token, cookieOptions());
const clearCookie = (res) => res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });

export async function register(req, res) {
  const { user, session } = await auth.register(req.body || {}, req);
  setCookie(res, session);
  sendSuccess(req, res, { user }, 201);
}

export async function login(req, res) {
  const { user, session } = await auth.login(req.body || {}, req);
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
  sendSuccess(req, res, { user: req.user, session_id: req.sessionId });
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
  const data = { message: 'If an account exists for this email, a password reset link has been sent.' };
  if (dev_reset_url) data.dev_reset_url = dev_reset_url; // development only, never in production
  sendSuccess(req, res, data);
}

export async function resetPassword(req, res) {
  await auth.resetPassword(req.body || {});
  sendSuccess(req, res, { reset: true, message: 'Password updated. Please log in with your new password.' });
}

export async function sessions(req, res) {
  sendSuccess(req, res, { sessions: await listSessions(req.user.id, req.sessionId) });
}

export async function revokeSession(req, res) {
  const id = requireUuid(req.params.id, 'session id');
  if (id === req.sessionId) throw new ApiError(400, 'CURRENT_SESSION', 'Use logout to end the current session');
  const ok = await deleteSession(req.user.id, id);
  if (!ok) throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found');
  sendSuccess(req, res, { revoked: true });
}

export async function deleteAccount(req, res) {
  await auth.deleteAccount(req.user.id, req.body?.password);
  clearCookie(res);
  sendSuccess(req, res, { deleted: true });
}
