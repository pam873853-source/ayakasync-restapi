import { Router } from 'express';
import * as c from '../controllers/endpointController.js';
import { publicStats } from '../controllers/systemController.js';
import { asyncHandler as h } from '../utils/response.js';

const r = Router();
r.get('/endpoints', h(c.list));
r.get('/endpoints/:slug', h(c.detail));
r.get('/stats', h(publicStats));
export default r;
