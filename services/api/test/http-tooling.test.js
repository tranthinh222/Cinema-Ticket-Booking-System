import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { z } from 'zod';
import app from '../src/app.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { createPaginationMetadata, paginate } from '../src/middlewares/paginate.js';
import { validate } from '../src/middlewares/validate.js';
import { createDocumentationRouter } from '../src/openapi/router.js';

async function serve(application, t) {
  const server = application.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  return (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
}

function postJson(request, path, body) {
  return request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

test('validation parses body, params and query with Express 5', async (t) => {
  const fixture = express();
  fixture.use(express.json());
  fixture.post('/items/:id', validate({
    body: z.object({ name: z.string().trim().min(1) }),
    params: z.object({ id: z.coerce.number().int().positive() }),
    query: z.object({ mode: z.enum(['brief', 'full']) }),
  }), (req, res) => {
    res.json({ validated: res.locals.validated, originalQuery: req.query });
  });
  fixture.use(errorHandler);
  const request = await serve(fixture, t);

  const accepted = await postJson(request, '/items/3?mode=brief', '{"name":"  Example  ","extra":true}');
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), {
    validated: { body: { name: 'Example' }, params: { id: 3 }, query: { mode: 'brief' } },
    originalQuery: { mode: 'brief' },
  });

  const rejected = await postJson(request, '/items/0?mode=private-example', '{"name":25}');
  assert.equal(rejected.status, 400);
  const payload = await rejected.json();
  assert.equal(payload.error, 'Invalid request');
  assert.equal(payload.code, 'VALIDATION_ERROR');
  assert.deepEqual(payload.details.map(({ source }) => source), ['body', 'params', 'query']);
  assert.doesNotMatch(JSON.stringify(payload), /private-example/);

  for (const body of [undefined, '{}', '{"name":"   "}']) {
    const response = await postJson(request, '/items/3?mode=brief', body);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'VALIDATION_ERROR');
  }
});

test('pagination provides defaults, offset and metadata, and rejects invalid input', async (t) => {
  const fixture = express();
  fixture.get('/items', paginate, (req, res) => res.json(createPaginationMetadata(res.locals.pagination, 43)));
  fixture.use(errorHandler);
  const request = await serve(fixture, t);
  const defaults = await request('/items');
  assert.equal(defaults.status, 200);
  assert.deepEqual(await defaults.json(), { page: 1, limit: 20, offset: 0, total: 43, totalPages: 3 });

  const valid = await request('/items?page=3&limit=10');
  assert.equal(valid.status, 200);
  assert.deepEqual(await valid.json(), { page: 3, limit: 10, offset: 20, total: 43, totalPages: 5 });
  const maximum = await request('/items?page=9007199254740991&limit=1');
  assert.equal(maximum.status, 200);
  assert.equal((await maximum.json()).offset, Number.MAX_SAFE_INTEGER - 1);
  for (const query of [
    'limit=101', 'page=-1', 'limit=-2', 'page=0', 'limit=0', 'page=1.5', 'limit=1.0',
    'page=9007199254740992', 'page=9007199254740991&limit=2', 'page=1e3', 'page=',
    'limit=5&limit=6',
  ]) {
    const response = await request(`/items?${query}`);
    assert.equal(response.status, 400, query);
    assert.equal((await response.json()).code, 'VALIDATION_ERROR', query);
  }
  assert.deepEqual(createPaginationMetadata({ page: 1, limit: 20, offset: 0 }, 0), {
    page: 1, limit: 20, offset: 0, total: 0, totalPages: 0,
  });
  assert.throws(() => createPaginationMetadata({ page: 1, limit: 20, offset: 0 }, -1), TypeError);
});

test('error handler preserves public HTTP errors and masks parser and server details', async (t) => {
  const fixture = express();
  fixture.use(express.json());
  fixture.post('/', (req, res) => res.sendStatus(204));
  fixture.get('/missing', (req, res, next) => next(Object.assign(new Error('Record not found'), { status: 404 })));
  fixture.get('/failed', async () => { throw new Error('internal test marker'); });
  fixture.use(errorHandler);
  const request = await serve(fixture, t);

  const malformed = await postJson(request, '/', '{"private-example":');
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: 'Invalid JSON body', code: 'INVALID_JSON' });
  const missing = await request('/missing');
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'Record not found' });
  const failed = await request('/failed');
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: 'Internal Server Error' });
});

const optionalPackages = ['@asteasolutions/zod-to-openapi', 'swagger-ui-express'];
const absent = optionalPackages.filter((name) => {
  try {
    import.meta.resolve(name);
    return false;
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    return true;
  }
});

test('existing routes work and /docs redirects to its asset directory', async (t) => {
  const request = await serve(app, t);
  assert.deepEqual(await (await request('/')).json(), { message: 'Cinema API is running' });
  assert.deepEqual(await (await request('/api/health')).json(), { status: 'ok' });
  const redirect = await request('/docs', { redirect: 'manual' });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), '/docs/');
  const endpoints = { '@asteasolutions/zod-to-openapi': '/openapi.json', 'swagger-ui-express': '/docs/' };
  for (const name of absent) {
    const response = await request(endpoints[name]);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Service Unavailable' });
  }
});

