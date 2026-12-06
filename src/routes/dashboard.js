import { Router } from 'express';
import * as c from '../controllers/dashboardController.js';
import { databaseStatus } from '../controllers/systemController.js';
import { requireAuth } from '../middleware/auth.js';
import { blockDuringMaintenance } from '../middleware/maintenance.js';
import { asyncHandler as h } from '../utils/response.js';

const r = Router();
r.use(requireAuth, blockDuringMaintenance);
r.get('/overview', h(c.overview));
r.get('/usage', h(c.usageStats));
r.get('/statistics', h(c.statistics));
r.get('/logs', h(c.logs));
r.get('/logs/:id', h(c.logDetail));
r.get('/settings', h(c.getSettings));
r.patch('/settings', h(c.updateSettings));
r.get('/database', h(databaseStatus));
export default r;
