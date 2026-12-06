// Platform maintenance mode, stored in system_settings so it is shared by every serverless instance.
import { query } from '../database/pool.js';
import { ApiError } from '../utils/response.js';

const CACHE_MS = 5000;
let cache = null;
let cacheAt = 0;
let generation = 0; // bumped on every write so in-flight stale reads never overwrite the cache

async function readSetting(key) {
  const r = await query('SELECT setting_value, updated_at FROM system_settings WHERE setting_key = $1', [key]);
  return r.rows[0] || null;
}

async function writeSetting(key, value) {
  await query(
    `INSERT INTO system_settings (setting_key, setting_value) VALUES ($1,$2)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`, [key, String(value)]);
}

export async function getMaintenance({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cacheAt < CACHE_MS) return cache;
  const gen = generation;
  const [mode, message, by] = await Promise.all([
    readSetting('maintenance_mode'), readSetting('maintenance_message'), readSetting('maintenance_updated_by')
  ]);
  const value = {
    enabled: mode?.setting_value === 'true',
    message: (!message?.setting_value || /^AYAKA API is undergoing scheduled maintenance/.test(message.setting_value)) ? 'AYAKA API sedang menjalani pemeliharaan terjadwal. Silakan coba lagi sebentar lagi.' : message.setting_value,
    updated_at: mode?.updated_at || null,
    updated_by: by?.setting_value || null
  };
  if (gen === generation) { cache = value; cacheAt = Date.now(); }
  return value;
}

export async function setMaintenance({ enabled, message }, admin) {
  if (typeof enabled !== 'boolean') throw new ApiError(400, 'INVALID_MAINTENANCE', 'enabled harus bernilai true atau false');
  if (message !== undefined && message !== null) {
    const m = String(message).trim();
    if (m.length < 3 || m.length > 300) throw new ApiError(400, 'INVALID_MAINTENANCE_MESSAGE', 'Pesan pemeliharaan harus 3-300 karakter');
    if (/[<>]/.test(m)) throw new ApiError(400, 'INVALID_MAINTENANCE_MESSAGE', 'Pesan pemeliharaan berisi karakter yang tidak valid');
    await writeSetting('maintenance_message', m);
  }
  await writeSetting('maintenance_mode', enabled ? 'true' : 'false');
  await writeSetting('maintenance_updated_by', admin?.username || admin?.name || admin?.email || 'admin');
  generation++;
  cache = null;
  return getMaintenance({ fresh: true });
}

export function maintenanceError(m) {
  return new ApiError(503, 'MAINTENANCE_MODE', m.message);
}
