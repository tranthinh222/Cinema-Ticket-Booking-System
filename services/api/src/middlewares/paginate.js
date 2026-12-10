import { z } from 'zod';
import { ValidationError, validationDetails } from './validationError.js';

const defaultPage = 1;
const defaultLimit = 20;
const maxLimit = 100;

function positiveInteger(maximum) {
  return z.preprocess(
    (value) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value,
    z.number().int().min(1).max(maximum),
  );
}

export const paginationQuerySchema = z.object({
  page: positiveInteger(Number.MAX_SAFE_INTEGER).default(defaultPage),
  limit: positiveInteger(maxLimit).default(defaultLimit),
}).refine(({ page, limit }) => Number.isSafeInteger((page - 1) * limit), {
  path: ['page'],
  message: 'Offset exceeds the safe integer range',
});

export const paginationMetadataSchema = z.object({
  page: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  limit: z.number().int().min(1).max(maxLimit),
  offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  total: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  totalPages: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export function paginate(req, res, next) {
  const result = paginationQuerySchema.safeParse(req.query);
  if (!result.success) {
    return next(new ValidationError(validationDetails('query', result.error.issues)));
  }

  const { page, limit } = result.data;
  res.locals.pagination = { page, limit, offset: (page - 1) * limit };
  return next();
}

export function createPaginationMetadata({ page, limit, offset }, total) {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new TypeError('Pagination total must be a non-negative safe integer');
  }
  return { page, limit, offset, total, totalPages: Math.ceil(total / limit) };
}
