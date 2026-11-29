import { audit } from './audit.js';
import { invalidate } from './cache.js';
import { notFound } from './errors.js';
import { paginationMeta } from './http.js';

/**
 * Standard list / get / create / update / delete for simple admin content
 * (people, disclosures, banners, events...). Every write is audit-logged and clears
 * the public cache. Modules add their own rules with the `hooks`:
 *
 *   const people = createCrud({
 *     Model: TeamMember, name: 'team_member', label: 'Person',
 *     toDTO, cacheTags: ['cms'],
 *     hooks: { beforeSave: async (data, existing) => data },
 *   });
 */
export function createCrud({ Model, name, label, toDTO = (d) => d, cacheTags = ['cms'], hooks = {} }) {
  const entity = Model.modelName;

  async function findOrFail(id) {
    const doc = await Model.findById(id);
    if (!doc) throw notFound(`${label} not found`);
    return doc;
  }

  const many = async (docs) => (hooks.toDTOs ? hooks.toDTOs(docs) : docs.map(toDTO));
  const one = async (doc) => (await many([doc.toObject ? doc.toObject() : doc]))[0];

  return {
    findOrFail,

    async list({ filter = {}, sort = { createdAt: -1 }, page, limit } = {}) {
      const query = Model.find(filter).sort({ ...sort, _id: 1 }).lean();
      if (!page) return { items: await many(await query) };
      const [docs, total] = await Promise.all([query.skip((page - 1) * limit).limit(limit), Model.countDocuments(filter)]);
      return { items: await many(docs), meta: paginationMeta({ page, limit }, total) };
    },

    async get(id) {
      return one(await findOrFail(id));
    },

    async create(data, ctx) {
      const prepared = hooks.beforeSave ? await hooks.beforeSave(data, null, ctx) : data;
      const doc = await Model.create({ ...prepared, createdBy: ctx.actor.id, updatedBy: ctx.actor.id });
      await audit(ctx, { action: `${name}.create`, entity, entityId: doc._id, after: doc });
      await invalidate(...cacheTags);
      return one(doc);
    },

    async update(id, data, ctx) {
      const doc = await findOrFail(id);
      const before = doc.toObject();
      const prepared = hooks.beforeSave ? await hooks.beforeSave(data, doc, ctx) : data;
      doc.set({ ...prepared, updatedBy: ctx.actor.id });
      await doc.save();
      await audit(ctx, { action: `${name}.update`, entity, entityId: doc._id, before, after: doc });
      await invalidate(...cacheTags);
      return one(doc);
    },

    async remove(id, ctx) {
      const doc = await findOrFail(id);
      if (hooks.beforeDelete) await hooks.beforeDelete(doc);
      if (typeof doc.softDelete === 'function') await doc.softDelete(ctx.actor.id);
      else await doc.deleteOne();
      await audit(ctx, { action: `${name}.delete`, entity, entityId: doc._id, before: doc });
      await invalidate(...cacheTags);
    },
  };
}

/** Express handlers for a crud service (thin controllers). */
export function crudController(service, { listQuery = () => ({}) } = {}) {
  return {
    list: async (req, res) => {
      const { items, meta } = await service.list(listQuery(req.valid?.query ?? {}));
      res.json({ success: true, data: items, ...(meta ? { meta } : {}) });
    },
    get: async (req, res) => res.json({ success: true, data: await service.get(req.valid.params.id) }),
    create: async (req, res) => res.status(201).json({ success: true, data: await service.create(req.valid.body, ctxOf(req)) }),
    update: async (req, res) => res.json({ success: true, data: await service.update(req.valid.params.id, req.valid.body, ctxOf(req)) }),
    remove: async (req, res) => {
      await service.remove(req.valid.params.id, ctxOf(req));
      res.json({ success: true, data: { message: 'Deleted' } });
    },
  };
}

const ctxOf = (req) => ({ actor: req.auth, ip: req.ip, requestId: req.id, userAgent: req.get('user-agent') });

/**
 * Mount the five standard routes on a router that already has authenticate/authorize:
 *   GET /  GET /:id  POST /  PATCH /:id  DELETE /:id
 */
export function mountCrud(router, controller, { validate, idParams, listQuery, createSchema, updateSchema }) {
  router.get('/', listQuery ? validate({ query: listQuery }) : (_req, _res, next) => next(), controller.list);
  router.get('/:id', validate({ params: idParams }), controller.get);
  router.post('/', validate({ body: createSchema }), controller.create);
  router.patch('/:id', validate({ params: idParams, body: updateSchema }), controller.update);
  router.delete('/:id', validate({ params: idParams }), controller.remove);
  return router;
}
