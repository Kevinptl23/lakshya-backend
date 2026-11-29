import { ok } from '../../core/http.js';
import { actionContext } from '../../core/audit.js';
import { crudController } from '../../core/crud.js';
import * as content from './content.service.js';

const listWith = (fn) => async (req, res) => {
  const { items, meta } = await fn(req.valid.query);
  return ok(res, items, meta ? { meta } : undefined);
};

export const posts = {
  ...crudController(content.posts),
  list: listWith(content.listPosts),
  publish: async (req, res) => ok(res, await content.setPostStatus(req.valid.params.id, 'published', actionContext(req))),
  unpublish: async (req, res) => ok(res, await content.setPostStatus(req.valid.params.id, 'draft', actionContext(req))),
};

export const events = { ...crudController(content.events), list: listWith(content.listEvents) };
export const people = { ...crudController(content.people), list: listWith(content.listPeople) };
export const disclosures = crudController(content.disclosures, { listQuery: () => ({ sort: { section: 1, order: 1 } }) });
