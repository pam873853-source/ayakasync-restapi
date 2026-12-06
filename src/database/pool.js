// Neon PostgreSQL connection (pg Pool, serverless-friendly sizing).
import pg from 'pg';
import config from '../utils/config.js';
import { ApiError } from '../utils/response.js';

const { Pool } = pg;

// Keep a single pool per runtime instance (reused across warm serverless invocations).
const globalKey = Symbol.for('ayaka.pg.pool');

function buildSsl() {
  if (config.databaseSsl === 'disable') return false;
  // Neon uses publicly trusted certificates -> full verification.
  return { rejectUnauthorized: config.databaseSsl !== 'no-verify' };
}

export function getPool() {
  if (!config.databaseUrl) throw new ApiError(503, 'DATABASE_NOT_CONFIGURED', 'DATABASE_URL is not configured on the server');
  if (!globalThis[globalKey]) {
    const pool = new Pool({
      connectionString: config.databaseUrl.replace(/([?&])sslmode=[^&]*/g, '$1').replace(/[?&]$/, ''),
      ssl: buildSsl(),
      max: Number(process.env.DATABASE_POOL_MAX) || (config.isVercel ? 3 : 10),
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 8000
    });
    pool.on('error', (err) => console.error('[db] idle client error:', err.message));
    globalThis[globalKey] = pool;
  }
  return globalThis[globalKey];
}

export async function query(text, params = []) {
  try {
    return await getPool().query(text, params);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', '57P01', '08006', '08001'].includes(err.code) || /timeout|connect/i.test(err.message)) {
      console.error('[db] connection failure:', err.message);
      throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'The database is currently unavailable');
    }
    throw err;
  }
}

// Runs fn(client) inside BEGIN/COMMIT, rolling back on error.
export async function transaction(fn) {
  const client = await getPool().connect().catch((err) => {
    console.error('[db] connect failure:', err.message);
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'The database is currently unavailable');
  });
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Real connectivity probe used by health/status pages.
export async function checkDatabase() {
  const started = Date.now();
  if (!config.databaseUrl) return { connected: false, status: 'NOT_CONFIGURED', latency_ms: null, error: 'DATABASE_URL is not configured' };
  try {
    const r = await getPool().query('SELECT NOW() AS now, version() AS version, current_database() AS db');
    const version = String(r.rows[0].version).split(' ').slice(0, 2).join(' ');
    return { connected: true, status: 'ONLINE', latency_ms: Date.now() - started, server_time: r.rows[0].now, version, database: r.rows[0].db };
  } catch (err) {
    return { connected: false, status: 'OFFLINE', latency_ms: Date.now() - started, error: 'Connection failed' };
  }
}
