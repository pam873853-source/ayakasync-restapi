// IP based rate limiters (first line of defence; durable per-key limits live in usageService).
import rateLimit from 'express-rate-limit';
import { errorBody } from '../utils/response.js';

const handler = (code, message) => (req, res) => res.status(429).json(errorBody(req, code, message));

export const globalLimiter = rateLimit({
  windowMs: 60_000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: handler('RATE_LIMIT_EXCEEDED', 'Terlalu banyak request, mohon perlambat')
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60_000, limit: 40, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: handler('TOO_MANY_ATTEMPTS', 'Terlalu banyak percobaan autentikasi. Coba lagi nanti.')
});

export const resetLimiter = rateLimit({
  windowMs: 60 * 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: handler('TOO_MANY_ATTEMPTS', 'Terlalu banyak permintaan reset password. Coba lagi nanti.')
});
