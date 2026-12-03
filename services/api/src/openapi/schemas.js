import { z } from 'zod';

export const apiErrorSchema = z.object({
  error: z.string(),
});

export const validationErrorSchema = apiErrorSchema.extend({
  code: z.literal('VALIDATION_ERROR'),
  details: z.array(z.object({
    source: z.enum(['body', 'params', 'query']),
    code: z.string(),
  })),
});

export const invalidJsonErrorSchema = apiErrorSchema.extend({
  code: z.literal('INVALID_JSON'),
});

export const rootResponseSchema = z.object({ message: z.literal('Cinema API is running') });
export const healthResponseSchema = z.object({ status: z.literal('ok') });

export function jsonResponse(description, schema) {
  return { description, content: { 'application/json': { schema } } };
}
