import env from '../../config/env.js';
import logger from '../logger.js';
import { badRequest } from '../errors.js';
import { describe } from '../routeDoc.js';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Cloudflare Turnstile check for public forms. The frontend sends the widget token as
 * `captchaToken` in the body (or the "cf-turnstile-response" header).
 * When TURNSTILE_SECRET_KEY is empty, captcha is turned off (development).
 * Put it AFTER the upload middleware on multipart forms, BEFORE validate().
 */
export default function captcha() {
  return describe(async (req, _res, next) => {
    const token = req.body?.captchaToken ?? req.get('cf-turnstile-response');
    if (req.body && typeof req.body === 'object') delete req.body.captchaToken; // not part of the form data

    if (!env.TURNSTILE_SECRET_KEY) return next();
    if (typeof token !== 'string' || !token || token.length > 2048) {
      return next(badRequest('Please complete the captcha', 'CAPTCHA_REQUIRED'));
    }

    try {
      const res = await fetch(VERIFY_URL, {
        method: 'POST',
        body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: req.ip }),
        signal: AbortSignal.timeout(5000),
      });
      const result = await res.json();
      if (!result.success) return next(badRequest('Captcha check failed, please try again', 'CAPTCHA_FAILED'));
      next();
    } catch (err) {
      logger.error({ err }, 'Captcha service unreachable');
      next(badRequest('Could not check the captcha, please try again', 'CAPTCHA_UNAVAILABLE'));
    }
  }, { captcha: true });
}
