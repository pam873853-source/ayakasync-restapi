import { Router } from 'express';
import { ENDPOINTS } from '../providers/registry.js';
import { executeEndpoint } from '../controllers/v1Controller.js';
import { health, meta } from '../controllers/systemController.js';
import { authenticateApi } from '../middleware/apiKey.js';
import { notFound } from '../middleware/errorHandler.js';

const r = Router();
r.get('/health', health);
r.get('/meta', meta);
for (const ep of ENDPOINTS) r.get(ep.path, authenticateApi, executeEndpoint(ep));
r.use(notFound);
export default r;
