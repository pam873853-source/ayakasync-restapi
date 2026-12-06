// Per-user preferences stored in user_settings.
import { query } from '../database/pool.js';
import { ApiError } from '../utils/response.js';
import { isValidTimezone } from '../utils/validators.js';

const COLS = 'theme, timezone, notification_enabled, default_key_expiry_days, updated_at';

export async function getSettings(userId) {
  const r = await query(`INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id RETURNING ${COLS}`, [userId]);
  return r.rows[0];
}

export async function updateSettings(userId, body) {
  await getSettings(userId);
  const fields = []; const values = [];
  if (body.theme !== undefined) {
    if (!['system', 'dark', 'light'].includes(body.theme)) throw new ApiError(400, 'INVALID_THEME', 'theme harus system, dark, atau light');
    values.push(body.theme); fields.push(`theme = $${values.length}`);
  }
  if (body.timezone !== undefined) {
    if (typeof body.timezone !== 'string' || body.timezone.length > 64 || !isValidTimezone(body.timezone)) throw new ApiError(400, 'INVALID_TIMEZONE', 'Zona waktu tidak dikenal');
    values.push(body.timezone); fields.push(`timezone = $${values.length}`);
  }
  if (body.notification_enabled !== undefined) {
    values.push(Boolean(body.notification_enabled)); fields.push(`notification_enabled = $${values.length}`);
  }
  if (body.default_key_expiry_days !== undefined) {
    const v = body.default_key_expiry_days === null || body.default_key_expiry_days === '' ? null : Number(body.default_key_expiry_days);
    if (v !== null && (!Number.isInteger(v) || v < 1 || v > 3650)) throw new ApiError(400, 'INVALID_EXPIRY', 'default_key_expiry_days harus 1-3650 atau kosong');
    values.push(v); fields.push(`default_key_expiry_days = $${values.length}`);
  }
  if (!fields.length) throw new ApiError(400, 'NOTHING_TO_UPDATE', 'Tidak ada pengaturan yang dikirim');
  values.push(userId);
  const r = await query(`UPDATE user_settings SET ${fields.join(', ')} WHERE user_id = $${values.length} RETURNING ${COLS}`, values);
  return r.rows[0];
}
