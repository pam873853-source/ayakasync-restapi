// Assigns a unique request id and start time to every request.
import { requestId as makeId } from '../utils/crypto.js';

export function requestId(req, res, next) {
  req.id = makeId();
  req.startTime = Date.now();
  res.setHeader('X-Request-Id', req.id);
  next();
}
