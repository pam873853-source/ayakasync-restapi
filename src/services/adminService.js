// Administrator operations: platform overview and user management (real data only).
import { query } from '../database/pool.js';
import { ApiError } from '../utils/response.js';
import { requireUuid } from '../utils/validators.js';

export async function platformOverview(days = 14) {
  const d = Math.min(Math.max(Number(days) || 14, 1), 90);
  const [totals, series, topUsers, topEndpoints] = await Promise.all([
    query(`SELECT
        (SELECT COUNT(*) FROM users)::int AS users,
        (SELECT COUNT(*) FROM users WHERE role = 'admin')::int AS admins,
        (SELECT COUNT(*) FROM users WHERE created_at >= NOW() - INTERVAL '7 days')::int AS new_users_7d,
        (SELECT COUNT(*) FROM users WHERE github_id IS NOT NULL)::int AS github_users,
        (SELECT COUNT(*) FROM api_keys)::int AS api_keys,
        (SELECT COUNT(*) FROM api_keys WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()))::int AS active_api_keys,
        (SELECT COUNT(*) FROM sessions WHERE expires_at > NOW())::int AS active_sessions,
        (SELECT COUNT(*) FROM api_requests)::int AS requests,
        (SELECT COUNT(*) FROM api_requests WHERE created_at >= date_trunc('day', NOW()))::int AS requests_today,
        (SELECT COUNT(*) FROM api_requests WHERE success)::int AS successful,
        (SELECT COALESCE(ROUND(AVG(response_time)),0) FROM api_requests WHERE created_at >= NOW() - INTERVAL '7 days')::int AS avg_ms_7d,
        (SELECT COUNT(*) FROM endpoints)::int AS endpoints,
        (SELECT COUNT(*) FROM endpoints WHERE status = 'active')::int AS active_endpoints`),
    query(`SELECT to_char(g.day, 'YYYY-MM-DD') AS date,
                  COUNT(r.id)::int AS total, COUNT(r.id) FILTER (WHERE r.success)::int AS success, COUNT(r.id) FILTER (WHERE NOT r.success)::int AS failed
             FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, INTERVAL '1 day') AS g(day)
             LEFT JOIN api_requests r ON r.created_at >= g.day AND r.created_at < g.day + INTERVAL '1 day'
            GROUP BY g.day ORDER BY g.day`, [d]),
    query(`SELECT u.id, u.name, u.username, u.email, COUNT(r.id)::int AS total
             FROM api_requests r JOIN users u ON u.id = r.user_id
            WHERE r.created_at > NOW() - ($1::int * INTERVAL '1 day')
            GROUP BY u.id ORDER BY total DESC LIMIT 5`, [d]),
    query(`SELECT COALESCE(r.endpoint_slug, r.route) AS slug, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE r.success)::int AS success
             FROM api_requests r WHERE r.created_at > NOW() - ($1::int * INTERVAL '1 day')
            GROUP BY 1 ORDER BY total DESC LIMIT 5`, [d])
  ]);
  return { days: d, totals: totals.rows[0], series: series.rows, top_users: topUsers.rows, top_endpoints: topEndpoints.rows };
}

export async function listUsers({ search, page, limit, role }) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(50, Math.max(5, parseInt(limit, 10) || 10));
  const where = []; const values = [];
  if (search) {
    values.push(`%${String(search).slice(0, 80)}%`);
    where.push(`(u.name ILIKE $${values.length} OR u.email ILIKE $${values.length} OR COALESCE(u.username,'') ILIKE $${values.length})`);
  }
  if (role === 'admin' || role === 'user') { values.push(role); where.push(`u.role = $${values.length}`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [count, rows] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total FROM users u ${w}`, values),
    query(`SELECT u.id, u.name, u.username, u.email, u.role, u.avatar_url, u.github_login, u.email_verified, u.created_at,
                  (u.password_hash IS NOT NULL) AS has_password,
                  (SELECT COUNT(*) FROM api_keys k WHERE k.user_id = u.id)::int AS api_keys,
                  (SELECT COUNT(*) FROM api_requests r WHERE r.user_id = u.id)::int AS requests,
                  (SELECT MAX(s.last_activity) FROM sessions s WHERE s.user_id = u.id) AS last_active
             FROM users u ${w} ORDER BY u.created_at DESC LIMIT ${l} OFFSET ${(p - 1) * l}`, values)
  ]);
  const total = count.rows[0].total;
  return { items: rows.rows, pagination: { page: p, limit: l, total, pages: Math.max(1, Math.ceil(total / l)) } };
}

export async function setUserRole(adminId, userId, role) {
  requireUuid(userId, 'user id');
  if (!['admin', 'user'].includes(role)) throw new ApiError(400, 'INVALID_ROLE', 'role must be "admin" or "user"');
  if (userId === adminId && role !== 'admin') throw new ApiError(400, 'CANNOT_DEMOTE_SELF', 'Anda tidak dapat menghapus peran administrator Anda sendiri');
  const r = await query(`UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, username, email, role`, [role, userId]);
  if (!r.rowCount) throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
  return r.rows[0];
}

export async function deleteUser(adminId, userId) {
  requireUuid(userId, 'user id');
  if (userId === adminId) throw new ApiError(400, 'CANNOT_DELETE_SELF', 'Gunakan Pengaturan → Hapus akun untuk menghapus akun Anda sendiri');
  const r = await query('DELETE FROM users WHERE id = $1 RETURNING id', [userId]);
  if (!r.rowCount) throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
  return { deleted: true };
}

export async function revokeUserSessions(userId) {
  requireUuid(userId, 'user id');
  const r = await query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  return { sessions_revoked: r.rowCount };
}
