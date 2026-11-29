import { Router } from 'express';
import authenticate from '../../core/middlewares/authenticate.js';
import authorize from '../../core/middlewares/authorize.js';
import validate from '../../core/middlewares/validate.js';
import { mountCrud } from '../../core/crud.js';
import { PERMISSIONS as P } from '../../core/permissions.js';
import { idParams } from '../../core/validators.js';
import * as v from './content.validation.js';
import * as c from './content.controller.js';

const staff = authenticate('staff');

// ── /admin/posts ──
export const postRouter = Router().use(staff, authorize(P.POSTS_WRITE));
postRouter.post('/:id/publish', validate({ params: idParams }), c.posts.publish);
postRouter.post('/:id/unpublish', validate({ params: idParams }), c.posts.unpublish);
mountCrud(postRouter, c.posts, {
  validate,
  idParams,
  listQuery: v.listPostsQuery,
  createSchema: v.createPostSchema,
  updateSchema: v.updatePostSchema,
});

// ── /admin/events ──
export const eventRouter = mountCrud(Router().use(staff, authorize(P.EVENTS_WRITE)), c.events, {
  validate,
  idParams,
  listQuery: v.listEventsQuery,
  createSchema: v.createEventSchema,
  updateSchema: v.updateEventSchema,
});

// ── /admin/people ──
export const peopleRouter = mountCrud(Router().use(staff, authorize(P.CONTENT_WRITE)), c.people, {
  validate,
  idParams,
  listQuery: v.listPeopleQuery,
  createSchema: v.createPersonSchema,
  updateSchema: v.updatePersonSchema,
});

// ── /admin/disclosures ──
export const disclosureRouter = mountCrud(Router().use(staff, authorize(P.CONTENT_WRITE)), c.disclosures, {
  validate,
  idParams,
  createSchema: v.createDisclosureSchema,
  updateSchema: v.updateDisclosureSchema,
});
