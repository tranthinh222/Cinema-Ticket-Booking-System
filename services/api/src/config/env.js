import { createPrivateKey } from 'node:crypto';
import { z } from 'zod';

function isEd25519PrivateKey(pem) {
  try {
    return createPrivateKey(pem).asymmetricKeyType === 'ed25519';
  } catch {
    return false;
  }
}

// Access token settings. The secret signs every JWT, so it must come from the
// environment (never from source code) and be at least 32 bytes long (spec 3.1).
const authEnvSchema = z.object({
  JWT_ACCESS_SECRET: z
    .string({ error: 'JWT_ACCESS_SECRET is required' })
    .refine((value) => Buffer.byteLength(value, 'utf8') >= 32, 'JWT_ACCESS_SECRET must be at least 32 bytes'),
  JWT_ISSUER: z.string().trim().min(1).default('cinema-api'),
  JWT_AUDIENCE: z.string().trim().min(1).default('cinema-client'),
});

// Calls to the notification service, and the public client URL used in email links.
const notificationEnvSchema = z.object({
  NOTIFICATION_SERVICE_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:3002'),
  NOTIFICATION_API_KEY: z
    .string({ error: 'NOTIFICATION_API_KEY is required' })
    .min(16, 'NOTIFICATION_API_KEY must be at least 16 characters'),
  CLIENT_ORIGIN: z.url({ protocol: /^https?$/ }).default('http://localhost:5173'),
  // Ed25519 key (PKCS8 PEM, literal "\n" allowed) that signs service tokens for the
  // notification service. Optional: without it only the API key is sent.
  SERVICE_TOKEN_PRIVATE_KEY: z
    .string()
    .optional()
    .transform((value) => value?.replace(/\\n/g, '\n').trim() || undefined)
    .refine((value) => value === undefined || isEd25519PrivateKey(value), 'SERVICE_TOKEN_PRIVATE_KEY must be an Ed25519 private key in PEM format'),
  SERVICE_TOKEN_ISSUER: z.string().trim().min(1).default('cinema-api'),
  NOTIFICATION_SERVICE_TOKEN_AUDIENCE: z.string().trim().min(1).default('cinema-notification'),
});

// Calls to the payment service (server-to-server transaction creation).
const paymentEnvSchema = z.object({
  PAYMENT_SERVICE_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:3001'),
  PAYMENT_INTERNAL_API_KEY: z
    .string({ error: 'PAYMENT_INTERNAL_API_KEY is required' })
    .min(8, 'PAYMENT_INTERNAL_API_KEY must be at least 8 characters'),
  CLIENT_ORIGIN: z.url({ protocol: /^https?$/ }).default('http://localhost:5173'),
});

// Incoming webhooks from the payment service (HMAC-SHA256 verification).
const webhookEnvSchema = z.object({
  WEBHOOK_HMAC_SECRET: z
    .string({ error: 'WEBHOOK_HMAC_SECRET is required' })
    .min(16, 'WEBHOOK_HMAC_SECRET must be at least 16 characters'),
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
});

// Browser origins allowed to call the API with cookies (CORS and the Origin check of
// /auth/refresh and /auth/logout). Comma-separated; defaults to CLIENT_ORIGIN.
const httpEnvSchema = z.object({
  CLIENT_ORIGIN: z.url({ protocol: /^https?$/ }).default('http://localhost:5173'),
  CORS_ORIGINS: z.string().optional(),
});

// Background job settings for expiring overdue pending bookings and releasing held seats.
const bookingExpiryEnvSchema = z.object({
  BOOKING_EXPIRY_INTERVAL_MS: z.coerce.number().int().min(0).max(3_600_000).default(30_000),
  BOOKING_EXPIRY_BATCH_SIZE: z.coerce.number().int().min(1).max(200).default(50),
});

function parseEnv(schema, source) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid API environment:\n${details}`);
  }
  return result.data;
}

export function loadAuthConfig(source = process.env) {
  const { JWT_ACCESS_SECRET, JWT_ISSUER, JWT_AUDIENCE } = parseEnv(authEnvSchema, source);
  return Object.freeze({
    accessSecret: new TextEncoder().encode(JWT_ACCESS_SECRET),
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
}

export function loadNotificationConfig(source = process.env) {
  const env = parseEnv(notificationEnvSchema, source);
  return Object.freeze({
    url: env.NOTIFICATION_SERVICE_URL.replace(/\/+$/, ''),
    apiKey: env.NOTIFICATION_API_KEY,
    clientOrigin: env.CLIENT_ORIGIN.replace(/\/+$/, ''),
    serviceToken: env.SERVICE_TOKEN_PRIVATE_KEY
      ? Object.freeze({
        privateKeyPem: env.SERVICE_TOKEN_PRIVATE_KEY,
        issuer: env.SERVICE_TOKEN_ISSUER,
        audience: env.NOTIFICATION_SERVICE_TOKEN_AUDIENCE,
      })
      : null,
  });
}

export function loadPaymentConfig(source = process.env) {
  const env = parseEnv(paymentEnvSchema, source);
  return Object.freeze({
    url: env.PAYMENT_SERVICE_URL.replace(/\/+$/, ''),
    apiKey: env.PAYMENT_INTERNAL_API_KEY,
    clientOrigin: env.CLIENT_ORIGIN.replace(/\/+$/, ''),
  });
}

export function loadWebhookConfig(source = process.env) {
  const env = parseEnv(webhookEnvSchema, source);
  return Object.freeze({
    secret: env.WEBHOOK_HMAC_SECRET,
    toleranceSeconds: env.WEBHOOK_TOLERANCE_SECONDS,
  });
}

export function loadHttpConfig(source = process.env) {
  const env = parseEnv(httpEnvSchema, source);
  const origins = (env.CORS_ORIGINS || env.CLIENT_ORIGIN).split(',').map((value) => value.trim()).filter(Boolean);
  const allowedOrigins = origins.map((value) => {
    const url = URL.parse(value);
    if (!url || !['http:', 'https:'].includes(url.protocol)) {
      throw new Error(`Invalid API environment:\n  CORS_ORIGINS: not an http(s) origin: ${value}`);
    }
    return url.origin;
  });
  return Object.freeze({ allowedOrigins: Object.freeze([...new Set(allowedOrigins)]) });
}

export function loadBookingExpiryConfig(source = process.env) {
  const env = parseEnv(bookingExpiryEnvSchema, source);
  return Object.freeze({
    intervalMs: env.BOOKING_EXPIRY_INTERVAL_MS,
    batchSize: env.BOOKING_EXPIRY_BATCH_SIZE,
  });
}

let cached;
let cachedNotification;
let cachedPayment;
let cachedWebhook;
let cachedHttp;
let cachedBookingExpiry;

// Read lazily so that importing the app (tests, OpenAPI generation) does not
// require secrets; server.js calls it at startup to fail fast instead.
export function getAuthConfig() {
  cached ??= loadAuthConfig();
  return cached;
}

export function getNotificationConfig() {
  cachedNotification ??= loadNotificationConfig();
  return cachedNotification;
}

export function getPaymentConfig() {
  cachedPayment ??= loadPaymentConfig();
  return cachedPayment;
}

export function getWebhookConfig() {
  cachedWebhook ??= loadWebhookConfig();
  return cachedWebhook;
}

export function getHttpConfig() {
  cachedHttp ??= loadHttpConfig();
  return cachedHttp;
}

export function getBookingExpiryConfig() {
  cachedBookingExpiry ??= loadBookingExpiryConfig();
  return cachedBookingExpiry;
}
