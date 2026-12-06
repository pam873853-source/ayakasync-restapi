import * as admin from '../services/adminService.js';
import { getMaintenance, setMaintenance } from '../services/maintenanceService.js';
import { sendSuccess, ApiError } from '../utils/response.js';

export async function overview(req, res) {
  const [data, maintenance] = await Promise.all([admin.platformOverview(req.query.days), getMaintenance({ fresh: true })]);
  sendSuccess(req, res, { ...data, maintenance });
}
export async function users(req, res) { sendSuccess(req, res, await admin.listUsers(req.query)); }
export async function updateUser(req, res) { sendSuccess(req, res, { user: await admin.setUserRole(req.user.id, req.params.id, req.body?.role) }); }
export async function removeUser(req, res) { sendSuccess(req, res, await admin.deleteUser(req.user.id, req.params.id)); }
export async function revokeSessions(req, res) {
  if (req.params.id === req.user.id) throw new ApiError(400, 'CURRENT_USER', 'Gunakan "Keluar dari semua perangkat" untuk sesi Anda sendiri');
  sendSuccess(req, res, await admin.revokeUserSessions(req.params.id));
}
export async function maintenance(req, res) { sendSuccess(req, res, { maintenance: await getMaintenance({ fresh: true }) }); }
export async function updateMaintenance(req, res) {
  const m = await setMaintenance({ enabled: req.body?.enabled, message: req.body?.message }, req.user);
  console.log(`[admin] maintenance ${m.enabled ? 'ENABLED' : 'disabled'} by ${req.user.id}`);
  sendSuccess(req, res, { maintenance: m });
}
