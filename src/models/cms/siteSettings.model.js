import { createSchema, createModel, subSchema, ObjectId } from '../helpers.js';

const SINGLETON_KEY = 'site';

const fastFactSchema = subSchema({
  label: { type: String, required: true, trim: true },
  value: { type: String, required: true, trim: true },
  icon: { type: String, trim: true },
});

/** Single document holding site-wide settings. Use SiteSetting.getSingleton(). */
const siteSettingsSchema = createSchema(
  {
    key: { type: String, default: SINGLETON_KEY, unique: true, immutable: true },
    school: {
      name: { type: String, trim: true },
      shortName: { type: String, trim: true },
      logo: { type: ObjectId, ref: 'UploadedFile' },
      favicon: { type: ObjectId, ref: 'UploadedFile' },
      affiliation: { type: String, trim: true }, // board / affiliation no.
      vision: { type: String },
      mission: { type: String },
      motto: { type: String },
    },
    contact: {
      email: { type: String, trim: true, lowercase: true },
      phones: { type: [String], default: [] },
      address: { type: String },
      mapEmbedUrl: { type: String },
      officeHours: { type: String },
    },
    social: {
      facebook: String,
      instagram: String,
      youtube: String,
      linkedin: String,
      x: String,
      whatsappNumber: String,
    },
    analytics: { googleAnalyticsId: String, googleTagManagerId: String },
    fastFacts: { type: [fastFactSchema], default: [] },
    brochureFile: { type: ObjectId, ref: 'UploadedFile' },
    email: {
      fromName: { type: String, trim: true },
      fromEmail: { type: String, trim: true, lowercase: true },
      replyTo: { type: String, trim: true, lowercase: true },
      inquiryAlertTo: { type: [String], default: [] },
    },
    appointments: {
      timezone: { type: String, default: 'Asia/Kolkata' },
      defaultSlotMinutes: { type: Number, default: 15 },
      reminderOffsetsMinutes: { type: [Number], default: [1440, 60] },
    },
  },
  { collection: 'site_settings', audit: true },
);

siteSettingsSchema.statics.getSingleton = async function getSingleton() {
  return this.findOneAndUpdate(
    { key: SINGLETON_KEY },
    { $setOnInsert: { key: SINGLETON_KEY } },
    { upsert: true, new: true },
  );
};

const SiteSettings = createModel('SiteSettings', siteSettingsSchema);
export default SiteSettings;
