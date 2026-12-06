import { checkDatabase } from '../database/pool.js';
import { getPlatformStats } from '../services/usageService.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { getBaseUrl, getEnvironmentName } from '../utils/baseUrl.js';
import config from '../utils/config.js';
import { getMaintenance } from '../services/maintenanceService.js';
import { isGithubConfigured } from '../services/githubService.js';

export function health(req, res) {
  res.json({ success: true, message: 'AYAKA API is online', service: config.serviceName, version: config.version, environment: getEnvironmentName() });
}

export async function meta(req, res) {
  const m = await getMaintenance().catch(() => ({ enabled: false, message: null }));
  sendSuccess(req, res, {
    maintenance: { enabled: m.enabled, message: m.enabled ? m.message : null },
    github_login: isGithubConfigured(),
    service: config.serviceName, key_system: config.keySystem, version: config.version, environment: getEnvironmentName(),
    base_url: getBaseUrl(), api_base: `${getBaseUrl()}/api/v1`, rate_limit_per_minute: config.rateLimitPerMinute, max_keys_per_user: config.maxKeysPerUser,
    auth_headers: ['Authorization: Bearer YOUR_API_KEY', 'X-API-Key: YOUR_API_KEY']
  });
}

export async function publicStats(req, res) {
  const db = await checkDatabase();
  if (!db.connected) return sendError(req, res, 503, 'DATABASE_UNAVAILABLE', 'Statistics are unavailable because the database is offline');
  const s = await getPlatformStats();
  sendSuccess(req, res, { total_users: s.total_users, total_api_keys: s.total_api_keys, total_api_requests: s.total_api_requests, total_endpoints: s.total_endpoints, active_endpoints: s.active_endpoints, avg_response_time: s.avg_response_time });
}

export async function databaseStatus(req, res) {
  const db = await checkDatabase();
  const checkedAt = new Date().toISOString();
  let counts = null;
  if (db.connected) counts = await getPlatformStats().catch(() => null);
  sendSuccess(req, res, {
    provider: 'Neon Serverless PostgreSQL',
    connection: db.connected ? 'CONNECTED' : 'DISCONNECTED',
    status: db.status, latency_ms: db.latency_ms, server_version: db.version || null, database_name: db.database || null,
    ssl: config.databaseSsl !== 'disable', last_check: checkedAt, error: db.connected ? null : db.error,
    totals: counts ? { users: counts.total_users, api_keys: counts.total_api_keys, active_api_keys: counts.active_api_keys, api_requests: counts.total_api_requests, endpoints: counts.total_endpoints } : null
  });
}
