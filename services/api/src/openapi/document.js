import { extendZodWithOpenApi, OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { paginationMetadataSchema } from '../middlewares/paginate.js';
import {
  apiErrorSchema,
  healthResponseSchema,
  invalidJsonErrorSchema,
  jsonResponse,
  rootResponseSchema,
  validationErrorSchema,
} from './schemas.js';

extendZodWithOpenApi(z);

export function generateOpenApiDocument(registerModules = []) {
  const registry = new OpenAPIRegistry();
  // Zod 4 metadata also works on schemas built before the OpenAPI extension was installed.
  const shared = {
    apiError: apiErrorSchema.meta({ id: 'ApiError' }),
    validationError: validationErrorSchema.meta({ id: 'ValidationError' }),
    invalidJson: invalidJsonErrorSchema.meta({ id: 'InvalidJsonError' }),
    pagination: paginationMetadataSchema.meta({ id: 'PaginationMetadata' }),
  };
  const rootResponse = rootResponseSchema.meta({ id: 'RootResponse' });
  const healthResponse = healthResponseSchema.meta({ id: 'HealthResponse' });
  registry.registerPath({
    method: 'get',
    path: '/',
    summary: 'Check that the API is running',
    responses: { 200: jsonResponse('API is running', rootResponse) },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/health',
    summary: 'Check API health',
    responses: { 200: jsonResponse('API is healthy', healthResponse) },
  });

  for (const register of registerModules) register(registry, shared);

  const schemas = [...Object.values(shared), rootResponse, healthResponse]
    .map((schema) => ({ type: 'schema', schema }));
  return new OpenApiGeneratorV31([...schemas, ...registry.definitions]).generateDocument({
    openapi: '3.1.0',
    info: { title: 'Cinema Ticket Booking API', version: '1.0.0' },
  });
}
