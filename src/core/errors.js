/**
 * Errors with an HTTP status and a stable `code` the frontend can rely on.
 * Throw them from services; the error handler turns them into JSON.
 */
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message = 'Bad request', code = 'BAD_REQUEST', details) =>
  new AppError(400, code, message, details);

export const unauthorized = (message = 'Please log in', code = 'UNAUTHENTICATED') =>
  new AppError(401, code, message);

export const forbidden = (message = 'You do not have permission to do this', code = 'FORBIDDEN') =>
  new AppError(403, code, message);

export const notFound = (message = 'Not found', code = 'NOT_FOUND') => new AppError(404, code, message);

export const conflict = (message = 'Already exists', code = 'CONFLICT') => new AppError(409, code, message);

export const locked = (message = 'Account is locked', code = 'ACCOUNT_LOCKED') =>
  new AppError(423, code, message);

export const tooManyRequests = (message = 'Too many requests, please try again later', retryAfter) =>
  Object.assign(new AppError(429, 'RATE_LIMITED', message), { retryAfter });
