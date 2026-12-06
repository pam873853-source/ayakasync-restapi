// Request logging, rate limiting and analytics — all backed by Neon PostgreSQL.
import { query, transaction } from '../database/pool.js';
import { ApiError } from '../utils/response.js';
import { isUuid } from '../utils/validators.js';

// Records one API request atomically: log row + daily aggregate + key counters.
export async function logRequest(entry) {
  const {
    requestId, userId, apiKeyId, endpointId, endpointSlug, route, method, source, statusCode, success, responseTime, errorCode, targetHost
  } = entry;
  await transaction(async (client) => {
    await client.query(
      `INSERT INTO api_requests (request_id, user_id, api_key_id, endpoint_id, endpoint_slug, route, method, source, status_code, success, response_time, error_code, target_host)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [requestId, userId || null, apiKeyId || null, endpointId || null, endpointSlug || null, String(route).slice(0, 200), method, source,
        statusCode, success, Math.max(0, Math.round(responseTime)), errorCode || null, targetHost ? String(targetHost).slice(0, 255) : null]
    );
    if (userId && endpointId) {
      await client.query(
        `INSERT INTO api_usage_daily (user_id, endpoint_id, request_date, total_requests, successful_requests, failed_requests)
         VALUES ($1,$2,CURRENT_DATE,1,$3,$4)
         ON CONFLICT (user_id, endpoint_id, request_date) DO UPDATE SET
           total_requests = api_usage_daily.total_requests + 1,
           successful_requests = api_usage_daily.successful_requests + EXCLUDED.successful_requests,
           failed_requests = api_usage_daily.failed_requests + EXCLUDED.failed_requests`,
        [userId, endpointId, success ? 1 : 0, success ? 0 : 1]
      );
    }
    if (apiKeyId) {
      await client.query('UPDATE api_keys SET last_used_at = NOW(), total_requests = total_requests + 1 WHERE id = $1', [apiKeyId]);
    }
  });
}

// Durable per-key (or per-user for playground) rate limit using the request log.
export async function assertRateLimit({ apiKeyId, userId, limit }) {
  const r = apiKeyId
    ? await query(`SELECT COUNT(*) FROM api_requests WHERE api_key_id = $1 AND created_at > NOW() - INTERVAL '60 seconds'`, [apiKeyId])
    : await query(`SELECT COUNT(*) FROM api_requests WHERE user_id = $1 AND source = 'playground' AND created_at > NOW() - INTERVAL '60 seconds'`, [userId]);
  const used = Number(r.rows[0].count);
  if (used >= limit) throw new ApiError(429, 'RATE_LIMIT_EXCEEDED', `Rate limit of ${limit} requests per minute exceeded`);
  return { limit, remaining: Math.max(0, limit - used - 1) };
}

export async function getOverview(userId) {
  const [totals, keys, recent, endpoints, today] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE success)::int AS ok, COUNT(*) FILTER (WHERE NOT success)::int AS failed,
                  COALESCE(ROUND(AVG(response_time)),0)::int AS avg_ms
             FROM api_requests WHERE user_id = $1`, [userId]),
    query(`SELECT COUNT(*) FILTER (WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()))::int AS active, COUNT(*)::int AS total
             FROM api_keys WHERE user_id = $1`, [userId]),
    query(`SELECT r.request_id, r.endpoint_slug, r.route, r.method, r.status_code, r.success, r.response_time, r.error_code, r.source, r.created_at, k.name AS key_name
             FROM api_requests r LEFT JOIN api_keys k ON k.id = r.api_key_id
            WHERE r.user_id = $1 ORDER BY r.created_at DESC LIMIT 8`, [userId]),
    query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'active')::int AS active FROM endpoints`),
    query(`SELECT COUNT(*)::int AS total FROM api_requests WHERE user_id = $1 AND created_at >= date_trunc('day', NOW())`, [userId])
  ]);
  return {
    total_requests: totals.rows[0].total,
    successful_requests: totals.rows[0].ok,
    failed_requests: totals.rows[0].failed,
    average_response_time: totals.rows[0].avg_ms,
    requests_today: today.rows[0].total,
    active_api_keys: keys.rows[0].active,
    total_api_keys: keys.rows[0].total,
    total_endpoints: endpoints.rows[0].total,
    active_endpoints: endpoints.rows[0].active,
    recent_requests: recent.rows
  };
}

export async function getUsage(userId, days = 14) {
  const d = Math.min(Math.max(Number(days) || 14, 1), 90);
  const [series, byEndpoint, totals] = await Promise.all([
    query(`SELECT to_char(g.day, 'YYYY-MM-DD') AS date,
                  COALESCE(SUM(u.total_requests),0)::int AS total,
                  COALESCE(SUM(u.successful_requests),0)::int AS success,
                  COALESCE(SUM(u.failed_requests),0)::int AS failed
             FROM generate_series(CURRENT_DATE - ($2::int - 1), CURRENT_DATE, INTERVAL '1 day') AS g(day)
             LEFT JOIN api_usage_daily u ON u.request_date = g.day::date AND u.user_id = $1
            GROUP BY g.day ORDER BY g.day`, [userId, d]),
    query(`SELECT e.slug, e.name, e.category, SUM(u.total_requests)::int AS total,
                  SUM(u.successful_requests)::int AS success, SUM(u.failed_requests)::int AS failed
             FROM api_usage_daily u JOIN endpoints e ON e.id = u.endpoint_id
            WHERE u.user_id = $1 AND u.request_date > CURRENT_DATE - $2::int
            GROUP BY e.slug, e.name, e.category ORDER BY total DESC LIMIT 20`, [userId, d]),
    query(`SELECT COALESCE(SUM(total_requests),0)::int AS total, COALESCE(SUM(successful_requests),0)::int AS success,
                  COALESCE(SUM(failed_requests),0)::int AS failed
             FROM api_usage_daily WHERE user_id = $1 AND request_date > CURRENT_DATE - $2::int`, [userId, d])
  ]);
  return { days: d, totals: totals.rows[0], series: series.rows, by_endpoint: byEndpoint.rows };
}

export async function getLogs(userId, q) {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const limit = Math.min(100, Math.max(5, parseInt(q.limit, 10) || 20));
  const where = ['r.user_id = $1'];
  const values = [userId];
  const add = (sql, v) => { values.push(v); where.push(sql.replace('?', `$${values.length}`)); };

  if (q.search) add(`(r.request_id ILIKE ? OR r.route ILIKE $${values.length + 1} OR COALESCE(r.error_code,'') ILIKE $${values.length + 1})`, `%${String(q.search).slice(0, 80)}%`);
  if (q.endpoint) add('r.endpoint_slug = ?', String(q.endpoint).slice(0, 80));
  if (q.status === 'success') where.push('r.success = TRUE');
  if (q.status === 'failed') where.push('r.success = FALSE');
  if (q.status && /^\d{3}$/.test(q.status)) add('r.status_code = ?', Number(q.status));
  if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) add('r.created_at >= ?::date', q.from);
  if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) add(`r.created_at < (?::date + INTERVAL '1 day')`, q.to);
  if (q.api_key_id && isUuid(q.api_key_id)) add('r.api_key_id = ?', q.api_key_id);

  const whereSql = where.join(' AND ');
  const [count, rows] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total FROM api_requests r WHERE ${whereSql}`, values),
    query(`SELECT r.id, r.request_id, r.endpoint_slug, r.route, r.method, r.source, r.status_code, r.success, r.response_time, r.error_code, r.created_at,
                  k.name AS key_name, k.key_prefix
             FROM api_requests r LEFT JOIN api_keys k ON k.id = r.api_key_id
            WHERE ${whereSql} ORDER BY r.created_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, values)
  ]);
  const total = count.rows[0].total;
  return { items: rows.rows, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

export async function getLogDetail(userId, id) {
  if (!isUuid(id)) throw new ApiError(400, 'INVALID_ID', 'Invalid log id');
  const r = await query(
    `SELECT r.id, r.request_id, r.endpoint_slug, r.route, r.method, r.source, r.status_code, r.success, r.response_time, r.error_code, r.target_host, r.created_at,
            k.name AS key_name, k.key_prefix, e.name AS endpoint_name, e.category
       FROM api_requests r LEFT JOIN api_keys k ON k.id = r.api_key_id LEFT JOIN endpoints e ON e.id = r.endpoint_id
      WHERE r.id = $1 AND r.user_id = $2`, [id, userId]);
  if (!r.rowCount) throw new ApiError(404, 'LOG_NOT_FOUND', 'Log entry not found');
  return r.rows[0];
}

export async function getPlatformStats() {
  const r = await query(`SELECT
      (SELECT COUNT(*) FROM users)::int AS total_users,
      (SELECT COUNT(*) FROM api_keys)::int AS total_api_keys,
      (SELECT COUNT(*) FROM api_keys WHERE status = 'active')::int AS active_api_keys,
      (SELECT COUNT(*) FROM api_requests)::int AS total_api_requests,
      (SELECT COUNT(*) FROM endpoints)::int AS total_endpoints,
      (SELECT COUNT(*) FROM endpoints WHERE status = 'active')::int AS active_endpoints,
      (SELECT COALESCE(ROUND(AVG(response_time)),0) FROM (SELECT response_time FROM api_requests ORDER BY created_at DESC LIMIT 1000) t)::int AS avg_response_time`);
  return r.rows[0];
}
