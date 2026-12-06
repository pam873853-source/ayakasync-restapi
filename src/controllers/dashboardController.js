import * as usage from '../services/usageService.js';
import * as settings from '../services/settingsService.js';
import { checkDatabase } from '../database/pool.js';
import { sendSuccess } from '../utils/response.js';
import { getEnvironmentName } from '../utils/baseUrl.js';
import config from '../utils/config.js';

export async function overview(req, res) {
  const [stats, db] = await Promise.all([usage.getOverview(req.user.id), checkDatabase()]);
  sendSuccess(req, res, {
    ...stats,
    server: { status: 'ONLINE', version: config.version, environment: getEnvironmentName(), uptime_seconds: Math.round(process.uptime()), runtime: `Node.js ${process.version}`, checked_at: new Date().toISOString() },
    database: { status: db.status, connected: db.connected, latency_ms: db.latency_ms, checked_at: new Date().toISOString() }
  });
}
export async function statistics(req, res) { sendSuccess(req, res, await usage.getStatistics(req.user.id, req.query.days)); }
export async function usageStats(req, res) { sendSuccess(req, res, await usage.getUsage(req.user.id, req.query.days)); }
export async function logs(req, res) { sendSuccess(req, res, await usage.getLogs(req.user.id, req.query)); }
export async function logDetail(req, res) { sendSuccess(req, res, { log: await usage.getLogDetail(req.user.id, req.params.id) }); }
export async function getSettings(req, res) { sendSuccess(req, res, { settings: await settings.getSettings(req.user.id) }); }
export async function updateSettings(req, res) { sendSuccess(req, res, { settings: await settings.updateSettings(req.user.id, req.body || {}) }); }
