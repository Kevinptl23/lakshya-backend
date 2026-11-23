import { createSchema, createModel, ObjectId } from '../helpers.js';

const bannerSchema = createSchema(
  {
    title: { type: String, trim: true },
    subtitle: { type: String, trim: true },
    image: { type: ObjectId, ref: 'UploadedFile', required: true },
    mobileImage: { type: ObjectId, ref: 'UploadedFile' },
    link: { type: String, trim: true },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    startAt: { type: Date },
    endAt: { type: Date },
  },
  { collection: 'banners', audit: true, softDelete: true },
);

bannerSchema.index({ active: 1, order: 1 });

const Banner = createModel('Banner', bannerSchema);
export default Banner;
