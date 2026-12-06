// AYAKASYNC API keys. Plaintext keys are returned once and never persisted — only SHA-256 hashes.
import { query, transaction } from '../database/pool.js';
import { ApiError } from '../utils/response.js';
import { generateApiKey, sha256, isApiKeyFormat } from '../utils/crypto.js';
import { validateKeyName, requireUuid } from '../utils/validators.js';
import config from '../utils/config.js';

const COLUMNS = `id, name, key_prefix, status, total_requests, last_used_at, created_at, expires_at, revoked_at`;

function present(k) {
  const expired = k.expires_at && new Date(k.expires_at) < new Date();
  return { ...k, total_requests: Number(k.total_requests), masked_key: `${k.key_prefix}${'•'.repeat(12)}`, expired: Boolean(expired) };
}

export async function listKeys(userId) {
  const r = await query(`SELECT ${COLUMNS} FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC`, [userId]);
  return r.rows.map(present);
}

export async function createKey(userId, { name, expires_in_days }) {
  const cleanName = validateKeyName(name);
  let expiresAt = null;
  if (expires_in_days !== undefined && expires_in_days !== null && expires_in_days !== '') {
    const days = Number(expires_in_days);
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw new ApiError(400, 'INVALID_EXPIRY', 'expires_in_days harus bilangan bulat antara 1 dan 3650');
    expiresAt = new Date(Date.now() + days * 86400000);
  }
  const { key, prefix, hash } = generateApiKey();
  const row = await transaction(async (client) => {
    // lock the user row so concurrent requests cannot exceed the key limit
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const c = await client.query(`SELECT COUNT(*) FROM api_keys WHERE user_id = $1 AND status <> 'revoked'`, [userId]);
    if (Number(c.rows[0].count) >= config.maxKeysPerUser) throw new ApiError(403, 'KEY_LIMIT_REACHED', `Anda maksimal dapat memiliki ${config.maxKeysPerUser} API key aktif atau nonaktif`);
    const r = await client.query(
      `INSERT INTO api_keys (user_id, name, key_prefix, key_hash, expires_at) VALUES ($1,$2,$3,$4,$5) RETURNING ${COLUMNS}`,
      [userId, cleanName, prefix, hash, expiresAt]);
    return r.rows[0];
  });
  return { ...present(row), key };
}

async function ownedKey(userId, id) {
  requireUuid(id, 'API key id');
  const r = await query(`SELECT ${COLUMNS} FROM api_keys WHERE id = $1 AND user_id = $2`, [id, userId]);
  if (!r.rowCount) throw new ApiError(404, 'KEY_NOT_FOUND', 'API key tidak ditemukan');
  return r.rows[0];
}

export async function updateKey(userId, id, { name, status }) {
  const k = await ownedKey(userId, id);
  const fields = []; const values = [];
  if (name !== undefined) { values.push(validateKeyName(name)); fields.push(`name = $${values.length}`); }
  if (status !== undefined) {
    if (!['active', 'inactive'].includes(status)) throw new ApiError(400, 'INVALID_STATUS', 'status harus active atau inactive');
    if (k.status === 'revoked') throw new ApiError(403, 'KEY_REVOKED', 'Key yang sudah dicabut tidak dapat diaktifkan kembali');
    values.push(status); fields.push(`status = $${values.length}`);
  }
  if (!fields.length) throw new ApiError(400, 'NOTHING_TO_UPDATE', 'Tidak ada data yang dikirim');
  values.push(id, userId);
  const r = await query(`UPDATE api_keys SET ${fields.join(', ')} WHERE id = $${values.length - 1} AND user_id = $${values.length} RETURNING ${COLUMNS}`, values);
  return present(r.rows[0]);
}

export async function revokeKey(userId, id) {
  const k = await ownedKey(userId, id);
  if (k.status === 'revoked') throw new ApiError(400, 'KEY_REVOKED', 'API key ini sudah dicabut');
  const r = await query(`UPDATE api_keys SET status = 'revoked', revoked_at = NOW() WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`, [id, userId]);
  return present(r.rows[0]);
}

export async function deleteKey(userId, id) {
  await ownedKey(userId, id);
  await query('DELETE FROM api_keys WHERE id = $1 AND user_id = $2', [id, userId]);
  return { deleted: true, id };
}

// Used by the API key middleware.
export async function verifyKey(plain) {
  if (!isApiKeyFormat(plain)) return { error: 'INVALID_API_KEY' };
  const r = await query(
    `SELECT k.id, k.user_id, k.status, k.expires_at, u.role FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash = $1`,
    [sha256(plain)]);
  const k = r.rows[0];
  if (!k) return { error: 'INVALID_API_KEY' };
  if (k.status === 'revoked') return { error: 'API_KEY_REVOKED' };
  if (k.status !== 'active') return { error: 'API_KEY_INACTIVE' };
  if (k.expires_at && new Date(k.expires_at) < new Date()) return { error: 'API_KEY_EXPIRED' };
  return { key: k };
}
