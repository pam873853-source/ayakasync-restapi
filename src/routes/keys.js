import { Router } from 'express';
import * as c from '../controllers/keyController.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler as h } from '../utils/response.js';

const r = Router();
r.use(requireAuth);
r.get('/', h(c.list));
r.post('/', h(c.create));
r.patch('/:id', h(c.update));
r.post('/:id/revoke', h(c.revoke));
r.delete('/:id', h(c.remove));
export default r;
