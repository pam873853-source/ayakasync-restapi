// Central error handler — never leaks stack traces or secrets.
import { ApiError, errorBody } from '../utils/response.js';

export function notFound(req, res) {
  res.status(404).json(errorBody(req, 'NOT_FOUND', `Route ${req.method} ${req.path} not found`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof ApiError) return res.status(err.status).json(errorBody(req, err.code, err.message, err.details));
  if (err?.type === 'entity.parse.failed') return res.status(400).json(errorBody(req, 'INVALID_JSON', 'Request body must be valid JSON'));
  if (err?.type === 'entity.too.large') return res.status(413).json(errorBody(req, 'PAYLOAD_TOO_LARGE', 'Request body is too large'));
  if (err?.message?.startsWith('CORS')) return res.status(403).json(errorBody(req, 'CORS_FORBIDDEN', 'Origin not allowed'));
  console.error(`[error] ${req.id} ${req.method} ${req.path}:`, err?.message || err);
  return res.status(500).json(errorBody(req, 'INTERNAL_ERROR', 'An unexpected error occurred'));
}
