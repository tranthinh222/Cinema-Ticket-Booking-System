import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { generateOpenApiDocument } from '../src/openapi/document.js';

async function startServer(app) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    request: (path, init) => fetch(`${baseUrl}${path}`, init),
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('payment OpenAPI 3.1 document', () => {
  it('documents all payment endpoints, security schemes, and outgoing HMAC webhook contract', () => {
    const doc = generateOpenApiDocument({ serverUrl: 'http://localhost:3001/' });

    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info.title).toBe('Cinema Payment Service API');
    expect(doc.servers).toEqual([{ url: 'http://localhost:3001', description: 'Payment service' }]);

    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/health',
        '/payments',
        '/payments/{id}',
        '/payments/{id}/complete',
        '/payments/webhooks/retry',
      ]),
    );

    expect(doc.components.securitySchemes.InternalApiKey).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'x-api-key',
    });
    expect(doc.components.securitySchemes.CheckoutTokenQuery).toMatchObject({
      type: 'apiKey',
      in: 'query',
      name: 'token',
    });

    const createPayment = doc.paths['/payments'].post;
    expect(createPayment.security).toEqual([{ InternalApiKey: [] }]);
    expect(Object.keys(createPayment.responses)).toEqual(
      expect.arrayContaining(['200', '201', '400', '401', '409', '503']),
    );
    expect(doc.components.schemas.CreatePaymentRequest.properties).toHaveProperty('expiresAt');
    expect(doc.components.schemas.CreatePaymentRequest.properties.bookingId.maximum).toBe(2_147_483_647);
    expect(doc.components.schemas.CreatePaymentRequest.properties.amount.maximum).toBe(2_147_483_647);

    const getPayment = doc.paths['/payments/{id}'].get;
    expect(getPayment.security).toEqual([{ InternalApiKey: [] }, { CheckoutTokenQuery: [] }]);

    const completePayment = doc.paths['/payments/{id}/complete'].post;
    expect(completePayment.security).toEqual([{ CheckoutTokenQuery: [] }, {}]);
    expect(Object.keys(completePayment.requestBody.content)).toEqual(
      expect.arrayContaining(['application/json', 'application/x-www-form-urlencoded']),
    );
    expect(Object.keys(completePayment.responses)).toEqual(
      expect.arrayContaining(['200', '303', '400', '403', '404', '409', '503']),
    );

    const webhookOp = doc.webhooks?.paymentOutcome?.post;
    expect(webhookOp).toBeTruthy();
    const headerNames = webhookOp.parameters.map((param) => param.name);
    expect(headerNames).toEqual(
      expect.arrayContaining(['x-webhook-signature', 'x-webhook-timestamp', 'x-webhook-id']),
    );
    expect(webhookOp.requestBody.content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/OutgoingPaymentWebhookPayload',
    });
    expect(doc.components.schemas.OutgoingPaymentWebhookPayload.properties).toHaveProperty('event_id');
  });
});

describe('payment documentation endpoints', () => {
  let server;

  beforeAll(async () => {
    server = await startServer(createApp({ logLevel: 'silent', publicBaseUrl: 'http://localhost:3001' }));
  });

  afterAll(async () => {
    await server.close();
  });

  it('serves OpenAPI JSON at /openapi.json', async () => {
    const res = await server.request('/openapi.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');

    const body = await res.json();
    expect(body.openapi).toBe('3.1.0');
    expect(body.paths['/payments'].post).toBeTruthy();
    expect(body.webhooks?.paymentOutcome?.post).toBeTruthy();
  });

  it('redirects /docs to /docs/ and serves Swagger UI HTML and assets', async () => {
    const redirectRes = await server.request('/docs', { redirect: 'manual' });
    expect(redirectRes.status).toBe(302);
    expect(redirectRes.headers.get('location')).toBe('/docs/');

    const htmlRes = await server.request('/docs/');
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toContain('text/html');
    const html = await htmlRes.text();
    expect(html).toContain('swagger-ui');

    const initRes = await server.request('/docs/swagger-ui-init.js');
    expect(initRes.status).toBe(200);
    const initScript = await initRes.text();
    expect(initScript).toContain('../openapi.json');

    const cssRes = await server.request('/docs/swagger-ui.css');
    expect(cssRes.status).toBe(200);
  });

  it('honors err.status and err.code in errorHandler for 503 documentation errors', () => {
    let statusCode;
    let payload;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        payload = body;
        return this;
      },
    };
    const err = Object.assign(new Error('Documentation dependencies are unavailable'), {
      status: 503,
      code: 'DOCS_UNAVAILABLE',
    });

    errorHandler(err, {}, res, () => {});
    expect(statusCode).toBe(503);
    expect(payload).toEqual({
      error: {
        code: 'DOCS_UNAVAILABLE',
        message: 'Documentation dependencies are unavailable',
      },
    });
  });
});
