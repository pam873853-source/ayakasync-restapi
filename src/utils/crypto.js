// Cryptographic helpers: tokens, API keys, hashing.
import crypto from 'node:crypto';

export const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export const requestId = () => `req_${crypto.randomBytes(12).toString('hex')}`;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

// AYAKASYNC key: ac_live_ + 32 base62 characters generated from crypto.randomBytes (rejection sampling, no modulo bias).
export function generateApiKey() {
  let out = '';
  while (out.length < 32) {
    const buf = crypto.randomBytes(48);
    for (const byte of buf) {
      if (byte < 248) out += ALPHABET[byte % 62];
      if (out.length === 32) break;
    }
  }
  const key = `ac_live_${out}`;
  return { key, prefix: key.slice(0, 12), hash: sha256(key) };
}

export const isApiKeyFormat = (v) => typeof v === 'string' && /^ac_live_[A-Za-z0-9]{32}$/.test(v);

export function timingSafeEqualHex(a, b) {
  const ba = Buffer.from(String(a), 'hex');
  const bb = Buffer.from(String(b), 'hex');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
