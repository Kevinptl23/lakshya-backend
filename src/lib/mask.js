/** Hide most of a personal value before showing it to someone who is not logged in. */

/** "rahul.sharma@gmail.com" → "ra********@gmail.com" */
export function maskEmail(email) {
  if (!email || !email.includes('@')) return '';
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}${'*'.repeat(Math.max(2, user.length - 2))}@${domain}`;
}

/** "Rahul Kumar Sharma" → "Rahul K. S." (first name + initials) */
export function maskName(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return [parts[0], ...parts.slice(1).map((p) => `${p[0].toUpperCase()}.`)].join(' ');
}
