import { SiteSettings, UploadedFile } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { cached, invalidate } from '../../core/cache.js';
import storage from '../../lib/storage.js';

const TAG = 'settings';

/** Settings as a plain object (cached for 5 minutes, refreshed on every change). */
export const getSettings = () =>
  cached(TAG, 'all', 300, async () => {
    const doc = await SiteSettings.getSingleton();
    return doc.toObject();
  });

/** School details used in emails and PDFs. */
export async function schoolInfo() {
  const s = await getSettings();
  return {
    name: s.school?.name || 'Our School',
    shortName: s.school?.shortName,
    affiliation: s.school?.affiliation,
    email: s.contact?.email,
    phone: s.contact?.phones?.[0],
    address: s.contact?.address,
    timezone: s.appointments?.timezone || 'Asia/Kolkata',
    fromName: s.email?.fromName,
    fromEmail: s.email?.fromEmail,
    replyTo: s.email?.replyTo,
    inquiryAlertTo: s.email?.inquiryAlertTo ?? [],
  };
}

export const timezone = async () => (await schoolInfo()).timezone;

// Fields holding file ids → returned as { id, url } so the admin form can show a preview.
const FILE_FIELDS = [
  ['school', 'logo'],
  ['school', 'favicon'],
  [null, 'brochureFile'],
];

async function withFileUrls(settings) {
  const ids = FILE_FIELDS.map(([group, field]) => (group ? settings[group]?.[field] : settings[field])).filter(Boolean);
  const files = await UploadedFile.find({ _id: { $in: ids } }).select('key visibility').lean();
  const urls = new Map(files.filter((f) => f.visibility === 'public').map((f) => [String(f._id), storage.publicUrl(f.key)]));
  const out = structuredClone(settings);
  for (const [group, field] of FILE_FIELDS) {
    const target = group ? out[group] : out;
    if (target?.[field]) target[field] = { id: target[field], url: urls.get(String(target[field])) ?? null };
  }
  delete out._id;
  delete out.__v;
  delete out.key;
  return out;
}

export async function getAdminSettings() {
  return withFileUrls(await getSettings());
}

/** Public subset (no internal email settings). */
export async function getPublicSettings() {
  const { email, appointments, createdBy, updatedBy, ...rest } = await getAdminSettings();
  return { ...rest, timezone: appointments?.timezone };
}

/** Replace the given groups (school, contact, social...). Groups not sent are kept. */
export async function updateSettings(data, ctx) {
  const doc = await SiteSettings.getSingleton();
  const before = doc.toObject();
  for (const [group, value] of Object.entries(data)) {
    doc.set(group, value && typeof value === 'object' && !Array.isArray(value) ? { ...doc.toObject()[group], ...value } : value);
  }
  doc.updatedBy = ctx.actor.id;
  await doc.save();
  await invalidate(TAG, 'cms');
  await audit(ctx, { action: 'settings.update', entity: 'SiteSettings', entityId: doc._id, before, after: doc });
  return getAdminSettings();
}
