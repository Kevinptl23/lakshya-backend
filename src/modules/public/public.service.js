import { Page, Menu, Banner, UrlRedirect, Post, CalendarEvent, GalleryAlbum, GalleryItem, TeamMember, PublicDisclosure, Job, AlumniStory } from '../../models/index.js';
import { cached } from '../../core/cache.js';
import { notFound } from '../../core/errors.js';
import { paginationMeta } from '../../core/http.js';
import { getPublicSettings } from '../settings/settings.service.js';
import { pageDTOs, bannerDTOs, postDTOs, eventDTOs, personDTOs, disclosureDTOs, albumDTOs, itemDTOs, storyDTOs } from './public.dto.js';
import { jobDTO, openJobsFilter } from '../careers/careers.service.js';

/**
 * Read-only data for the public website. Only PUBLISHED content is ever returned.
 * Everything is cached (tag "cms") for 60 seconds and refreshed as soon as an admin saves a change.
 */
const TTL = 60;
const cache = (key, fn) => cached('cms', key, TTL, fn);
const published = { status: 'published' };
const LIST_FIELDS = '-body'; // lists don't need the full article

export const settings = () => getPublicSettings();

export const menu = (location) =>
  cache(`menu:${location}`, async () => {
    const doc = await Menu.findOne({ location }).lean();
    const items = doc?.items ?? [];
    // Resolve CMS page links to their address; hide links to unpublished pages.
    const ids = [];
    const collect = (list) => list.forEach((i) => (i.pageId && ids.push(i.pageId), collect(i.children ?? [])));
    collect(items);
    const pages = new Map((await Page.find({ _id: { $in: ids }, ...published }).select('slug').lean()).map((p) => [String(p._id), p.slug]));
    const shape = (list) =>
      [...list]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((i) => ({
          label: i.label,
          url: i.pageId ? (pages.has(String(i.pageId)) ? `/${pages.get(String(i.pageId))}` : null) : i.url ?? null,
          openInNewTab: Boolean(i.openInNewTab),
          children: shape(i.children ?? []),
        }))
        .filter((i) => i.url || i.children.length);
    return { location, items: shape(items) };
  });

const activeBanners = () => {
  const now = new Date();
  return {
    active: true,
    $and: [{ $or: [{ startAt: null }, { startAt: { $exists: false } }, { startAt: { $lte: now } }] }, { $or: [{ endAt: null }, { endAt: { $exists: false } }, { endAt: { $gt: now } }] }],
  };
};

const latestPosts = async (type, limit) =>
  postDTOs(await Post.find({ type, ...published }).select(LIST_FIELDS).sort({ pinned: -1, publishedAt: -1 }).limit(limit).lean());

export const home = () =>
  cache('home', async () => {
    const now = new Date();
    const [banners, highlights, focusOn, news, achievements, events, albums, stories, siteSettings] = await Promise.all([
      Banner.find(activeBanners()).sort({ order: 1 }).limit(10).lean(),
      latestPosts('highlight', 8),
      latestPosts('focus_on', 6),
      latestPosts('news', 6),
      latestPosts('achievement', 6),
      CalendarEvent.find({ ...published, audience: 'public', endAt: { $gte: now } }).sort({ startAt: 1 }).limit(6).lean(),
      GalleryAlbum.find({ ...published, forAlumni: false }).sort({ eventDate: -1, createdAt: -1 }).limit(6).lean(),
      AlumniStory.find({ ...published, showOnPublicSite: true, featured: true }).sort({ publishedAt: -1 }).limit(3).lean(),
      getPublicSettings(),
    ]);
    return {
      banners: await bannerDTOs(banners),
      highlights,
      focusOn,
      latestNews: news,
      achievements,
      upcomingEvents: await eventDTOs(events),
      latestAlbums: await albumDTOs(albums),
      alumniStories: await storyDTOs(stories),
      fastFacts: siteSettings.fastFacts ?? [],
    };
  });

export const page = (slug) =>
  cache(`page:${slug}`, async () => {
    const doc = await Page.findOne({ slug, ...published }).lean();
    if (!doc) throw notFound('Page not found');
    return (await pageDTOs([doc]))[0];
  });

export const posts = ({ type, year, category, page: pageNo, limit }) =>
  cache(`posts:${type}:${year}:${category}:${pageNo}:${limit}`, async () => {
    const filter = { type, ...published };
    if (year) filter.year = year;
    if (category) filter.category = category;
    const [rows, total, years] = await Promise.all([
      Post.find(filter).select(LIST_FIELDS).sort({ pinned: -1, publishedAt: -1 }).skip((pageNo - 1) * limit).limit(limit).lean(),
      Post.countDocuments(filter),
      Post.distinct('year', { type, ...published }),
    ]);
    return {
      items: await postDTOs(rows),
      meta: { ...paginationMeta({ page: pageNo, limit }, total), years: years.filter(Boolean).sort((a, b) => b - a) },
    };
  });

