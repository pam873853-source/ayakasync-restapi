// Requires a valid Cloudflare Turnstile token (body.turnstile_token or the
// cf-turnstile-response field) on sensitive public forms. No-op when not configured.
import { verifyTurnstile } from '../services/turnstileService.js';

export function requireTurnstile(action) {
  return async (req, res, next) => {
    try {
      const token = req.body?.turnstile_token ?? req.body?.['cf-turnstile-response'];
      await verifyTurnstile(token, req.ip, action);
      if (req.body) { delete req.body.turnstile_token; delete req.body['cf-turnstile-response']; }
      next();
    } catch (err) { next(err); }
  };
}
