// Blocks non-admin traffic while maintenance mode is enabled. Admins keep full access.
import { getMaintenance, maintenanceError } from '../services/maintenanceService.js';
import { loadSession } from './auth.js';

// For cookie-authenticated routes (dashboard, keys, registration).
export async function blockDuringMaintenance(req, res, next) {
  try {
    const m = await getMaintenance();
    if (!m.enabled) return next();
    const user = req.user || await loadSession(req);
    if (user?.role === 'admin') return next();
    res.setHeader('Retry-After', '300');
    throw maintenanceError(m);
  } catch (err) { next(err); }
}

// For /api/v1 endpoints — runs after authenticateApi so the caller's role is known.
export async function blockApiDuringMaintenance(req, res, next) {
  try {
    const m = await getMaintenance();
    if (!m.enabled || req.apiAuth?.role === 'admin') return next();
    res.setHeader('Retry-After', '300');
    throw maintenanceError(m);
  } catch (err) { next(err); }
}
