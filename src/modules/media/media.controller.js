import { ok, created } from '../../core/http.js';
import { actionContext } from '../../core/audit.js';
import { crudController } from '../../core/crud.js';
import * as media from './media.service.js';

const id = (req) => req.valid.params.id;

// ── /admin/uploads and /admin/media ──
export const upload = async (req, res) => created(res, await media.uploadPublicFile(req.file, req.valid.body, actionContext(req)));

export async function listMedia(req, res) {
  const { items, meta } = await media.listMedia(req.valid.query);
  return ok(res, items, { meta });
}

export async function deleteMedia(req, res) {
  await media.deleteMedia(id(req), actionContext(req));
  return ok(res, { message: 'File deleted' });
}

// ── /admin/albums ──
export const albums = {
  ...crudController(media.albums),
  async list(req, res) {
    const { items, meta } = await media.listAlbums(req.valid.query);
    return ok(res, items, { meta });
  },
};

export const listItems = async (req, res) => ok(res, await media.listAlbumItems(id(req)));
export const addItems = async (req, res) => created(res, await media.addAlbumPhotos(id(req), req.valid.body, actionContext(req)));
export const updateItem = async (req, res) =>
  ok(res, await media.updateAlbumItem(id(req), req.valid.params.itemId, req.valid.body, actionContext(req)));
export async function removeItem(req, res) {
  await media.removeAlbumItem(id(req), req.valid.params.itemId, actionContext(req));
  return ok(res, { message: 'Photo removed' });
}
export const reorderItems = async (req, res) => ok(res, await media.reorderAlbumItems(id(req), req.valid.body, actionContext(req)));

// ── /admin/videos ──
export const videos = {
  ...crudController(media.videos),
  async list(req, res) {
    const { items, meta } = await media.listVideos(req.valid.query);
    return ok(res, items, { meta });
  },
};
export async function onlyVideos(req, _res, next) {
  await media.assertVideo(id(req));
  next();
}
