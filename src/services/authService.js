// Accounts: registration, login with brute-force protection, profile, password changes and resets.
import bcrypt from 'bcryptjs';
import { query, transaction } from '../database/pool.js';
import { ApiError } from '../utils/response.js';
import { randomToken, sha256 } from '../utils/crypto.js';
import {
  validateEmail, validatePassword, validateName, validateHttpsUrlOptional, normalizeEmail, validateUsername, validateBio, parseAvatarDataUrl
} from '../utils/validators.js';
import { createSession, deleteAllSessions } from './sessionService.js';
import { sendPasswordResetEmail } from './mailService.js';
import { getBaseUrl } from '../utils/baseUrl.js';
import config from '../utils/config.js';

const BCRYPT_ROUNDS = 12;
const MAX_FAILED_PER_EMAIL = 5;     // within 15 minutes
const MAX_FAILED_PER_IP = 30;       // within 15 minutes
// Pre-computed hash used to equalise timing when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync('ayaka-dummy-password-0', BCRYPT_ROUNDS);

// Columns safe to return to the client (never password_hash or raw avatar bytes).
export const USER_COLUMNS = `id, name, username, email, avatar_url, bio, role, email_verified, github_login,
  (password_hash IS NOT NULL) AS has_password, created_at`;

export function publicUser(u) {
  return {
    id: u.id, name: u.name, username: u.username || null, email: u.email, avatar_url: u.avatar_url || null, bio: u.bio || null,
    role: u.role, email_verified: u.email_verified, github_connected: Boolean(u.github_login), github_login: u.github_login || null,
    has_password: u.has_password !== undefined ? Boolean(u.has_password) : Boolean(u.password_hash), created_at: u.created_at
  };
}

export async function assertUsernameFree(username, exceptUserId = null, client = null) {
  const q = client ? client.query.bind(client) : query;
  const r = await q('SELECT 1 FROM users WHERE LOWER(username) = LOWER($1) AND ($2::uuid IS NULL OR id <> $2::uuid)', [username, exceptUserId]);
  if (r.rowCount) throw new ApiError(409, 'USERNAME_IN_USE', 'Username ini sudah dipakai');
}

export async function register({ name, email, password, username }, req) {
  const cleanName = validateName(name);
  const cleanEmail = validateEmail(email);
  const cleanUsername = validateUsername(username, { optional: true });
  validatePassword(password);
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  return transaction(async (client) => {
    const exists = await client.query('SELECT 1 FROM users WHERE email = $1', [cleanEmail]);
    if (exists.rowCount) throw new ApiError(409, 'EMAIL_IN_USE', 'Akun dengan email ini sudah ada');
    if (cleanUsername) await assertUsernameFree(cleanUsername, null, client);
    const r = await client.query(
      `INSERT INTO users (name, email, username, password_hash) VALUES ($1,$2,$3,$4)
       RETURNING ${USER_COLUMNS}`, [cleanName, cleanEmail, cleanUsername, hash]);
    const user = r.rows[0];
    await client.query('INSERT INTO user_settings (user_id) VALUES ($1)', [user.id]);
    const session = await createSession(user.id, req, client);
    return { user: publicUser(user), session };
  });
}

async function assertNotLocked(identifier, ip) {
  const r = await query(
    `SELECT
       COUNT(*) FILTER (WHERE email = $1) AS by_identifier,
       COUNT(*) FILTER (WHERE ip_address = $2) AS by_ip
     FROM login_attempts
     WHERE success = FALSE AND created_at > NOW() - INTERVAL '15 minutes' AND (email = $1 OR ip_address = $2)`,
    [identifier, ip]
  );
  const { by_identifier, by_ip } = r.rows[0];
  if (Number(by_identifier) >= MAX_FAILED_PER_EMAIL || Number(by_ip) >= MAX_FAILED_PER_IP) {
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Terlalu banyak percobaan login gagal. Silakan coba lagi dalam 15 menit.');
  }
}

// Login with email OR username + password. The identifier is stored lower-cased in login_attempts.
export async function login({ email, login: loginField, username, password }, req) {
  const raw = String(loginField ?? email ?? username ?? '').trim().replace(/\s+/g, ' ');
  const identifier = raw.toLowerCase().slice(0, 254);
  const ip = String(req.ip || 'unknown').slice(0, 64);
  if (!identifier || !password) throw new ApiError(400, 'MISSING_CREDENTIALS', 'Email atau username dan password wajib diisi');
  if (String(password).length > 128) throw new ApiError(400, 'INVALID_CREDENTIALS', 'Email/username atau password salah');
  await assertNotLocked(identifier, ip);

  const r = identifier.includes('@')
    ? await query('SELECT * FROM users WHERE email = $1', [normalizeEmail(identifier)])
    : await query('SELECT * FROM users WHERE LOWER(username) = $1', [identifier]);
  const user = r.rows[0];
  const ok = await bcrypt.compare(String(password), user?.password_hash || DUMMY_HASH);
  const success = Boolean(user && user.password_hash && ok);
  await query('INSERT INTO login_attempts (email, ip_address, success) VALUES ($1,$2,$3)', [identifier, ip, success]);
  if (!success) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email/username atau password salah');

  const session = await createSession(user.id, req);
  return { user: publicUser(user), session };
}

