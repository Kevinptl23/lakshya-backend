import { createSchema, createModel, subSchema, ObjectId } from '../helpers.js';
import { THREAD_LINK_TYPES, MESSAGE_DIRECTION } from '../constants.js';

const messageSchema = subSchema({
  direction: { type: String, enum: MESSAGE_DIRECTION, required: true },
  from: { type: String, lowercase: true, trim: true },
  subject: { type: String },
  body: { type: String }, // sanitized
  providerMessageId: { type: String },
  at: { type: Date, default: Date.now },
});

/** Optional two-way mail: replies to reply+<token>@domain are attached here (B4 #9). */
const emailThreadSchema = createSchema(
  {
    replyToken: { type: String, required: true, unique: true },
    linkedType: { type: String, enum: THREAD_LINK_TYPES, required: true },
    linkedId: { type: ObjectId, required: true },
    messages: { type: [messageSchema], default: [] },
    unread: { type: Boolean, default: false },
  },
  { collection: 'email_threads' },
);

emailThreadSchema.index({ linkedType: 1, linkedId: 1 });

const EmailThread = createModel('EmailThread', emailThreadSchema);
export default EmailThread;
