import crypto from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';

import env from './config/env.js';
import { isDBReady } from './config/db.js';
import logger from './core/logger.js';
import sanitize from './core/middlewares/sanitize.js';
import rateLimit from './core/middlewares/rateLimit.js';
import errorHandler, { notFoundHandler } from './core/middlewares/errorHandler.js';
import apiRoutes from './routes/index.js';
import fileRoutes from './routes/files.routes.js';
import './jobs/index.js'; // registers background jobs

const app = express();

app.set('trust proxy', env.TRUST_PROXY);
app.disable('x-powered-by');

// Request id + request logging
app.use(
  pinoHttp({
    logger,
    genReqId(req, res) {
      const incoming = req.headers['x-request-id'];
      const id = typeof incoming === 'string' && incoming.length <= 64 ? incoming : crypto.randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    autoLogging: { ignore: (req) => req.url.startsWith('/health') },
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
  }),
);

// Security + parsing
app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) => cb(null, !origin || env.CLIENT_URLS.includes(origin)),
    credentials: true, // allow the refresh-token cookie
  }),
);
app.use(compression());
// Keep the raw body of webhooks: their signature is computed over the exact bytes.
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      if (req.originalUrl.startsWith('/api/v1/webhooks/')) req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use(sanitize);

// Health checks (used by load balancer / uptime monitor)
app.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
app.get('/health/ready', (_req, res) => {
  const ready = isDBReady();
  res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable', db: ready });
});

// Files (only used with STORAGE_DRIVER=local; with S3 files are served by the bucket / CDN)
app.use('/files', fileRoutes);

// API
app.use('/api/v1', rateLimit({ name: 'global', points: 300, duration: 60 }), apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
