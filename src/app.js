// AYAKA API — Express application (shared by Vercel serverless and the local dev server).
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import config from './utils/config.js';
import { getBaseUrl } from './utils/baseUrl.js';
import { requestId } from './middleware/requestId.js';
import { sameOrigin } from './middleware/auth.js';
import { globalLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import gateRoutes from './routes/gate.js';
import { gateRedirectFor } from './utils/humanGate.js';
import authRoutes from './routes/auth.js';
import keyRoutes from './routes/keys.js';
import dashboardRoutes from './routes/dashboard.js';
import endpointRoutes from './routes/endpoints.js';
import v1Routes from './routes/v1.js';
import adminRoutes from './routes/admin.js';
import { avatar } from './controllers/authController.js';
import { ensureAdminBootstrapped } from './services/bootstrapService.js';
import { asyncHandler } from './utils/response.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../public');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // Vercel / reverse proxy -> correct req.ip & protocol

app.use(requestId);
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'", 'https://challenges.cloudflare.com'],
      'frame-src': ['https://challenges.cloudflare.com'],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'media-src': ["'self'", 'https:'],
      'connect-src': ["'self'", 'https://challenges.cloudflare.com'],
      'frame-ancestors': ["'none'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"]
    }
  },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));

// CORS whitelist: APP base URL + CORS_ORIGINS (+ localhost in development). No-origin clients (curl, servers) are allowed.
const allowed = new Set([getBaseUrl(), ...config.corsOrigins]);
if (!config.isProduction) ['http://localhost:3000', 'http://127.0.0.1:3000', `http://localhost:${config.port}`].forEach((o) => allowed.add(o));
app.use('/api', cors({
  origin(origin, cb) {
    if (!origin || allowed.has(origin)) return cb(null, true);
    return cb(new Error('CORS: origin not allowed'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'X-Ayaka-Playground'],
  exposedHeaders: ['X-Request-Id', 'X-Response-Time', 'X-RateLimit-Limit', 'X-RateLimit-Remaining'],
  maxAge: 600
}));

// Small JSON bodies everywhere, except profile updates which may carry a resized avatar image.
const smallJson = express.json({ limit: '20kb' });
const profileJson = express.json({ limit: '450kb' });
app.use((req, res, next) => (req.path === '/api/auth/profile' ? profileJson : smallJson)(req, res, next));
app.use(cookieParser());
app.use('/api', globalLimiter);
app.use('/api', sameOrigin);
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

// Creates the ADMIN_USERNAME account once per instance (no-op when not configured).
app.use('/api', (req, res, next) => (req.path === '/v1/health' ? next() : ensureAdminBootstrapped().finally(() => next())));

app.get('/api/avatars/:id', asyncHandler(avatar));
app.use('/api/gate', gateRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/keys', keyRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api', endpointRoutes);
app.use('/api/v1', v1Routes);
app.use('/api', notFound);

// Cloudflare human check before any page (on Vercel the same check runs in middleware.js).
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const q = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  const target = gateRedirectFor(req.path, q, req.headers.cookie);
  if (!target) return next();
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, target);
});

// Static frontend (used for local development; on Vercel the CDN serves /public directly).
app.use(express.static(publicDir, { extensions: ['html'], maxAge: config.isProduction ? '1h' : 0 }));
app.use((req, res, next) => {
  if (req.method !== 'GET') return notFound(req, res);
  res.status(404).sendFile(path.join(publicDir, '404.html'), (err) => err && next());
});
app.use(errorHandler);

export default app;