export async function getUser(userId) {
  const r = await query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [userId]);
  if (!r.rowCount) throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
  return publicUser(r.rows[0]);
}

// Profile changes are written to PostgreSQL, so they survive refreshes, new devices and redeploys.
export async function updateProfile(userId, { name, email, username, bio, avatar_url, avatar_data, remove_avatar }) {
  const fields = [];
  const values = [];
  const set = (col, v) => { values.push(v); fields.push(`${col} = $${values.length}`); };
  if (name !== undefined) set('name', validateName(name));
  if (username !== undefined) {
    const u = validateUsername(username, { optional: true });
    if (u) await assertUsernameFree(u, userId);
    set('username', u);
  }
  if (bio !== undefined) set('bio', validateBio(bio));
  if (email !== undefined) {
    const e = validateEmail(email);
    const cur = await query('SELECT email FROM users WHERE id = $1', [userId]);
    if (cur.rows[0]?.email !== e) {
      const dup = await query('SELECT 1 FROM users WHERE email = $1 AND id <> $2', [e, userId]);
      if (dup.rowCount) throw new ApiError(409, 'EMAIL_IN_USE', 'Akun dengan email ini sudah ada');
      set('email', e);
      fields.push('email_verified = FALSE');
    }
  }
  if (remove_avatar === true) {
    fields.push('avatar_data = NULL', 'avatar_mime = NULL', 'avatar_url = NULL');
  } else if (avatar_data !== undefined && avatar_data !== null && avatar_data !== '') {
    const { buffer, mime } = parseAvatarDataUrl(avatar_data);
    set('avatar_data', buffer);
    set('avatar_mime', mime);
    set('avatar_url', `/api/avatars/${userId}?v=${randomToken(6)}`);
  } else if (avatar_url !== undefined) {
    fields.push('avatar_data = NULL', 'avatar_mime = NULL');
    set('avatar_url', validateHttpsUrlOptional(avatar_url, 'avatar_url'));
  }
  if (!fields.length) throw new ApiError(400, 'NOTHING_TO_UPDATE', 'Tidak ada data profil yang dikirim');
  values.push(userId);
  const r = await query(`UPDATE users SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING ${USER_COLUMNS}`, values);
  return publicUser(r.rows[0]);
}

export async function getAvatar(userId) {
  const r = await query('SELECT avatar_data, avatar_mime FROM users WHERE id = $1 AND avatar_data IS NOT NULL', [userId]);
  return r.rows[0] || null;
}

// Accounts created with GitHub have no password yet: they may set one without the current password.
export async function changePassword(userId, currentSessionId, { current_password, new_password }) {
  const r = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (!r.rowCount) throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
  const existing = r.rows[0].password_hash;
  if (existing) {
    const ok = await bcrypt.compare(String(current_password || ''), existing);
    if (!ok) throw new ApiError(400, 'INVALID_PASSWORD', 'Password saat ini salah');
    if (current_password === new_password) throw new ApiError(400, 'SAME_PASSWORD', 'Password baru harus berbeda');
  }
  validatePassword(new_password);
  const hash = await bcrypt.hash(new_password, BCRYPT_ROUNDS);
  await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, userId]);
  const revoked = await deleteAllSessions(userId, currentSessionId);
  return { other_sessions_revoked: revoked, password_set: !existing };
}

export async function requestPasswordReset(email) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) throw new ApiError(400, 'INVALID_EMAIL', 'Masukkan alamat email yang valid');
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
  if (!token || typeof token !== 'string') throw new ApiError(400, 'INVALID_TOKEN', 'Token reset tidak ada');
  validatePassword(password);
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  return transaction(async (client) => {
    const r = await client.query(
      `SELECT id, user_id FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() FOR UPDATE`, [sha256(token)]);
    const row = r.rows[0];
    if (!row) throw new ApiError(400, 'INVALID_TOKEN', 'Link reset ini tidak valid atau sudah kedaluwarsa');
    await client.query('UPDATE password_resets SET used_at = NOW() WHERE id = $1', [row.id]);
    await client.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [row.user_id]);
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, row.user_id]);
    await client.query('DELETE FROM sessions WHERE user_id = $1', [row.user_id]);
    return { reset: true };
  });
}

export async function deleteAccount(userId, { password, confirm } = {}) {
  const r = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (!r.rowCount) throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
  const hash = r.rows[0].password_hash;
  if (hash) {
    const ok = await bcrypt.compare(String(password || ''), hash);
    if (!ok) throw new ApiError(400, 'INVALID_PASSWORD', 'Password salah');
  } else if (confirm !== 'DELETE') {
    throw new ApiError(400, 'CONFIRMATION_REQUIRED', 'Ketik DELETE untuk mengonfirmasi penghapusan akun');
  }
  await query('DELETE FROM users WHERE id = $1', [userId]);
  return { deleted: true };
}

export { BCRYPT_ROUNDS };
