// Centralised, validated configuration. Secrets are read from environment variables only.
import 'dotenv/config';

const env = process.env;
const nodeEnv = env.NODE_ENV || (env.VERCEL ? 'production' : 'development');

export const config = {
  serviceName: 'AYAKA API',
  keySystem: 'AYAKASYNC',
  version: '1.0.0',
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isVercel: Boolean(env.VERCEL),
  vercelEnv: env.VERCEL_ENV || null,
  port: Number(env.PORT) || 3000,
  databaseUrl: env.DATABASE_URL || '',
  databaseSsl: (env.DATABASE_SSL || 'require').toLowerCase(),
  sessionSecret: env.SESSION_SECRET || '',
  jwtSecret: env.JWT_SECRET || '',
  encryptionSecret: env.ENCRYPTION_SECRET || '',
  sessionTtlDays: Number(env.SESSION_TTL_DAYS) || 7,
  corsOrigins: (env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  rateLimitPerMinute: Number(env.API_RATE_LIMIT_PER_MINUTE) || 60,
  maxKeysPerUser: Number(env.MAX_KEYS_PER_USER) || 10,
  providerTimeoutMs: Number(env.PROVIDER_TIMEOUT_MS) || 15000,
  maxResponseBytes: Number(env.PROVIDER_MAX_BYTES) || 5 * 1024 * 1024,
  admin: {
    username: (env.ADMIN_USERNAME || '').trim(),
    password: env.ADMIN_PASSWORD || '',
    email: (env.ADMIN_EMAIL || '').trim().toLowerCase()
  },
  turnstile: {
    siteKey: env.TURNSTILE_SITE_KEY || env.CLOUDFLARE_SITE_KEY || '',
    secretKey: env.TURNSTILE_SECRET_KEY || env.CLOUDFLARE_SECRET_KEY || ''
  },
  github: {
    clientId: env.GITHUB_CLIENT_ID || '',
    clientSecret: env.GITHUB_CLIENT_SECRET || '',
    callbackUrl: env.GITHUB_CALLBACK_URL || ''
  },
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT) || 587,
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.SMTP_FROM || 'AYAKA API <no-reply@ayaka-api.local>'
  }
};

if (config.isProduction) {
  const missing = ['DATABASE_URL', 'SESSION_SECRET'].filter((k) => !env[k]);
  if (missing.length) {
    console.error(`[config] Missing required environment variables: ${missing.join(', ')}`);
  }
  if (config.sessionSecret && config.sessionSecret.length < 32) {
    console.error('[config] SESSION_SECRET should be at least 32 characters long.');
  }
}

export default config;
