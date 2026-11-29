/**
 * Built-in email templates. They work without any setup; an admin can edit them in
 * Admin → Email templates (the edited copy in the database then wins).
 * Placeholders use Handlebars: {{name}} is HTML-escaped automatically.
 * Every template also gets {{school.name}}, {{school.email}}, {{school.phone}} and {{appUrl}}.
 *
 * sensitive: true → the variables (codes, links) are never stored in the email log,
 *                   and the email cannot be re-sent from the admin panel.
 */
export const DEFAULT_TEMPLATES = [
  // ── Accounts ──
  {
    key: 'staff_login_otp',
    name: 'Staff login code',
    category: 'transactional',
    sensitive: true,
    variables: ['name', 'code', 'minutes'],
    subject: 'Your login code: {{code}}',
    html: `<p>Hello {{name}},</p><p>Your code to finish logging in to the admin panel is:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{code}}</p>
<p>It expires in {{minutes}} minutes. If you did not try to log in, change your password now.</p>`,
  },
  {
    key: 'login_otp',
    name: 'Student login code',
    category: 'transactional',
    sensitive: true,
    variables: ['name', 'code', 'minutes'],
    subject: 'Login code for {{name}}: {{code}}',
    html: `<p>Hello,</p><p>Use this code to log in to the student portal for <b>{{name}}</b>:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{code}}</p>
<p>It expires in {{minutes}} minutes. If you did not ask for it, you can ignore this email.</p>`,
  },
  {
    key: 'email_verification',
    name: 'Email verification code',
    category: 'transactional',
    sensitive: true,
    variables: ['name', 'code', 'minutes'],
    subject: 'Your verification code: {{code}}',
    html: `<p>Hello {{name}},</p><p>Your verification code is:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{code}}</p>
<p>It expires in {{minutes}} minutes.</p>`,
  },
  {
    key: 'password_reset',
    name: 'Password reset',
    category: 'transactional',
    sensitive: true,
    variables: ['name', 'resetUrl', 'minutes'],
    subject: 'Reset your password',
    html: `<p>Hello {{name}},</p><p>We received a request to reset your password.</p>
<p><a href="{{resetUrl}}" style="background:#1e3a8a;color:#fff;padding:10px 18px;border-radius:4px;text-decoration:none">Choose a new password</a></p>
<p>This link works once and expires in {{minutes}} minutes. If you did not ask for this, ignore this email; your password stays the same.</p>`,
  },
  {
    key: 'account_exists',
    name: 'Registration with an existing email',
    category: 'transactional',
    variables: ['name', 'loginUrl', 'forgotUrl'],
    subject: 'You already have an alumni account',
    html: `<p>Hello {{name}},</p><p>Someone (hopefully you) tried to register again with this email address. You already have an account.</p>
<p><a href="{{loginUrl}}">Log in</a> or <a href="{{forgotUrl}}">reset your password</a>.</p>`,
  },
  // ── Alumni ──
  {
    key: 'alumni_approved',
    name: 'Alumni account approved',
    category: 'transactional',
    variables: ['name', 'loginUrl'],
    subject: 'Welcome to the {{school.name}} alumni network',
    html: `<p>Dear {{name}},</p><p>Your alumni account has been approved. Welcome back!</p><p><a href="{{loginUrl}}">Log in to the alumni portal</a></p>`,
  },
  {
    key: 'alumni_rejected',
    name: 'Alumni registration not approved',
    category: 'transactional',
    variables: ['name', 'reason'],
    subject: 'About your alumni registration',
    html: `<p>Dear {{name}},</p><p>We could not approve your alumni registration.</p>{{#if reason}}<p>Reason: {{reason}}</p>{{/if}}<p>Please contact the school office if you think this is a mistake.</p>`,
  },
  {
    key: 'alumni_event_registered',
    name: 'Alumni event registration',
    category: 'transactional',
    variables: ['name', 'eventTitle', 'when', 'venue'],
    subject: 'You are registered: {{eventTitle}}',
    html: `<p>Dear {{name}},</p><p>You are registered for <b>{{eventTitle}}</b> on {{when}}{{#if venue}} at {{venue}}{{/if}}.</p>`,
  },
  // ── Website forms ──
  {
    key: 'inquiry_alert',
    name: 'New inquiry (to school staff)',
    category: 'transactional',
    variables: ['type', 'name', 'email', 'phone', 'grade', 'message', 'adminUrl'],
    subject: 'New {{type}} inquiry from {{name}}',
    html: `<p>A new <b>{{type}}</b> inquiry was submitted on the website.</p>
<p>Name: {{name}}<br>Email: {{email}}<br>Phone: {{phone}}{{#if grade}}<br>Grade: {{grade}}{{/if}}</p>
<p>{{message}}</p><p><a href="{{adminUrl}}">Open in the admin panel</a></p>`,
  },
  {
    key: 'inquiry_received',
    name: 'Inquiry received (to visitor)',
    category: 'transactional',
    variables: ['name'],
    subject: 'We received your message',
    html: `<p>Dear {{name}},</p><p>Thank you for contacting {{school.name}}. Our team will get back to you soon.</p>`,
  },
  {
    key: 'job_application_received',
    name: 'Job application received',
    category: 'transactional',
    variables: ['name', 'jobTitle'],
    subject: 'Application received: {{jobTitle}}',
    html: `<p>Dear {{name}},</p><p>Thank you for applying for <b>{{jobTitle}}</b>. We will contact you if your profile is shortlisted.</p>`,
  },
  // ── Results and certificates ──
  {
    key: 'result_published',
    name: 'Result published',
    category: 'transactional',
    variables: ['studentName', 'examName', 'portalUrl'],
    subject: '{{examName}} result of {{studentName}} is available',
    html: `<p>Dear Parent,</p><p>The <b>{{examName}}</b> result of <b>{{studentName}}</b> has been published.</p>
<p><a href="{{portalUrl}}">View and download it in the student portal</a></p>`,
  },
  {
    key: 'lc_ready',
    name: 'Leaving certificate ready',
    category: 'transactional',
    variables: ['studentName', 'portalUrl'],
    subject: 'Leaving certificate of {{studentName}} is ready',
    html: `<p>Dear Parent,</p><p>The leaving certificate of <b>{{studentName}}</b> has been issued.</p><p><a href="{{portalUrl}}">Download it from the student portal</a></p>`,
  },
  {
    key: 'lc_rejected',
    name: 'Leaving certificate request rejected',
    category: 'transactional',
    variables: ['studentName', 'reason'],
    subject: 'About the leaving certificate request of {{studentName}}',
    html: `<p>Dear Parent,</p><p>The leaving certificate request of <b>{{studentName}}</b> could not be processed.</p>{{#if reason}}<p>Reason: {{reason}}</p>{{/if}}<p>Please contact the school office.</p>`,
  },
  // ── Appointments ──
  {
    key: 'appointment_update',
    name: 'Appointment update (to the person who booked)',
    category: 'transactional',
    variables: ['name', 'hostName', 'when', 'statusLabel', 'note', 'location', 'meetingLink', 'proposedWhen'],
    subject: 'Appointment with {{hostName}}: {{statusLabel}}',
    html: `<p>Dear {{name}},</p><p>Your appointment with <b>{{hostName}}</b> on <b>{{when}}</b> is now: <b>{{statusLabel}}</b>.</p>
{{#if proposedWhen}}<p>The school suggested a new time: <b>{{proposedWhen}}</b>. Please accept it or cancel in the portal.</p>{{/if}}
{{#if location}}<p>Place: {{location}}</p>{{/if}}{{#if meetingLink}}<p>Online meeting: <a href="{{meetingLink}}">{{meetingLink}}</a></p>{{/if}}
{{#if note}}<p>Note: {{note}}</p>{{/if}}`,
  },
  {
    key: 'appointment_reminder',
    name: 'Appointment reminder',
    category: 'transactional',
    variables: ['name', 'hostName', 'when', 'location', 'meetingLink'],
    subject: 'Reminder: appointment with {{hostName}} on {{when}}',
    html: `<p>Dear {{name}},</p><p>This is a reminder of your appointment with <b>{{hostName}}</b> on <b>{{when}}</b>.</p>
{{#if location}}<p>Place: {{location}}</p>{{/if}}{{#if meetingLink}}<p>Online meeting: <a href="{{meetingLink}}">{{meetingLink}}</a></p>{{/if}}`,
  },
  {
    key: 'appointment_staff_alert',
    name: 'New appointment request (to staff)',
    category: 'transactional',
    variables: ['hostName', 'bookerName', 'when', 'purpose', 'adminUrl'],
    subject: 'New appointment request for {{hostName}}',
    html: `<p><b>{{bookerName}}</b> requested an appointment with <b>{{hostName}}</b> on <b>{{when}}</b>.</p><p>Purpose: {{purpose}}</p><p><a href="{{adminUrl}}">Review it in the admin panel</a></p>`,
  },
];

export const DEFAULT_TEMPLATE_MAP = new Map(DEFAULT_TEMPLATES.map((t) => [t.key, t]));
export const isSensitiveTemplate = (key) => Boolean(DEFAULT_TEMPLATE_MAP.get(key)?.sensitive);
