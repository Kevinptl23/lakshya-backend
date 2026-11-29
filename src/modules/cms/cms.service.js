import { Page, Menu, Banner, UrlRedirect } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { invalidate } from '../../core/cache.js';
import { createCrud } from '../../core/crud.js';
import { conflict, badRequest } from '../../core/errors.js';
import { escapeRegex } from '../../core/validators.js';
import { cleanRichText } from '../../lib/html.js';
import { assertPublicFiles, fileUrlMap } from '../media/file.service.js';

const TAG = 'cms';

// ── Pages ───────────────────────────────────────────────────────────────────

/** Every file id used inside page blocks (to check them and to turn them into URLs). */
export function blockFileIds(blocks = []) {
  const ids = [];
  for (const { type, data = {} } of blocks) {
    if (type === 'image') ids.push(data.fileId);
    if (type === 'gallery') ids.push(...(data.fileIds ?? []));
    if (type === 'cards' || type === 'download') ids.push(...(data.items ?? []).map((i) => i.fileId));
  }
  return ids.filter(Boolean);
}

/** Rich text is cleaned so no script can ever reach the website. */
const cleanBlocks = (blocks) =>
  blocks.map((b) => {
    if (b.type === 'richText') return { ...b, data: { html: cleanRichText(b.data.html) } };
    if (b.type === 'faq') return { ...b, data: { items: b.data.items.map((i) => ({ ...i, answer: cleanRichText(i.answer) })) } };
    if (b.type === 'video') return { type: 'video', data: { youtubeId: b.data.youtube, title: b.data.title } };
    return b;
  });

export async function pageDTOs(pages) {
  const files = await fileUrlMap(pages.flatMap((p) => [p.seo?.ogImage, ...blockFileIds(p.blocks)]));
  return pages.map((p) => ({
    id: p._id,
    slug: p.slug,
    title: p.title,
    section: p.section,
    blocks: p.blocks ?? [],
    files: Object.fromEntries(blockFileIds(p.blocks).map((fid) => [String(fid), files.get(String(fid)) ?? null])),
    seo: { ...(p.seo ?? {}), ogImage: p.seo?.ogImage ? files.get(String(p.seo.ogImage)) ?? null : null },
    status: p.status,
    publishedAt: p.publishedAt ?? null,
    order: p.order,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }));
}

export const pages = createCrud({
  Model: Page,
  name: 'page',
  label: 'Page',
  hooks: {
    toDTOs: pageDTOs,
    async beforeSave(data, existing) {
      if (data.slug && (await Page.exists({ slug: data.slug, _id: { $ne: existing?._id } }).setOptions({ withDeleted: true }))) {
        throw conflict(`A page with the address "${data.slug}" already exists`, 'SLUG_TAKEN');
      }
      const out = { ...data };
      if (data.blocks) {
        await assertPublicFiles(blockFileIds(data.blocks));
        out.blocks = cleanBlocks(data.blocks);
      }
      if (data.seo?.ogImage) await assertPublicFiles([data.seo.ogImage]);
      if (data.status === 'published' && existing?.status !== 'published') out.publishedAt = new Date();
      return out;
    },
  },
});

export function listPages({ page, limit, section, status, q }) {
  const filter = {};
  if (section) filter.section = section;
  if (status) filter.status = status;
  if (q) filter.title = new RegExp(escapeRegex(q), 'i');
  return pages.list({ filter, sort: { section: 1, order: 1, title: 1 }, page, limit });
}

// ── Menus ───────────────────────────────────────────────────────────────────
export async function getMenus() {
  const menus = await Menu.find().lean();
  const byLocation = new Map(menus.map((m) => [m.location, m.items]));
  return ['header', 'footer', 'quick_links'].map((location) => ({ location, items: byLocation.get(location) ?? [] }));
}

export async function updateMenu(location, { items }, ctx) {
  const pageIds = [];
  const walk = (list) => list.forEach((i) => (i.pageId && pageIds.push(i.pageId), walk(i.children ?? [])));
  walk(items);
  if (pageIds.length && (await Page.countDocuments({ _id: { $in: [...new Set(pageIds)] } })) !== new Set(pageIds).size) {
    throw badRequest('A menu item points to a page that does not exist', 'PAGE_NOT_FOUND');
  }
  const before = await Menu.findOne({ location }).lean();
  const menu = await Menu.findOneAndUpdate(
    { location },
    { $set: { items, updatedBy: ctx.actor.id }, $setOnInsert: { createdBy: ctx.actor.id } },
    { upsert: true, new: true, runValidators: true },
  ).lean();
  await invalidate(TAG);
  await audit(ctx, { action: 'menu.update', entity: 'Menu', entityId: menu._id, before, after: menu });
  return { location, items: menu.items };
}

// ── Banners ─────────────────────────────────────────────────────────────────
export async function bannerDTOs(banners) {
  const files = await fileUrlMap(banners.flatMap((b) => [b.image, b.mobileImage]));
  return banners.map((b) => ({
    id: b._id,
    title: b.title ?? '',
    subtitle: b.subtitle ?? '',
    image: files.get(String(b.image)) ?? null,
    mobileImage: b.mobileImage ? files.get(String(b.mobileImage)) ?? null : null,
    link: b.link ?? null,
    order: b.order,
    active: b.active,
    startAt: b.startAt ?? null,
    endAt: b.endAt ?? null,
  }));
}

export const banners = createCrud({
  Model: Banner,
  name: 'banner',
  label: 'Banner',
  hooks: {
    toDTOs: bannerDTOs,
    async beforeSave(data) {
      await assertPublicFiles([data.image, data.mobileImage]);
      return data;
    },
  },
});

// ── Redirects ───────────────────────────────────────────────────────────────
const redirectDTO = (r) => ({ id: r._id, from: r.from, to: r.to, code: r.code, active: r.active, hits: r.hits, updatedAt: r.updatedAt });

export const redirects = createCrud({
  Model: UrlRedirect,
  name: 'redirect',
  label: 'Redirect',
  toDTO: redirectDTO,
  hooks: {
    async beforeSave(data, existing) {
      if (data.from && (await UrlRedirect.exists({ from: data.from, _id: { $ne: existing?._id } }))) {
        throw conflict(`A redirect from "${data.from}" already exists`, 'REDIRECT_EXISTS');
      }
      return data;
    },
  },
});

export function listRedirects({ page, limit, q }) {
  const rx = q ? new RegExp(escapeRegex(q), 'i') : null;
  return redirects.list({ filter: rx ? { $or: [{ from: rx }, { to: rx }] } : {}, sort: { from: 1 }, page, limit });
}
