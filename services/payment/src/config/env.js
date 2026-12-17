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

  // Optional at skeleton stage; enforced when internal/webhook endpoints are enabled.
  INTERNAL_API_KEY_HASH: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{64}$/, 'INTERNAL_API_KEY_HASH must be a 64-character SHA-256 hex digest')
    .optional(),
  WEBHOOK_HMAC_SECRET: z.string().min(16).optional(),
  INTERNAL_ED25519_PUBLIC_KEY: z.string().min(16).optional(),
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
