import nodemailer from 'nodemailer';
import env from '../config/env.js';
import logger from '../core/logger.js';
import { toPlainText } from './html.js';

/**
 * Sends one email. Only the email job calls this (never call it inside a request).
 *   SMTP_USER + SMTP_PASS set  → real delivery (Gmail by default; set SMTP_HOST for Brevo, SES, Zoho...)
 *   not set                    → the email is only printed in the console (development, tests)
 */
let transport;
function getTransport() {
  if (!transport) {
    transport = env.emailEnabled
      ? nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          secure: env.SMTP_PORT === 465, // 465 = encrypted from the start, 587 = upgraded with STARTTLS
          auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
          pool: true,
          maxConnections: 3,
        })
      : nodemailer.createTransport({ jsonTransport: true });
  }
  return transport;
}

/** Messages "sent" while email is off (tests read this). */
export const outbox = [];

/**
 * @param {object} msg { to, subject, html, text, replyTo, headers, attachments: [{ filename, content, contentType }] }
 * @returns {{ provider: string, messageId: string }}
 */
export async function sendMail({ from, ...msg }) {
  const info = await getTransport().sendMail({ from: from ?? env.EMAIL_FROM, ...msg });
  if (!env.emailEnabled) {
    outbox.push({ ...msg, messageId: info.messageId });
    if (outbox.length > 500) outbox.shift();
    // Outside production the text is printed too, so codes and reset links can be used locally.
    // Never in production: it would put login codes and reset links in the logs.
    const text = env.isProd ? undefined : msg.text || toPlainText(msg.html);
    logger.info({ to: msg.to, subject: msg.subject, text }, 'Email (not sent: SMTP_USER / SMTP_PASS are not set)');
  }
  return { provider: env.emailEnabled ? env.SMTP_HOST : 'console', messageId: info.messageId };
}
