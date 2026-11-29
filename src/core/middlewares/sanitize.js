import { badRequest } from '../errors.js';

// Blocks MongoDB operator injection, e.g. { "email": { "$gt": "" } }.
// Keys starting with "$" or containing "." are never valid input in this API.
export const hasBadKey = (value, depth = 0) => {
  if (depth > 20 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((v) => hasBadKey(v, depth + 1));
  return Object.keys(value).some(
    (k) => k.startsWith('$') || k.includes('.') || hasBadKey(value[k], depth + 1),
  );
};

export default function sanitize(req, _res, next) {
  if (hasBadKey(req.body) || hasBadKey(req.query) || hasBadKey(req.params)) {
    return next(badRequest('Invalid characters in request', 'INVALID_INPUT'));
  }
  next();
}
