import { Router } from 'express';
import { asyncHandler as h } from '../utils/response.js';
import { ENDPOINTS } from '../providers/registry.js';
import { executeEndpoint } from '../controllers/v1Controller.js';
import { health, meta } from '../controllers/systemController.js';
import { authenticateApi } from '../middleware/apiKey.js';
import { notFound } from '../middleware/errorHandler.js';
import { blockApiDuringMaintenance } from '../middleware/maintenance.js';

const r = Router();
r.get('/health', health);
r.get('/meta', h(meta));
for (const ep of ENDPOINTS) r.get(ep.path, authenticateApi, blockApiDuringMaintenance, executeEndpoint(ep));
r.use(notFound);
export default r;
