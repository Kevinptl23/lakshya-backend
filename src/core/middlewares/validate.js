import { badRequest } from '../errors.js';
import { describe } from '../routeDoc.js';

const formatIssues = (issues, location) =>
  issues.map((i) => ({ field: [location, ...i.path].join('.'), message: i.message }));

/**
 * Validate request parts with zod schemas.
 *   router.post('/', validate({ body: createSchema, query: listSchema }), controller)
 * Clean values are placed on req.valid.body / req.valid.query / req.valid.params
 * (Express 5 does not allow overwriting req.query). req.body is also replaced.
 */
export default function validate(schemas) {
  return describe((req, _res, next) => {
    req.valid = req.valid ?? {};
    const issues = [];

    for (const location of ['params', 'query', 'body']) {
      const schema = schemas[location];
      if (!schema) continue;
      const result = schema.safeParse(req[location] ?? {});
      if (result.success) {
        req.valid[location] = result.data;
        if (location === 'body') req.body = result.data;
      } else {
        issues.push(...formatIssues(result.error.issues, location));
      }
    }

    if (issues.length) return next(badRequest('Please check the highlighted fields', 'VALIDATION_ERROR', issues));
    next();
  }, { schemas });
}
