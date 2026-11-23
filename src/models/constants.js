// Shared enums used by models (and later by validation + services).

export const PRINCIPAL_TYPES = ['staff', 'student', 'alumni'];

export const STAFF_STATUS = ['active', 'disabled'];

export const PUBLISH_STATUS = ['draft', 'published'];

export const PAGE_SECTIONS = ['about', 'policies', 'curriculum', 'facilities', 'admissions', 'custom'];
export const PAGE_BLOCK_TYPES = ['richText', 'image', 'gallery', 'cards', 'faq', 'download', 'video', 'cta'];

export const MENU_LOCATIONS = ['header', 'footer', 'quick_links'];

export const POST_TYPES = [
  'news',
  'achievement',
  'circular',
  'highlight',
  'focus_on',
  'activity_schedule',
  'food_menu',
];

export const EVENT_CATEGORIES = ['holiday', 'exam', 'event', 'ptm'];
export const EVENT_AUDIENCE = ['public', 'students', 'alumni'];

export const MEDIA_TYPES = ['image', 'video'];
export const FILE_VISIBILITY = ['public', 'private'];

export const PEOPLE_TYPES = ['faculty', 'advisory', 'management', 'founder'];

export const JOB_STATUS = ['open', 'closed', 'draft'];
export const APPLICATION_STATUS = ['new', 'shortlisted', 'rejected', 'hired'];

export const INQUIRY_TYPES = ['admission', 'contact', 'brochure'];
export const INQUIRY_STATUS = ['new', 'in_progress', 'closed'];

export const SUBSCRIBER_STATUS = ['subscribed', 'unsubscribed'];

export const GENDERS = ['male', 'female', 'other'];
export const STUDENT_STATUS = ['active', 'left', 'alumni'];
export const PROMOTION_RESULT = ['promoted', 'detained', 'left'];
export const GUARDIAN_RELATIONS = ['father', 'mother', 'guardian', 'other'];

export const EXAM_STATUS = ['draft', 'published'];
export const RESULT_STATUS = ['draft', 'published', 'withheld'];

export const LC_SOURCE = ['generated', 'uploaded'];
export const LC_STATUS = ['requested', 'under_review', 'approved', 'issued', 'rejected', 'superseded'];

export const DOCUMENT_TYPES = ['result', 'lc'];

export const IMPORT_TYPES = ['students', 'results', 'alumni', 'guardians'];
export const IMPORT_STATUS = ['queued', 'processing', 'done', 'failed'];

export const ALUMNI_STATUS = ['pending', 'approved', 'rejected', 'blocked'];
export const REGISTRATION_STATUS = ['registered', 'cancelled', 'attended'];
export const PLEDGE_TYPES = ['donation', 'mentorship'];
export const PLEDGE_STATUS = ['new', 'contacted', 'closed'];

export const EMAIL_CATEGORIES = ['transactional', 'announcement'];
export const EMAIL_STATUS = ['queued', 'sent', 'delivered', 'failed', 'bounced', 'complained'];
export const EMAIL_RECIPIENT_TYPES = ['student', 'guardian', 'alumni', 'staff', 'subscriber', 'visitor', 'other'];
export const CAMPAIGN_STATUS = ['draft', 'scheduled', 'sending', 'sent', 'cancelled'];
export const CAMPAIGN_AUDIENCE = ['class', 'division', 'students', 'batch', 'all_alumni', 'subscribers'];
export const SUPPRESSION_REASONS = ['bounce', 'complaint', 'unsubscribe', 'manual'];
export const SUPPRESSION_SCOPE = ['all', 'announcement'];
export const THREAD_LINK_TYPES = ['student', 'appointment'];
export const MESSAGE_DIRECTION = ['inbound', 'outbound'];

export const HOST_TYPES = ['person', 'department'];
export const BOOKER_TYPES = ['student', 'visitor', 'admin'];
export const MEETING_MODES = ['in_person', 'online', 'both'];
export const APPOINTMENT_STATUS = [
  'requested',
  'proposed',
  'approved',
  'rescheduled',
  'cancelled',
  'rejected',
  'completed',
  'no_show',
];
/** Statuses that occupy a slot (used for the no-double-booking unique index). */
export const APPOINTMENT_ACTIVE_STATUS = ['requested', 'proposed', 'approved', 'rescheduled'];
