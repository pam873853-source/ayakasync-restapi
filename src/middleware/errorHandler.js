// Central error handler — never leaks stack traces or secrets.
import { ApiError, errorBody } from '../utils/response.js';

export function notFound(req, res) {
  res.status(404).json(errorBody(req, 'NOT_FOUND', `Rute ${req.method} ${req.path} tidak ditemukan`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof ApiError) return res.status(err.status).json(errorBody(req, err.code, err.message, err.details));
  if (err?.type === 'entity.parse.failed') return res.status(400).json(errorBody(req, 'INVALID_JSON', 'Body request harus berupa JSON yang valid'));
  if (err?.type === 'entity.too.large') return res.status(413).json(errorBody(req, 'PAYLOAD_TOO_LARGE', 'Body request terlalu besar'));
  if (err?.message?.startsWith('CORS')) return res.status(403).json(errorBody(req, 'CORS_FORBIDDEN', 'Origin tidak diizinkan'));
  console.error(`[error] ${req.id} ${req.method} ${req.path}:`, err?.message || err);
  return res.status(500).json(errorBody(req, 'INTERNAL_ERROR', 'Terjadi kesalahan yang tidak terduga'));
}
