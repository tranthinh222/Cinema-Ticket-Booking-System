import { ValidationError, validationDetails } from './validationError.js';

const sources = ['body', 'params', 'query'];

export function validate(schemas) {
  const entries = Object.entries(schemas);
  for (const [source, schema] of entries) {
    if (!sources.includes(source) || typeof schema?.safeParseAsync !== 'function') {
      throw new TypeError(`Expected a Zod schema for body, params or query: ${source}`);
    }
  }

  return async function validateRequest(req, res, next) {
    const parsed = {};
    const details = [];

    for (const [source, schema] of entries) {
      const result = await schema.safeParseAsync(req[source]);
      if (result.success) {
        parsed[source] = result.data;
      } else {
        details.push(...validationDetails(source, result.error.issues));
      }
    }

    if (details.length) return next(new ValidationError(details));
    res.locals.validated = { ...res.locals.validated, ...parsed };
    return next();
  };
}
