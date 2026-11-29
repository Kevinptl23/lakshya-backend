// Staff permissions use the format "resource:action".
// "*" = everything, "resource:*" = every action on that resource.

export const PERMISSIONS = Object.freeze({
  DASHBOARD_VIEW: 'dashboard:view',
  STAFF_MANAGE: 'staff:manage',
  SETTINGS_MANAGE: 'settings:manage',
  CMS_WRITE: 'cms:write',
  POSTS_WRITE: 'posts:write',
  EVENTS_WRITE: 'events:write',
  MEDIA_WRITE: 'media:write',
  CONTENT_WRITE: 'content:write',
  CAREERS_MANAGE: 'careers:manage',
  INQUIRIES_MANAGE: 'inquiries:manage',
  ACADEMICS_MANAGE: 'academics:manage',
  STUDENTS_READ: 'students:read',
  STUDENTS_WRITE: 'students:write',
  RESULTS_READ: 'results:read',
  RESULTS_WRITE: 'results:write',
  RESULTS_PUBLISH: 'results:publish',
  CERTIFICATES_READ: 'certificates:read',
  CERTIFICATES_WRITE: 'certificates:write',
  CERTIFICATES_APPROVE: 'certificates:approve',
  ALUMNI_MANAGE: 'alumni:manage',
  COMMUNICATION_SEND: 'communication:send',
  COMMUNICATION_MANAGE: 'communication:manage',
  APPOINTMENTS_MANAGE: 'appointments:manage',
  REPORTS_VIEW: 'reports:view',
  AUDIT_VIEW: 'audit:view',
  SYSTEM_BACKUP: 'system:backup',
});

const P = PERMISSIONS;

/** Default roles created by the seed script. Super Admin can edit them later. */
export const SYSTEM_ROLES = [
  {
    name: 'super_admin',
    label: 'Super Admin',
    description: 'Full access to everything',
    permissions: ['*'],
  },
  {
    name: 'admin',
    label: 'Admin',
    description: 'Everything except managing staff accounts and backups',
    permissions: Object.values(P).filter((p) => p !== P.STAFF_MANAGE && p !== P.SYSTEM_BACKUP),
  },
  {
    name: 'office_exam',
    label: 'Office / Exam',
    description: 'Students, results, leaving certificates, appointments and emails',
    permissions: [
      P.DASHBOARD_VIEW,
      P.ACADEMICS_MANAGE,
      'students:*',
      'results:*',
      'certificates:*',
      P.APPOINTMENTS_MANAGE,
      P.COMMUNICATION_SEND,
      P.INQUIRIES_MANAGE,
      P.REPORTS_VIEW,
    ],
  },
  {
    name: 'content_editor',
    label: 'Content Editor',
    description: 'Website content: pages, news, events, gallery, people, careers',
    permissions: [
      P.DASHBOARD_VIEW,
      P.CMS_WRITE,
      P.POSTS_WRITE,
      P.EVENTS_WRITE,
      P.MEDIA_WRITE,
      P.CONTENT_WRITE,
      P.CAREERS_MANAGE,
    ],
  },
];

export const ALL_PERMISSIONS = Object.values(PERMISSIONS);
const RESOURCES = new Set(ALL_PERMISSIONS.map((p) => p.split(':')[0]));

/** Valid values: "*", a known permission, or "resource:*" for a known resource. */
export function isValidPermission(p) {
  if (p === '*' || ALL_PERMISSIONS.includes(p)) return true;
  const [resource, action] = p.split(':');
  return action === '*' && RESOURCES.has(resource);
}

/** Permissions grouped by resource, for the role editor screen. */
export const groupedPermissions = () =>
  [...RESOURCES].map((resource) => ({
    resource,
    permissions: ALL_PERMISSIONS.filter((p) => p.startsWith(`${resource}:`)),
  }));

/** Does a list of granted permissions include the required one? */
export function hasPermission(granted = [], required) {
  if (granted.includes('*') || granted.includes(required)) return true;
  const [resource] = required.split(':');
  return granted.includes(`${resource}:*`);
}
