// Accounts: registration, login with brute-force protection, profile, password changes and resets.
import bcrypt from 'bcryptjs';
import { query, transaction } from '../database/pool.js';
import { ApiError } from '../utils/response.js';
import { randomToken, sha256 } from '../utils/crypto.js';
import { validateEmail, validatePassword, validateName, validateHttpsUrlOptional, normalizeEmail } from '../utils/validators.js';
import { createSession, deleteAllSessions } from './sessionService.js';
import { sendPasswordResetEmail } from './mailService.js';
import { getBaseUrl } from '../utils/baseUrl.js';
import config from '../utils/config.js';

const BCRYPT_ROUNDS = 12;
const MAX_FAILED_PER_EMAIL = 5;     // within 15 minutes
const MAX_FAILED_PER_IP = 30;       // within 15 minutes
// Pre-computed hash used to equalise timing when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync('ayaka-dummy-password-0', BCRYPT_ROUNDS);

export function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, avatar_url: u.avatar_url, role: u.role, email_verified: u.email_verified, created_at: u.created_at };
}

export async function register({ name, email, password }, req) {
  const cleanName = validateName(name);
  const cleanEmail = validateEmail(email);
  validatePassword(password);
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  return transaction(async (client) => {
    const exists = await client.query('SELECT 1 FROM users WHERE email = $1', [cleanEmail]);
    if (exists.rowCount) throw new ApiError(409, 'EMAIL_IN_USE', 'An account with this email already exists');
    const r = await client.query(
      `INSERT INTO users (name, email, password_hash) VALUES ($1,$2,$3)
       RETURNING id, name, email, avatar_url, role, email_verified, created_at`, [cleanName, cleanEmail, hash]);
    const user = r.rows[0];
    await client.query('INSERT INTO user_settings (user_id) VALUES ($1)', [user.id]);
    const session = await createSession(user.id, req, client);
    return { user: publicUser(user), session };
  });
}

async function assertNotLocked(email, ip) {
  const r = await query(
    `SELECT
       COUNT(*) FILTER (WHERE email = $1) AS by_email,
       COUNT(*) FILTER (WHERE ip_address = $2) AS by_ip
     FROM login_attempts
     WHERE success = FALSE AND created_at > NOW() - INTERVAL '15 minutes' AND (email = $1 OR ip_address = $2)`,
    [email, ip]
  );
  const { by_email, by_ip } = r.rows[0];
  if (Number(by_email) >= MAX_FAILED_PER_EMAIL || Number(by_ip) >= MAX_FAILED_PER_IP) {
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed login attempts. Please try again in 15 minutes.');
  }
}

export async function login({ email, password }, req) {
  const cleanEmail = normalizeEmail(email);
  const ip = String(req.ip || 'unknown').slice(0, 64);
  if (!cleanEmail || !password) throw new ApiError(400, 'MISSING_CREDENTIALS', 'Email and password are required');
  if (String(password).length > 128) throw new ApiError(400, 'INVALID_CREDENTIALS', 'Invalid email or password');
  await assertNotLocked(cleanEmail.slice(0, 254), ip);

  const r = await query('SELECT * FROM users WHERE email = $1', [cleanEmail]);
  const user = r.rows[0];
  const ok = await bcrypt.compare(String(password), user ? user.password_hash : DUMMY_HASH);
  await query('INSERT INTO login_attempts (email, ip_address, success) VALUES ($1,$2,$3)', [cleanEmail.slice(0, 254), ip, Boolean(user && ok)]);
  if (!user || !ok) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');

  const session = await createSession(user.id, req);
  return { user: publicUser(user), session };
}

export async function updateProfile(userId, { name, email, avatar_url }) {
  const fields = [];
  const values = [];
  if (name !== undefined) { values.push(validateName(name)); fields.push(`name = $${values.length}`); }
  if (email !== undefined) {
    const e = validateEmail(email);
    const dup = await query('SELECT 1 FROM users WHERE email = $1 AND id <> $2', [e, userId]);
    if (dup.rowCount) throw new ApiError(409, 'EMAIL_IN_USE', 'An account with this email already exists');
    values.push(e); fields.push(`email = $${values.length}`);
    fields.push('email_verified = FALSE');
  }
  if (avatar_url !== undefined) { values.push(validateHttpsUrlOptional(avatar_url, 'avatar_url')); fields.push(`avatar_url = $${values.length}`); }
  if (!fields.length) throw new ApiError(400, 'NOTHING_TO_UPDATE', 'No profile fields were provided');
  values.push(userId);
  const r = await query(`UPDATE users SET ${fields.join(', ')} WHERE id = $${values.length}
    RETURNING id, name, email, avatar_url, role, email_verified, created_at`, values);
  return publicUser(r.rows[0]);
}

export async function changePassword(userId, currentSessionId, { current_password, new_password }) {
  const r = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (!r.rowCount) throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  const ok = await bcrypt.compare(String(current_password || ''), r.rows[0].password_hash);
  if (!ok) throw new ApiError(400, 'INVALID_PASSWORD', 'Current password is incorrect');
  validatePassword(new_password);
  if (current_password === new_password) throw new ApiError(400, 'SAME_PASSWORD', 'New password must be different');
  const hash = await bcrypt.hash(new_password, BCRYPT_ROUNDS);
  await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, userId]);
  const revoked = await deleteAllSessions(userId, currentSessionId);
  return { other_sessions_revoked: revoked };
}

export async function requestPasswordReset(email) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) throw new ApiError(400, 'INVALID_EMAIL', 'Please provide a valid email address');
  const r = await query('SELECT id, name, email FROM users WHERE email = $1', [cleanEmail]);
  const user = r.rows[0];
  let devLink = null;
  if (user) {
    const recent = await query(`SELECT COUNT(*) FROM password_resets WHERE user_id = $1 AND created_at > NOW() - INTERVAL '15 minutes'`, [user.id]);
    if (Number(recent.rows[0].count) < 3) {
      const token = randomToken(32);
      await query(`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1,$2, NOW() + INTERVAL '30 minutes')`, [user.id, sha256(token)]);
      const link = `${getBaseUrl()}/reset-password.html?token=${encodeURIComponent(token)}`;
      const result = await sendPasswordResetEmail(user.email, user.name, link);
      if (!result.sent && !config.isProduction) devLink = link;
    }
  }
  // Same response whether or not the account exists (prevents user enumeration).
  return { dev_reset_url: devLink };
}

export async function resetPassword({ token, password }) {
  if (!token || typeof token !== 'string') throw new ApiError(400, 'INVALID_TOKEN', 'Reset token is missing');
  validatePassword(password);
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  return transaction(async (client) => {
    const r = await client.query(
      `SELECT id, user_id FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() FOR UPDATE`, [sha256(token)]);
    const row = r.rows[0];
    if (!row) throw new ApiError(400, 'INVALID_TOKEN', 'This reset link is invalid or has expired');
    await client.query('UPDATE password_resets SET used_at = NOW() WHERE id = $1', [row.id]);
    await client.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [row.user_id]);
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, row.user_id]);
    await client.query('DELETE FROM sessions WHERE user_id = $1', [row.user_id]);
    return { reset: true };
  });
}

export async function deleteAccount(userId, password) {
  const r = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (!r.rowCount) throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  const ok = await bcrypt.compare(String(password || ''), r.rows[0].password_hash);
  if (!ok) throw new ApiError(400, 'INVALID_PASSWORD', 'Password is incorrect');
  await query('DELETE FROM users WHERE id = $1', [userId]);
  return { deleted: true };
}
