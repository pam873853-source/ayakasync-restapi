// Base URL resolution.
// Priority: 1) APP_URL  2) Vercel (production alias, then VERCEL_URL)  3) localhost for development.
import config from './config.js';

const stripSlash = (u) => u.replace(/\/+$/, '');

export function getBaseUrl() {
  const env = process.env;
  if (env.APP_URL) return stripSlash(env.APP_URL.startsWith('http') ? env.APP_URL : `https://${env.APP_URL}`);
  if (env.VERCEL_URL || env.VERCEL_PROJECT_PRODUCTION_URL) {
    const host = env.VERCEL_ENV === 'production' && env.VERCEL_PROJECT_PRODUCTION_URL
      ? env.VERCEL_PROJECT_PRODUCTION_URL
      : env.VERCEL_URL || env.VERCEL_PROJECT_PRODUCTION_URL;
    return stripSlash(`https://${host}`);
  }
  return `http://localhost:${config.port}`;
}

export function getEnvironmentName() {
  return process.env.VERCEL_ENV || config.nodeEnv;
}
