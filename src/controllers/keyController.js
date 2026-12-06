import * as keys from '../services/apiKeyService.js';
import { sendSuccess } from '../utils/response.js';

export async function list(req, res) { sendSuccess(req, res, { keys: await keys.listKeys(req.user.id) }); }
export async function create(req, res) {
  const key = await keys.createKey(req.user.id, req.body || {});
  res.setHeader('Cache-Control', 'no-store');
  sendSuccess(req, res, { key, notice: 'Salin API key ini sekarang. Key tidak akan ditampilkan lagi.' }, 201);
}
export async function update(req, res) { sendSuccess(req, res, { key: await keys.updateKey(req.user.id, req.params.id, req.body || {}) }); }
export async function revoke(req, res) { sendSuccess(req, res, { key: await keys.revokeKey(req.user.id, req.params.id) }); }
export async function remove(req, res) { sendSuccess(req, res, await keys.deleteKey(req.user.id, req.params.id)); }
