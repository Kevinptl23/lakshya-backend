import mongoose from 'mongoose';
import { createModel } from '../helpers.js';

/** Atomic sequences, e.g. _id "lc:2026-27" → 1, 2, 3 ... */
const sequenceCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { collection: 'sequence_counters', versionKey: false },
);

/**
 * Get the next number for a key. Pass a session to make it part of a transaction
 * (gap-free numbering: if the transaction aborts, the increment rolls back too).
 */
sequenceCounterSchema.statics.next = async function next(key, { session } = {}) {
  const doc = await this.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session },
  );
  return doc.seq;
};

/** Formatted helper: Counter.nextFormatted('lc:2026-27', 'LC-2026') → "LC-2026-000001" */
sequenceCounterSchema.statics.nextFormatted = async function nextFormatted(key, prefix, opts = {}) {
  const seq = await this.next(key, opts);
  return `${prefix}-${String(seq).padStart(opts.pad ?? 6, '0')}`;
};

const SequenceCounter = createModel('SequenceCounter', sequenceCounterSchema);
export default SequenceCounter;
