import mongoose from 'mongoose';
import env from './env.js';
import logger from '../core/logger.js';

mongoose.set('strictQuery', true);

export async function connectDB(uri = env.MONGODB_URI) {
  await mongoose.connect(uri, {
    autoIndex: !env.isProd, // in production, run `npm run db:indexes` instead
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10000,
  });
  logger.info('MongoDB connected');
}

export async function disconnectDB() {
  await mongoose.disconnect();
  logger.info('MongoDB disconnected');
}

export const isDBReady = () => mongoose.connection.readyState === 1;

/**
 * Run several writes as one all-or-nothing unit. Pass `session` to every query inside:
 *   await inTransaction(async (session) => { await A.create([doc], { session }); ... })
 * Needs a replica set (MongoDB Atlas always is; local dev and tests start one).
 */
export const inTransaction = (fn) => mongoose.connection.transaction(fn);
