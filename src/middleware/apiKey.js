// AYAKASYNC API key middleware for /api/v1/* endpoints.
// Accepts "Authorization: Bearer <key>" or "X-API-Key: <key>".
// Logged-in dashboard users may use the Playground with their session (header X-Ayaka-Playground: 1).
import { verifyKey } from '../services/apiKeyService.js';
import { loadSession } from './auth.js';
import { ApiError } from '../utils/response.js';

const MESSAGES = {
  INVALID_API_KEY: 'The API key is invalid',
  API_KEY_REVOKED: 'The API key has been revoked',
  API_KEY_INACTIVE: 'The API key is inactive',
  API_KEY_EXPIRED: 'The API key has expired'
};

export function extractApiKey(req) {
  const auth = req.get('authorization') || '';
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  const x = req.get('x-api-key');
  return x ? x.trim() : null;
}

export async function authenticateApi(req, res, next) {
  try {
    if (req.query.api_key || req.query.apikey || req.query.key) {
      throw new ApiError(400, 'API_KEY_IN_URL', 'Never send API keys in the URL. Use the Authorization or X-API-Key header.');
    }
    const plain = extractApiKey(req);
    if (plain) {
      const { key, error } = await verifyKey(plain);
      if (error) throw new ApiError(error === 'INVALID_API_KEY' ? 401 : 403, error, MESSAGES[error]);
      req.apiAuth = { source: 'api_key', userId: key.user_id, apiKeyId: key.id, role: key.role };
      return next();
    }
    if (req.get('x-ayaka-playground') === '1') {
      const user = await loadSession(req);
      if (user) {
        req.apiAuth = { source: 'playground', userId: user.id, apiKeyId: null, role: user.role };
        return next();
      }
    }
    throw new ApiError(401, 'MISSING_API_KEY', 'An API key is required. Send it as "Authorization: Bearer YOUR_API_KEY" or "X-API-Key".');
  } catch (err) { next(err); }
}
