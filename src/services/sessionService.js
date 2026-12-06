// Server-side sessions: random token in an HTTP-only cookie, HMAC/SHA-256 hash in the database.
import crypto from 'node:crypto';
import { query } from '../database/pool.js';
import config from '../utils/config.js';
import { randomToken } from '../utils/crypto.js';

export const SESSION_COOKIE = config.isProduction ? '__Host-ayaka_session' : 'ayaka_session';

export function hashSessionToken(token) {
  return config.sessionSecret
    ? crypto.createHmac('sha256', config.sessionSecret).update(token).digest('hex')
    : crypto.createHash('sha256').update(token).digest('hex');
}

export function cookieOptions() {
  return {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: config.sessionTtlDays * 24 * 60 * 60 * 1000
  };
}

export async function createSession(userId, req, client = null) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + config.sessionTtlDays * 86400000);
  const q = client ? client.query.bind(client) : query;
  const r = await q(
    `INSERT INTO sessions (user_id, session_token_hash, user_agent, ip_address, expires_at)
     VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [userId, hashSessionToken(token), String(req.get('user-agent') || '').slice(0, 300), String(req.ip || '').slice(0, 64), expires]
  );
  return { token, id: r.rows[0].id, expires };
}

export async function findSession(token) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const r = await query(
    `SELECT s.id AS session_id, s.last_activity, s.expires_at, u.id, u.name, u.username, u.email, u.avatar_url, u.bio, u.role, u.email_verified,
            u.github_login, (u.password_hash IS NOT NULL) AS has_password, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.session_token_hash = $1 AND s.expires_at > NOW()`,
    [hashSessionToken(token)]
  );
  const row = r.rows[0];
  if (!row) return null;
  if (Date.now() - new Date(row.last_activity).getTime() > 60_000) {
    query('UPDATE sessions SET last_activity = NOW() WHERE id = $1', [row.session_id]).catch(() => {});
  }
  return row;
}

export async function deleteSessionByToken(token) {
  if (!token) return;
  await query('DELETE FROM sessions WHERE session_token_hash = $1', [hashSessionToken(token)]);
}

export async function listSessions(userId, currentSessionId) {
  const r = await query(
    `SELECT id, user_agent, ip_address, created_at, last_activity, expires_at FROM sessions
      WHERE user_id = $1 AND expires_at > NOW() ORDER BY last_activity DESC`, [userId]);
  return r.rows.map((s) => ({ ...s, current: s.id === currentSessionId }));
}

export async function deleteSession(userId, sessionId) {
  const r = await query('DELETE FROM sessions WHERE id = $1 AND user_id = $2', [sessionId, userId]);
  return r.rowCount > 0;
}

export async function deleteAllSessions(userId, exceptId = null) {
  const r = exceptId
    ? await query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [userId, exceptId])
    : await query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  return r.rowCount;
}
