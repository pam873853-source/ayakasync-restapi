// GitHub OAuth (authorization code flow) — sign in, sign up and account linking.
import crypto from 'node:crypto';
import { query, transaction } from '../database/pool.js';
import config from '../utils/config.js';
import { getBaseUrl } from '../utils/baseUrl.js';
import { ApiError } from '../utils/response.js';
import { USER_COLUMNS, publicUser } from './authService.js';
import { createSession } from './sessionService.js';

export const OAUTH_COOKIE = 'ayaka_oauth';
const STATE_TTL_MS = 10 * 60 * 1000;

export const isGithubConfigured = () => Boolean(config.github.clientId && config.github.clientSecret);
export const githubCallbackUrl = () => config.github.callbackUrl || `${getBaseUrl()}/api/auth/github/callback`;

function signingKey() {
  return config.sessionSecret || config.github.clientSecret;
}

// The state is random and is also bound to a signed, httpOnly cookie (CSRF protection for the callback).
export function createOAuthState({ mode, next }) {
  const state = crypto.randomBytes(24).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ s: state, m: mode, n: next, e: Date.now() + STATE_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey()).update(payload).digest('base64url');
  return { state, cookie: `${payload}.${sig}` };
}

export function readOAuthState(cookieValue, state) {
  if (!cookieValue || !state || typeof cookieValue !== 'string') return null;
  const [payload, sig] = cookieValue.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', signingKey()).update(payload).digest('base64url');
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  if (!data || data.e < Date.now()) return null;
  const sa = Buffer.from(String(data.s)); const sb = Buffer.from(String(state));
  if (sa.length !== sb.length || !crypto.timingSafeEqual(sa, sb)) return null;
  return { mode: data.m === 'link' ? 'link' : 'login', next: data.n };
}

export function authorizeUrl(state) {
  const u = new URL('https://github.com/login/oauth/authorize');
  u.searchParams.set('client_id', config.github.clientId);
  u.searchParams.set('redirect_uri', githubCallbackUrl());
  u.searchParams.set('scope', 'read:user user:email');
  u.searchParams.set('state', state);
  u.searchParams.set('allow_signup', 'true');
  return u.href;
}

async function ghFetch(url, options = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, {
      ...options, signal: ctrl.signal,
      headers: { 'User-Agent': 'AYAKA-API', Accept: 'application/json', ...(options.headers || {}) }
    });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  } catch {
    throw new ApiError(502, 'GITHUB_UNAVAILABLE', 'Tidak dapat menghubungi GitHub. Silakan coba lagi.');
  } finally { clearTimeout(t); }
}

// Exchanges the authorization code and returns the verified GitHub profile.
export async function fetchGithubProfile(code) {
  if (!code || typeof code !== 'string' || code.length > 200) throw new ApiError(400, 'GITHUB_CODE_MISSING', 'GitHub tidak mengembalikan kode otorisasi');
  const tok = await ghFetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: config.github.clientId, client_secret: config.github.clientSecret, code, redirect_uri: githubCallbackUrl() })
  });
  const accessToken = tok.body?.access_token;
  if (!tok.ok || !accessToken) throw new ApiError(400, 'GITHUB_EXCHANGE_FAILED', 'Login GitHub tidak dapat diselesaikan');
  const auth = { Authorization: `Bearer ${accessToken}`, 'X-GitHub-Api-Version': '2022-11-28' };
  const [userRes, emailRes] = await Promise.all([
    ghFetch('https://api.github.com/user', { headers: auth }),
    ghFetch('https://api.github.com/user/emails', { headers: auth })
  ]);
  if (!userRes.ok || !userRes.body?.id) throw new ApiError(400, 'GITHUB_PROFILE_FAILED', 'Tidak dapat membaca profil GitHub Anda');
  const emails = Array.isArray(emailRes.body) ? emailRes.body : [];
  const primary = emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified);
  // The access token is used only here and is never stored.
  return {
    id: Number(userRes.body.id),
    login: String(userRes.body.login || '').slice(0, 60),
    name: userRes.body.name ? String(userRes.body.name).slice(0, 80) : null,
    avatar_url: typeof userRes.body.avatar_url === 'string' && userRes.body.avatar_url.startsWith('https://') ? userRes.body.avatar_url.slice(0, 500) : null,
    bio: userRes.body.bio ? String(userRes.body.bio).slice(0, 300) : null,
    email: primary?.email ? String(primary.email).toLowerCase() : null
  };
}

