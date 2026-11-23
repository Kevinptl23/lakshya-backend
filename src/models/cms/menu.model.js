import mongoose from 'mongoose';
import { createSchema, createModel, ObjectId } from '../helpers.js';
import { MENU_LOCATIONS } from '../constants.js';

const menuItemSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true },
  url: { type: String, trim: true }, // external or custom path
  pageId: { type: ObjectId, ref: 'Page' }, // or link to a CMS page
  openInNewTab: { type: Boolean, default: false },
  order: { type: Number, default: 0 },
});
menuItemSchema.add({ children: { type: [menuItemSchema], default: [] } }); // nested dropdowns

const menuSchema = createSchema(
  {
    location: { type: String, enum: MENU_LOCATIONS, required: true, unique: true },
    items: { type: [menuItemSchema], default: [] },
  },
  { collection: 'menus', audit: true },
);

const Menu = createModel('Menu', menuSchema);
export default Menu;
