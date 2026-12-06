// Creates / maintains the administrator account defined by ADMIN_USERNAME + ADMIN_PASSWORD.
// Credentials live only in environment variables (never in the repository).
// The password is (re)applied only when the env value changes, tracked by an HMAC fingerprint.
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { transaction } from '../database/pool.js';
import config from '../utils/config.js';
import { USERNAME_RE } from '../utils/validators.js';

let bootPromise = null;

export function ensureAdminBootstrapped() {
  if (!config.admin.username || !config.admin.password) return Promise.resolve(null);
  if (!bootPromise) {
    bootPromise = bootstrap().catch((err) => {
      bootPromise = null;
      console.error('[bootstrap] admin bootstrap failed:', err.message);
      return null;
    });
  }
  return bootPromise;
}

function fingerprint(password) {
  return crypto.createHmac('sha256', config.sessionSecret || 'ayaka-admin-bootstrap').update(String(password)).digest('hex');
}

function defaultEmail(username) {
  const slug = username.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'admin';
  return `${slug}@admin.ayaka-api.local`;
}

async function bootstrap() {
  const username = config.admin.username.trim().replace(/\s+/g, ' ');
  if (!USERNAME_RE.test(username)) {
    console.error('[bootstrap] ADMIN_USERNAME is invalid (3-40 letters, numbers, spaces, _ . -)');
    return null;
  }
  const fp = fingerprint(config.admin.password);
  return transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(7311001)');
    const found = await client.query('SELECT id, role FROM users WHERE LOWER(username) = LOWER($1)', [username]);
    const stored = await client.query(`SELECT setting_value FROM system_settings WHERE setting_key = 'admin_bootstrap_fingerprint'`);
    let id;
    if (!found.rowCount) {
      const email = config.admin.email || defaultEmail(username);
      const emailTaken = await client.query('SELECT id FROM users WHERE email = $1', [email]);
      const hash = await bcrypt.hash(config.admin.password, 12);
      if (emailTaken.rowCount) {
        id = emailTaken.rows[0].id;
        await client.query(`UPDATE users SET username = $1, role = 'admin', password_hash = $2 WHERE id = $3`, [username, hash, id]);
      } else {
        const r = await client.query(
          `INSERT INTO users (name, username, email, password_hash, role, email_verified) VALUES ($1,$1,$2,$3,'admin',TRUE) RETURNING id`,
          [username, email, hash]);
        id = r.rows[0].id;
        await client.query('INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
      }
      console.log(`[bootstrap] administrator account "${username}" created`);
    } else {
      id = found.rows[0].id;
      if (found.rows[0].role !== 'admin') await client.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [id]);
      if (stored.rows[0]?.setting_value !== fp) {
        const hash = await bcrypt.hash(config.admin.password, 12);
        await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, id]);
        console.log(`[bootstrap] administrator password for "${username}" updated from ADMIN_PASSWORD`);
      }
    }
    await client.query(
      `INSERT INTO system_settings (setting_key, setting_value) VALUES ('admin_bootstrap_fingerprint', $1)
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`, [fp]);
    return id;
  });
}
