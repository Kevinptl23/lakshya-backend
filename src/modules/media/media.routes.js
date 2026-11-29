import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize, { authorizeAny } from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import upload from '../../core/middlewares/upload.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams, paginationQuery } from '../../core/validators.js';
import * as v from './media.validation.js';
import * as c from './media.controller.js';

// ── POST /admin/uploads: any staff member who edits content may upload public files ──
export const uploadRouter = Router();
uploadRouter.post(
  '/',
  authenticate('staff'),
  authorizeAny(P.MEDIA_WRITE, P.CMS_WRITE, P.POSTS_WRITE, P.EVENTS_WRITE, P.CONTENT_WRITE, P.CAREERS_MANAGE, P.SETTINGS_MANAGE, P.ALUMNI_MANAGE, P.COMMUNICATION_SEND),
  upload('media', { required: true }),
  validate({ body: v.uploadBody }),
  c.upload,
);

// ── /admin/media: the media library ──
export const mediaRouter = Router();
mediaRouter.use(authenticate('staff'), authorizeAny(P.MEDIA_WRITE, P.CMS_WRITE, P.POSTS_WRITE, P.EVENTS_WRITE, P.CONTENT_WRITE));
mediaRouter.get('/', validate({ query: v.listMediaQuery }), c.listMedia);
mediaRouter.delete('/:id', authorize(P.MEDIA_WRITE), validate({ params: idParams }), c.deleteMedia);

// ── /admin/albums ──
export const albumRouter = Router();
albumRouter.use(authenticate('staff'), authorize(P.MEDIA_WRITE));
albumRouter.get('/', validate({ query: v.listAlbumsQuery }), c.albums.list);
albumRouter.post('/', validate({ body: v.createAlbumSchema }), c.albums.create);
albumRouter.get('/:id', validate({ params: idParams }), c.albums.get);
albumRouter.patch('/:id', validate({ params: idParams, body: v.updateAlbumSchema }), c.albums.update);
albumRouter.delete('/:id', validate({ params: idParams }), c.albums.remove);
albumRouter.get('/:id/items', validate({ params: idParams }), c.listItems);
albumRouter.post('/:id/items', validate({ params: idParams, body: v.addItemsSchema }), c.addItems);
albumRouter.put('/:id/items/order', validate({ params: idParams, body: v.reorderSchema }), c.reorderItems);
albumRouter.patch('/:id/items/:itemId', validate({ params: v.itemParams, body: v.updateItemSchema }), c.updateItem);
albumRouter.delete('/:id/items/:itemId', validate({ params: v.itemParams }), c.removeItem);

// ── /admin/videos ──
export const videoRouter = Router();
videoRouter.use(authenticate('staff'), authorize(P.MEDIA_WRITE));
videoRouter.get('/', validate({ query: paginationQuery }), c.videos.list);
videoRouter.post('/', validate({ body: v.createVideoSchema }), c.videos.create);
videoRouter.get('/:id', validate({ params: idParams }), c.onlyVideos, c.videos.get);
videoRouter.patch('/:id', validate({ params: idParams, body: v.updateVideoSchema }), c.onlyVideos, c.videos.update);
videoRouter.delete('/:id', validate({ params: idParams }), c.onlyVideos, c.videos.remove);
