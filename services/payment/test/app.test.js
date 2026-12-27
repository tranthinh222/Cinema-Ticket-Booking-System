import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';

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

describe('payment app', () => {
  let server;

  beforeAll(async () => {
    server = await startServer(createApp({ logLevel: 'silent' }));
  });

  afterAll(async () => {
    await server.close();
  });

  it('GET /health returns 200 ok', async () => {
    const res = await server.request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', service: 'payment' });
  });

  it('sets helmet security headers and hides x-powered-by', async () => {
    const res = await server.request('/health');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-powered-by')).toBeNull();
  });

  it('generates an x-request-id header when missing', async () => {
    const res = await server.request('/health');
    const requestId = res.headers.get('x-request-id');
    expect(requestId).toBeTruthy();
    expect(requestId.length).toBeGreaterThanOrEqual(16);
  });

  it('propagates incoming x-request-id header', async () => {
    const res = await server.request('/health', {
      headers: { 'x-request-id': 'trace-ctbs-123456' },
    });
    expect(res.headers.get('x-request-id')).toBe('trace-ctbs-123456');
  });

  it('returns 404 JSON for unknown routes', async () => {
    const res = await server.request('/unknown-route');
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('returns 400 INVALID_JSON for malformed JSON body', async () => {
    const res = await server.request('/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"broken": ',
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('INVALID_JSON');
  });

  it('returns 413 PAYLOAD_TOO_LARGE when JSON exceeds 100kb', async () => {
    const oversized = JSON.stringify({ data: 'a'.repeat(110 * 1024) });
    const res = await server.request('/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: oversized,
    });
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('GET /health returns 503 when the database is unreachable', async () => {
    const db = {
      raw: async () => {
        throw new Error('connection refused');
      },
    };
    const failing = await startServer(createApp({ db, logLevel: 'silent' }));
    try {
      const res = await failing.request('/health');
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ status: 'error', database: 'unreachable' });
    } finally {
      await failing.close();
    }
  });
});

describe('loadEnv', () => {
  it('applies default configuration values', () => {
    const env = loadEnv({});
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3001);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.DB_NAME).toBe('cinema_payment');
    expect(env.API_WEBHOOK_URL).toBe('http://localhost:3000/api/webhooks/payment');
  });

  it('accepts optional DATABASE_URL and server-to-server security keys', () => {
    const validSha256Hex = 'a'.repeat(64);
    const env = loadEnv({
      DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/cinema_payment',
      INTERNAL_API_KEY_HASH: validSha256Hex,
      WEBHOOK_HMAC_SECRET: 'hmac-secret-placeholder-1234',
      INTERNAL_ED25519_PUBLIC_KEY: 'ed25519-public-key-123456',
      ALLOWED_RETURN_ORIGINS: 'http://localhost:5173,https://app.example.com',
    });
    expect(env.DATABASE_URL).toBe('postgres://postgres:postgres@localhost:5432/cinema_payment');
    expect(env.INTERNAL_API_KEY_HASH).toBe(validSha256Hex);
    expect(env.WEBHOOK_HMAC_SECRET).toBe('hmac-secret-placeholder-1234');
    expect(env.INTERNAL_ED25519_PUBLIC_KEY).toBe('ed25519-public-key-123456');
    expect(env.ALLOWED_RETURN_ORIGINS).toBe('http://localhost:5173,https://app.example.com');
  });

  it('rejects invalid PORT, DATABASE_URL, or API_WEBHOOK_URL', () => {
    expect(() => loadEnv({ PORT: 'not-a-number' })).toThrow(/PORT/);
    expect(() => loadEnv({ DATABASE_URL: 'not-a-url' })).toThrow(/DATABASE_URL/);
    expect(() => loadEnv({ API_WEBHOOK_URL: 'not-a-url' })).toThrow(/API_WEBHOOK_URL/);
    expect(() => loadEnv({ PUBLIC_PAYMENT_URL: 'ftp://localhost:3001' })).toThrow(/PUBLIC_PAYMENT_URL/);
  });

  it('rejects short or non-hex security keys and invalid webhook attempt caps', () => {
    expect(() => loadEnv({ WEBHOOK_HMAC_SECRET: 'short' })).toThrow(/WEBHOOK_HMAC_SECRET/);
    expect(() => loadEnv({ INTERNAL_API_KEY_HASH: 'short' })).toThrow(/INTERNAL_API_KEY_HASH/);
    expect(() => loadEnv({ INTERNAL_API_KEY_HASH: 'not-hex-digest-at-all' })).toThrow(/INTERNAL_API_KEY_HASH/);
    expect(() => loadEnv({ WEBHOOK_MAX_ATTEMPTS: '5', WEBHOOK_MAX_TOTAL_ATTEMPTS: '3' })).toThrow(
      /WEBHOOK_MAX_TOTAL_ATTEMPTS/,
    );
  });
});

describe('payment request logging', () => {
  it('redacts the internal API key and authorization headers', async () => {
    const lines = [];
    const logStream = { write: (line) => { lines.push(line); } };
    const server = await startServer(createApp({ logLevel: 'info', logStream }));
    try {
      await server.request('/health', {
        headers: { 'x-api-key': 'leak-me-api-key', authorization: 'Bearer leak-me-token' },
      });
    } finally {
      await server.close();
    }
    const output = lines.join('');
    expect(output).toContain('[REDACTED]');
    expect(output).not.toContain('leak-me-api-key');
    expect(output).not.toContain('leak-me-token');
  });
});
