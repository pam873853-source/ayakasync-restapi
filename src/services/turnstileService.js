// Cloudflare Turnstile (bot protection) — server-side token verification.
// Enabled only when BOTH TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set.
import crypto from 'node:crypto';
import { config } from '../utils/config.js';
import { ApiError } from '../utils/response.js';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function isTurnstileEnabled() {
  return Boolean(config.turnstile.siteKey && config.turnstile.secretKey);
}

export function turnstilePublicConfig() {
  // The site key is public by design (it is embedded in the page); the secret never leaves the server.
  return { enabled: isTurnstileEnabled(), site_key: isTurnstileEnabled() ? config.turnstile.siteKey : null };
}

export async function verifyTurnstile(token, ip, expectedAction) {
  if (!isTurnstileEnabled()) return { skipped: true };
  if (typeof token !== 'string' || !token.trim()) {
    throw new ApiError(400, 'CAPTCHA_REQUIRED', 'Silakan selesaikan verifikasi keamanan');
  }
  if (token.length > 2048) throw new ApiError(400, 'CAPTCHA_FAILED', 'Verifikasi keamanan gagal. Silakan coba lagi');

  const body = new URLSearchParams({
    secret: config.turnstile.secretKey,
    response: token,
    idempotency_key: crypto.randomUUID()
  });
  if (ip) body.set('remoteip', ip);

  let data;
  try {
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(8000)
    });
    data = await res.json();
  } catch {
    throw new ApiError(503, 'CAPTCHA_UNAVAILABLE', 'Layanan verifikasi keamanan tidak dapat dihubungi. Silakan coba lagi');
  }

  if (!data?.success) {
    const codes = Array.isArray(data?.['error-codes']) ? data['error-codes'] : [];
    if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) {
      // Misconfiguration on our side — do not blame the visitor, but do not let the request through either.
      console.error('[turnstile] secret key rejected by Cloudflare:', codes.join(','));
      throw new ApiError(503, 'CAPTCHA_MISCONFIGURED', 'Perlindungan bot salah dikonfigurasi di server ini');
    }
    const expired = codes.includes('timeout-or-duplicate');
    throw new ApiError(403, 'CAPTCHA_FAILED', expired
      ? 'Verifikasi keamanan kedaluwarsa. Silakan ulangi'
      : 'Verifikasi keamanan gagal. Silakan coba lagi');
  }
  if (expectedAction && data.action && data.action !== expectedAction) {
    throw new ApiError(403, 'CAPTCHA_FAILED', 'Verifikasi keamanan gagal. Silakan coba lagi');
  }
  return { success: true, hostname: data.hostname || null };
}
