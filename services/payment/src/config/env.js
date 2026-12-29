import { z } from 'zod';

const httpUrlSchema = z.string().refine((value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}, 'Must be a valid http or https URL');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z.string().url().optional(),
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().positive().default(5432),
  DB_NAME: z.string().default('cinema_payment'),
  DB_USER: z.string().default('postgres'),
  DB_PASSWORD: z.string().default(''),

  API_WEBHOOK_URL: httpUrlSchema.default('http://localhost:3000/api/webhooks/payment'),
  PUBLIC_PAYMENT_URL: httpUrlSchema.default('http://localhost:3001'),
  ALLOWED_RETURN_ORIGINS: z.string().default('http://localhost:5173'),
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  WEBHOOK_MAX_TOTAL_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(8),
  WEBHOOK_RETRY_INTERVAL_MS: z.coerce.number().int().min(0).max(3_600_000).default(30_000),
  WEBHOOK_RETRY_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(20),
  PAYMENT_EXPIRY_MINUTES: z.coerce.number().int().min(1).max(1440).default(10),
  PAYMENT_EXPIRY_INTERVAL_MS: z.coerce.number().int().min(0).max(3_600_000).default(30_000),
  PAYMENT_EXPIRY_BATCH_SIZE: z.coerce.number().int().min(1).max(200).default(50),

  // Optional at skeleton stage; enforced when internal/webhook endpoints are enabled.
  INTERNAL_API_KEY_HASH: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{64}$/, 'INTERNAL_API_KEY_HASH must be a 64-character SHA-256 hex digest')
    .optional(),
  WEBHOOK_HMAC_SECRET: z.string().min(16).optional(),
  INTERNAL_ED25519_PUBLIC_KEY: z.string().min(16).optional(),
  PAYMENT_PROVIDER: z.enum(['mock', 'sepay']).default('mock'),
  SEPAY_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  SEPAY_BANK_ACCOUNT_ID: z.string().optional(),
  SEPAY_BANK_CODE: z.string().optional(),
  SEPAY_BANK_ACCOUNT_NUMBER: z.string().optional(),
  SEPAY_VA_NUMBER: z.string().optional(),
  SEPAY_PAYMENT_CODE_PREFIX: z.string().regex(/^[A-Z0-9]{1,8}$/).default('SR'),
  SEPAY_WEBHOOK_SECRET: z.string().optional(),
  SEPAY_API_TOKEN: z.string().optional(),
  SEPAY_RECONCILE_INTERVAL_MS: z.coerce.number().int().min(0).max(3_600_000).default(120_000),
}).refine((data) => data.WEBHOOK_MAX_TOTAL_ATTEMPTS >= data.WEBHOOK_MAX_ATTEMPTS, {
  path: ['WEBHOOK_MAX_TOTAL_ATTEMPTS'],
  message: 'WEBHOOK_MAX_TOTAL_ATTEMPTS must be >= WEBHOOK_MAX_ATTEMPTS',
}).refine((data) => data.PAYMENT_PROVIDER !== 'sepay' || (
  Boolean(data.SEPAY_BANK_CODE && data.SEPAY_BANK_ACCOUNT_NUMBER && data.SEPAY_WEBHOOK_SECRET?.length >= 16 && data.WEBHOOK_HMAC_SECRET)
), {
  path: ['PAYMENT_PROVIDER'],
  message: 'SePay requires bank, account, incoming webhook secret, and internal webhook secret',
}).refine((data) => data.PAYMENT_PROVIDER !== 'sepay' || data.SEPAY_RECONCILE_INTERVAL_MS === 0 || Boolean(data.SEPAY_BANK_ACCOUNT_ID && data.SEPAY_API_TOKEN), {
  path: ['SEPAY_RECONCILE_INTERVAL_MS'],
  message: 'SePay reconciliation requires bank account ID and API token',
});

/**
 * Validates and normalizes environment variables for the payment service.
 * Throws a descriptive error if required configuration is invalid.
 */
export function loadEnv(source = process.env) {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid payment service environment:\n${details}`);
  }
  return result.data;
}