function cleanName(gh) {
  const n = String(gh.name || gh.login || 'GitHub user').replace(/[<>]/g, '').trim().replace(/\s+/g, ' ');
  return (n.length >= 2 ? n : 'GitHub user').slice(0, 80);
}

async function uniqueUsername(client, login) {
  let base = String(login || 'github-user').replace(/[^A-Za-z0-9 _.-]/g, '').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '').slice(0, 34);
  if (base.length < 3) base = `gh-${base || 'user'}`.slice(0, 34).replace(/[^A-Za-z0-9]+$/, '') || 'gh-user';
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`;
    const r = await client.query('SELECT 1 FROM users WHERE LOWER(username) = LOWER($1)', [candidate]);
    if (!r.rowCount) return candidate;
  }
  return `${base.slice(0, 27)}-${crypto.randomBytes(3).toString('hex')}`;
}

// mode "login": sign in or create an account.  mode "link": attach GitHub to the logged-in user.
export async function completeGithubAuth(gh, { mode, currentUser, maintenance }, req) {
  return transaction(async (client) => {
    const byGithub = await client.query(`SELECT ${USER_COLUMNS} FROM users WHERE github_id = $1`, [gh.id]);

    if (mode === 'link') {
      if (!currentUser) throw new ApiError(401, 'UNAUTHORIZED', 'Silakan masuk sebelum menghubungkan GitHub');
      if (byGithub.rowCount && byGithub.rows[0].id !== currentUser.id) throw new ApiError(409, 'GITHUB_IN_USE', 'Akun GitHub ini sudah terhubung ke akun AYAKA lain');
      const r = await client.query(`UPDATE users SET github_id = $1, github_login = $2 WHERE id = $3 RETURNING ${USER_COLUMNS}`, [gh.id, gh.login, currentUser.id]);
      return { user: publicUser(r.rows[0]), session: null, linked: true };
    }

    if (byGithub.rowCount) {
      const user = byGithub.rows[0];
      if (maintenance?.enabled && user.role !== 'admin') throw new ApiError(503, 'MAINTENANCE_MODE', maintenance.message);
      await client.query('UPDATE users SET github_login = $1 WHERE id = $2', [gh.login, user.id]);
      const session = await createSession(user.id, req, client);
      return { user: publicUser(user), session, created: false };
    }

    if (maintenance?.enabled) throw new ApiError(503, 'MAINTENANCE_MODE', maintenance.message);
    if (!gh.email) throw new ApiError(400, 'GITHUB_EMAIL_REQUIRED', 'Akun GitHub Anda tidak memiliki alamat email yang terverifikasi');
    const byEmail = await client.query('SELECT id FROM users WHERE email = $1', [gh.email]);
    // Never auto-link by email (prevents account takeover). The owner can link from Settings after logging in.
    if (byEmail.rowCount) throw new ApiError(409, 'GITHUB_EMAIL_EXISTS', 'Akun dengan email ini sudah ada. Masuk dengan password Anda, lalu hubungkan GitHub di Pengaturan.');

    const username = await uniqueUsername(client, gh.login);
    const r = await client.query(
      `INSERT INTO users (name, username, email, password_hash, avatar_url, bio, email_verified, github_id, github_login)
       VALUES ($1,$2,$3,NULL,$4,$5,TRUE,$6,$7) RETURNING ${USER_COLUMNS}`,
      [cleanName(gh), username, gh.email, gh.avatar_url, gh.bio, gh.id, gh.login]);
    const user = r.rows[0];
    await client.query('INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [user.id]);
    const session = await createSession(user.id, req, client);
    return { user: publicUser(user), session, created: true };
  });
}

export async function unlinkGithub(userId) {
  const r = await query('SELECT password_hash, github_id FROM users WHERE id = $1', [userId]);
  if (!r.rowCount) throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
  if (!r.rows[0].github_id) throw new ApiError(400, 'GITHUB_NOT_CONNECTED', 'GitHub tidak terhubung ke akun ini');
  if (!r.rows[0].password_hash) throw new ApiError(400, 'PASSWORD_REQUIRED', 'Atur password sebelum memutuskan GitHub, jika tidak Anda tidak akan bisa masuk lagi');
  const u = await query(`UPDATE users SET github_id = NULL, github_login = NULL WHERE id = $1 RETURNING ${USER_COLUMNS}`, [userId]);
  return publicUser(u.rows[0]);
}
