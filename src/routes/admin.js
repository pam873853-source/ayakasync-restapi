import { Router } from 'express';
import * as c from '../controllers/adminController.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { asyncHandler as h } from '../utils/response.js';

const r = Router();
r.use(requireAuth, requireAdmin);
r.get('/overview', h(c.overview));
r.get('/users', h(c.users));
r.patch('/users/:id', h(c.updateUser));
r.delete('/users/:id', h(c.removeUser));
r.post('/users/:id/revoke-sessions', h(c.revokeSessions));
r.get('/maintenance', h(c.maintenance));
r.put('/maintenance', h(c.updateMaintenance));
export default r;
