import pino from 'pino';
import env from '../config/env.js';

const logger = pino({
  level: env.isTest ? 'silent' : env.LOG_LEVEL,
  // Never write secrets or tokens to logs
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.passwordHash',
    ],
    censor: '[hidden]',
  },
  transport:
    !env.isProd && !env.isTest
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } }
      : undefined,
});

export default logger;