test('OpenAPI documents existing routes and accepts module registrations', {
  skip: absent.includes('@asteasolutions/zod-to-openapi') && 'Install @asteasolutions/zod-to-openapi to verify generation',
}, async (t) => {
  const request = await serve(app, t);
  const response = await request('/openapi.json');
  assert.equal(response.status, 200);
  const { openapi, paths, components } = await response.json();
  assert.equal(openapi, '3.1.0');
  assert.deepEqual(Object.keys(paths).sort(), [
    '/',
    '/api/admin/bookings',
    '/api/admin/bookings/{id}',
    '/api/admin/bookings/{id}/manual-refund',
    '/api/admin/users',
    '/api/admin/users/{id}',
    '/api/assistant/chat',
    '/api/auth/forgot-password',
    '/api/auth/google',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/auth/me',
    '/api/auth/refresh',
    '/api/auth/register',
    '/api/auth/resend-verification',
    '/api/auth/reset-password',
    '/api/auth/verify-email',
    '/api/bookings',
    '/api/bookings/mine',
    '/api/bookings/mine/{code}/cancel',
    '/api/check-in',
    '/api/check-in/lookup',
    '/api/cinemas',
    '/api/cinemas/{cinemaId}',
    '/api/cinemas/{cinemaId}/rooms',
    '/api/cinemas/{cinemaId}/rooms/{roomId}',
    '/api/cinemas/{cinemaId}/rooms/{roomId}/seats',
    '/api/cinemas/{cinemaId}/rooms/{roomId}/seats/{seatId}',
    '/api/combos',
    '/api/combos/{id}',
    '/api/guest-bookings/{code}',
    '/api/guest-bookings/{code}/cancel',
    '/api/health',
    '/api/holds/{id}',
    '/api/showtimes',
    '/api/showtimes/{id}',
    '/api/showtimes/{id}/attendees',
    '/api/showtimes/{id}/holds',
    '/api/showtimes/{id}/seats',
    '/api/ticket-prices',
    '/api/ticket-prices/{id}',
    '/api/users/me',
    '/api/users/me/password',
    '/api/webhooks/payment',
  ]);
  for (const path of ['/api/admin/bookings', '/api/admin/bookings/{id}']) {
    assert.deepEqual(Object.keys(paths[path]), ['get']);
    const operation = paths[path].get;
    assert.deepEqual(operation.security, [{ bearerAuth: [] }]);
    for (const status of [200, 400, 401, 403]) assert.ok(operation.responses[status]);
  }
  assert.ok(paths['/api/admin/bookings/{id}'].get.responses[404]);
  const bookingQuery = paths['/api/admin/bookings'].get.parameters;
  assert.deepEqual(bookingQuery.map(({ name }) => name).sort(), ['cinema_id', 'code', 'limit', 'page', 'refund', 'status']);
  assert.equal(bookingQuery.find(({ name }) => name === 'limit').schema.maximum, 100);
  assert.deepEqual(bookingQuery.find(({ name }) => name === 'status').schema.enum,
    ['pending', 'confirmed', 'cancelled', 'expired']);
  assert.ok(components.schemas.AdminBookingDetail);
  assert.match(JSON.stringify(components.schemas.AdminBookingDetail), /refunded_at/);
  // The default app mounts cinema writes behind admin sign-in.
  for (const [path, operations] of Object.entries(paths)) {
    if (!path.startsWith('/api/cinemas')) continue;
    for (const [method, operation] of Object.entries(operations)) {
      assert.equal(Boolean(operation.security), method !== 'get', `${method} ${path}`);
    }
  }
  for (const schema of ['RootResponse', 'HealthResponse', 'ApiError', 'ValidationError', 'InvalidJsonError', 'PaginationMetadata']) {
    assert.ok(components.schemas[schema], schema);
  }

  const fixture = express();
  fixture.get('/items/:id', validate({ params: z.object({ id: z.string() }) }), (req, res) => res.sendStatus(204));
  fixture.use(createDocumentationRouter([(registry, shared) => {
    registry.registerPath({
      method: 'get',
      path: '/items/{id}',
      request: { params: z.object({ id: z.string() }) },
      responses: {
        204: { description: 'Success' },
        400: { description: 'Invalid request', content: { 'application/json': { schema: shared.validationError } } },
      },
    });
  }]));
  const fixtureRequest = await serve(fixture, t);
  const moduleDoc = await (await fixtureRequest('/openapi.json')).json();
  assert.equal(moduleDoc.paths['/items/{id}'].get.parameters[0].name, 'id');
  assert.equal(await (await fixtureRequest('/items/3')).status, 204);
});

test('Swagger UI serves HTML, assets and links to the OpenAPI document', {
  skip: absent.length > 0 && 'Install documentation dependencies to verify Swagger UI',
}, async (t) => {
  const request = await serve(app, t);
  const html = await request('/docs/');
  assert.equal(html.status, 200);
  assert.match(await html.text(), /Swagger UI/);
  const script = await request('/docs/swagger-ui-init.js');
  assert.equal(script.status, 200);
  assert.match(await script.text(), /\.\.\/openapi\.json/);
  assert.equal((await request('/docs/swagger-ui.css')).status, 200);
  assert.equal((await request('/openapi.json')).status, 200);
});
