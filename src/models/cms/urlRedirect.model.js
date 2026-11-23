import { createSchema, createModel } from '../helpers.js';

/** Old-URL → new-URL redirects (content migration, Part A #23). */
const urlRedirectSchema = createSchema(
  {
    from: { type: String, required: true, unique: true, trim: true },
    to: { type: String, required: true, trim: true },
    code: { type: Number, enum: [301, 302], default: 301 },
    hits: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { collection: 'url_redirects', audit: true },
);

const UrlRedirect = createModel('UrlRedirect', urlRedirectSchema);
export default UrlRedirect;