export const post = (type, slug) =>
  cache(`post:${type}:${slug}`, async () => {
    const doc = await Post.findOne({ type, slug, ...published }).lean();
    if (!doc) throw notFound('Article not found');
    return (await postDTOs([doc]))[0];
  });

/** Calendar between two dates (defaults: this month). At most 1 year at a time. */
export const events = ({ from, to, category }) =>
  cache(`events:${from.toISOString()}:${to.toISOString()}:${category}`, async () => {
    const filter = { ...published, audience: 'public', startAt: { $lte: to }, endAt: { $gte: from } };
    if (category) filter.category = category;
    return eventDTOs(await CalendarEvent.find(filter).sort({ startAt: 1 }).limit(500).lean());
  });

export const albums = ({ year, page: pageNo, limit }) =>
  cache(`albums:${year}:${pageNo}:${limit}`, async () => {
    const filter = { ...published, forAlumni: false, ...(year ? { year } : {}) };
    const [rows, total, years] = await Promise.all([
      GalleryAlbum.find(filter).sort({ year: -1, eventDate: -1, order: 1 }).skip((pageNo - 1) * limit).limit(limit).lean(),
      GalleryAlbum.countDocuments(filter),
      GalleryAlbum.distinct('year', { ...published, forAlumni: false }),
    ]);
    return { items: await albumDTOs(rows), meta: { ...paginationMeta({ page: pageNo, limit }, total), years: years.sort((a, b) => b - a) } };
  });

export const album = (slug) =>
  cache(`album:${slug}`, async () => {
    const doc = await GalleryAlbum.findOne({ slug, ...published, forAlumni: false }).lean();
    if (!doc) throw notFound('Album not found');
    const items = await GalleryItem.find({ albumId: doc._id }).sort({ order: 1, createdAt: 1 }).lean();
    return { ...(await albumDTOs([doc]))[0], items: await itemDTOs(items) };
  });

export const videos = () =>
  cache('videos', async () => itemDTOs(await GalleryItem.find({ type: 'video', albumId: null }).sort({ order: 1, createdAt: -1 }).limit(200).lean()));

export const people = (type) =>
  cache(`people:${type}`, async () => personDTOs(await TeamMember.find({ active: true, ...(type ? { type } : {}) }).sort({ type: 1, order: 1, name: 1 }).lean()));

/** Disclosures grouped by section, in order. */
export const disclosures = () =>
  cache('disclosures', async () => {
    const rows = await disclosureDTOs(await PublicDisclosure.find({ active: true }).sort({ section: 1, order: 1 }).lean());
    const sections = new Map();
    for (const row of rows) {
      if (!sections.has(row.section)) sections.set(row.section, []);
      sections.get(row.section).push({ id: row.id, title: row.title, value: row.value, file: row.file });
    }
    return [...sections].map(([section, items]) => ({ section, items }));
  });

export const jobs = () => cache('jobs', async () => (await Job.find(openJobsFilter()).sort({ createdAt: -1 }).lean()).map(jobDTO));

export const job = (id) =>
  cache(`job:${id}`, async () => {
    const doc = await Job.findOne({ _id: id, ...openJobsFilter() }).lean();
    if (!doc) throw notFound('This job is no longer open', 'JOB_CLOSED');
    return jobDTO(doc);
  });

export const alumniStories = () =>
  cache('alumni-stories', async () => storyDTOs(await AlumniStory.find({ ...published, showOnPublicSite: true }).sort({ featured: -1, publishedAt: -1 }).limit(50).lean()));

/** Old URL → new URL map for the website's middleware. */
export const redirects = () =>
  cache('redirects', async () => (await UrlRedirect.find({ active: true }).select('from to code').lean()).map((r) => ({ from: r.from, to: r.to, code: r.code })));

/** Every public address with its last change date, for sitemap.xml. */
export const sitemap = () =>
  cache('sitemap', async () => {
    const [pages, posts, albums] = await Promise.all([
      Page.find({ ...published, 'seo.noIndex': { $ne: true } }).select('slug updatedAt').lean(),
      Post.find({ ...published, type: { $in: ['news', 'achievement', 'circular'] }, 'seo.noIndex': { $ne: true } }).select('type slug updatedAt').lean(),
      GalleryAlbum.find({ ...published, forAlumni: false }).select('slug updatedAt').lean(),
    ]);
    return [
      ...pages.map((p) => ({ path: `/${p.slug}`, lastmod: p.updatedAt })),
      ...posts.map((p) => ({ path: `/${p.type}/${p.slug}`, lastmod: p.updatedAt })),
      ...albums.map((a) => ({ path: `/gallery/${a.slug}`, lastmod: a.updatedAt })),
    ];
  });
