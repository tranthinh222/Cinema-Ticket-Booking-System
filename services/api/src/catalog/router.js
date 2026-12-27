import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middlewares/validate.js';
import { paginate, paginationQuerySchema } from '../middlewares/paginate.js';
import { jsonResponse } from '../openapi/schemas.js';
import { catalogs, idParams } from './schemas.js';
import { catalogError, createCatalogStore } from './store.js';

export function createCatalogModule(database, access) {
  const router = Router();
  const documentation = [];
  if (access !== undefined && (typeof access?.authenticate !== 'function' || typeof access?.authorize !== 'function')) {
    throw new TypeError('Catalog writes require authenticate and authorize middleware');
  }
  for (const catalog of catalogs) {
    const store = createCatalogStore(database, catalog);
    const item = catalog.path + '/:id';
    const operations = [
      { method: 'get', path: catalog.path, action: 'list', query: catalog.filters },
      { method: 'get', path: item, action: 'get', params: idParams },
      { method: 'post', path: catalog.path, action: 'create', body: catalog.input, status: 201 },
      { method: 'patch', path: item, action: 'update', params: idParams, body: catalog.patch },
      { method: 'delete', path: item, action: 'remove', params: idParams, status: 204 },
    ];
    for (const { method, path, action, status = 200, ...schemas } of operations) {
      const write = method !== 'get';
      if (write && !access) continue;
      const guards = write ? [access.authenticate, access.authorize] : [];
      router[method](path, ...guards, validate(schemas), ...(schemas.query ? [paginate] : []), async (req, res) => {
        try {
          const result = await store[action](res.locals.validated, res.locals.pagination);
          if (status === 204) return res.status(status).end();
          res.status(status).json(result);
        } catch (cause) {
          throw catalogError(cause);
        }
      });
      documentation.push((registry, shared) => {
        const request = {};
        const output = schemas.query ? z.object({ data: z.array(catalog.output), pagination: shared.pagination }) : catalog.output;
        const responses = {
          [status]: status === 204 ? { description: 'Deleted' } : jsonResponse('Success', output),
          400: jsonResponse('Invalid request', schemas.body ? z.union([shared.validationError, shared.invalidJson]) : shared.validationError),
        };
        if (schemas.query) request.query = paginationQuerySchema.safeExtend(schemas.query.shape);
        if (schemas.params) {
          request.params = schemas.params;
          responses[404] = jsonResponse('Resource not found', shared.apiError);
        }
        if (schemas.body) request.body = { required: true, content: { 'application/json': { schema: schemas.body } } };
        if (write) {
          responses[401] = { description: 'Authentication required' };
          responses[403] = { description: 'Admin permission required' };
          responses[409] = jsonResponse('Duplicate or reference conflict', shared.apiError);
        }
        registry.registerPath({ method, path: '/api' + path.replace(':id', '{id}'), tags: [catalog.tag],
          summary: action + ' ' + catalog.tag.toLowerCase(), request, responses,
          ...(write && { security: [{ bearerAuth: [] }] }) });
      });
    }
  }
  return { router, documentation };
}
