/** "Annual Day 2026!" → "annual-day-2026" */
export const slugify = (text) =>
  String(text ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100) || 'item';

/** First free slug: "annual-day", "annual-day-2", "annual-day-3"... (filter narrows the uniqueness scope). */
export async function uniqueSlug(Model, base, { filter = {}, excludeId } = {}) {
  const root = slugify(base);
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? root : `${root}-${n}`;
    const query = { ...filter, slug: candidate };
    if (excludeId) query._id = { $ne: excludeId };
    const taken = await Model.exists(query).setOptions({ withDeleted: true });
    if (!taken) return candidate;
  }
  return `${root}-${Date.now()}`;
}
