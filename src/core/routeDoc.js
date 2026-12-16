/**
 * Attach a description to a middleware so the route list (scripts/api-docs.js and the
 * access test) can read who may call a route and what it expects. Changes no behaviour.
 *   return describe(async (req, res, next) => { ... }, { auth: ['staff'] });
 */
export const describe = (fn, doc) => Object.assign(fn, { doc });
