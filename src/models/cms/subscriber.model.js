import { createSchema, createModel, EMAIL_REGEX } from '../helpers.js';
import { SUBSCRIBER_STATUS } from '../constants.js';

const subscriberSchema = createSchema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: EMAIL_REGEX,
    },
    name: { type: String, trim: true },
    status: { type: String, enum: SUBSCRIBER_STATUS, default: 'subscribed' },
    source: { type: String, trim: true },
    unsubscribedAt: { type: Date },
  },
  { collection: 'subscribers' },
);

subscriberSchema.index({ status: 1, createdAt: -1 });

const Subscriber = createModel('Subscriber', subscriberSchema);
export default Subscriber;
