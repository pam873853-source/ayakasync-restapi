// Consistent AYAKA API response envelope.
import config from './config.js';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendSuccess(req, res, data = {}, status = 200, extraMeta = {}) {
  const meta = { request_id: req.id, ...extraMeta };
  if (req.startTime) meta.response_time = Date.now() - req.startTime;
  return res.status(status).json({ success: true, service: config.serviceName, data, meta });
}

export function errorBody(req, code, message, details) {
  const body = { success: false, service: config.serviceName, error: { code, message }, meta: { request_id: req.id } };
  if (details) body.error.details = details;
  return body;
}

export function sendError(req, res, status, code, message, details) {
  return res.status(status).json(errorBody(req, code, message, details));
}

// Express async wrapper
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
