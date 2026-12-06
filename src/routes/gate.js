// POST /api/gate/verify — exchanges a Cloudflare Turnstile token for the signed
// "human verified" cookie that unlocks the website pages.
import { Router } from 'express';
import { authLimiter } from '../middleware/rateLimit.js';
import { verifyTurnstile } from '../services/turnstileService.js';
import { asyncHandler as h, sendSuccess } from '../utils/response.js';
import { config } from '../utils/config.js';
import { GATE_COOKIE, GATE_TTL_SECONDS, createGateValue, isGateEnabled, isValidGateValue, safeNextPath } from '../utils/humanGate.js';

const r = Router();

r.get('/status', (req, res) => {
  sendSuccess(req, res, { enabled: isGateEnabled(), verified: !isGateEnabled() || isValidGateValue(req.cookies?.[GATE_COOKIE]) });
});

r.post('/verify', authLimiter, h(async (req, res) => {
  const next = safeNextPath(req.body?.next);
  if (!isGateEnabled()) return sendSuccess(req, res, { verified: true, next });
  await verifyTurnstile(req.body?.turnstile_token, req.ip, 'gate');
  res.cookie(GATE_COOKIE, createGateValue(), {
    httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/', maxAge: GATE_TTL_SECONDS * 1000
  });
  sendSuccess(req, res, { verified: true, next, expires_in: GATE_TTL_SECONDS });
}));

export default r;
