import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3002),

  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().positive().default(5432),
  DB_NAME: z.string().default('cinema_notification'),
  DB_USER: z.string().default('postgres'),
  DB_PASSWORD: z.string().default(''),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_SECURE: z.stringbool().default(false),
  MAIL_FROM: z.string().default('StarReel <no-reply@cinema.local>'),

  // Comma-separated list so a key can be rotated without downtime (old + new accepted).
  NOTIFICATION_API_KEY: z
    .string()
    .min(16, 'NOTIFICATION_API_KEY must be at least 16 characters')
    .transform((value) => value.split(',').map((key) => key.trim()).filter(Boolean)),

  // Ed25519 service tokens (spec 3.1). When public keys are set, callers must send a
  // valid token in addition to the API key. PEMs may use literal "\n" for line breaks
  // and are comma-separated so a signing key can be rotated without downtime.
  SERVICE_TOKEN_PUBLIC_KEYS: z
    .string()
    .optional()
    .transform((value) => (value ?? '')
      .replace(/\\n/g, '\n')
      .split(',')
      .map((pem) => pem.trim())
      .filter(Boolean)),
  SERVICE_TOKEN_AUDIENCE: z.string().trim().min(1).default('cinema-notification'),
  // Comma-separated `iss` values allowed to call this service.
  SERVICE_TOKEN_ISSUERS: z
    .string()
    .default('cinema-api')
    .transform((value) => value.split(',').map((issuer) => issuer.trim()).filter(Boolean))
    .pipe(z.array(z.string()).min(1, 'SERVICE_TOKEN_ISSUERS needs at least one issuer')),
});

export function loadEnv(source = process.env) {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid notification service environment:\n${details}`);
  }
  return result.data;
}
