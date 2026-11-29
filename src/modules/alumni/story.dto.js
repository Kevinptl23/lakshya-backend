import { Alumni } from '../../models/index.js';
import { fileUrlMap } from '../media/file.service.js';

/** Alumni spotlight stories (used by the admin panel, the alumni portal and the public website). */
export async function storyDTOs(stories) {
  const [files, people] = await Promise.all([
    fileUrlMap(stories.map((s) => s.image)),
    Alumni.find({ _id: { $in: stories.map((s) => s.alumniId).filter(Boolean) } }).select('name batchYear').lean(),
  ]);
  const byId = new Map(people.map((a) => [String(a._id), { id: a._id, name: a.name, batchYear: a.batchYear }]));
  return stories.map((s) => ({
    id: s._id,
    title: s.title,
    slug: s.slug,
    body: s.body ?? '',
    image: s.image ? files.get(String(s.image)) ?? null : null,
    alumni: s.alumniId ? byId.get(String(s.alumniId)) ?? null : null,
    featured: s.featured,
    showOnPublicSite: s.showOnPublicSite,
    status: s.status,
    publishedAt: s.publishedAt ?? null,
  }));
}
