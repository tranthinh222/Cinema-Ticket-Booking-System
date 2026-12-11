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
  MAIL_FROM: z.string().default('Cinema <no-reply@cinema.local>'),

  // Comma-separated list so a key can be rotated without downtime (old + new accepted).
  NOTIFICATION_API_KEY: z
    .string()
    .min(16, 'NOTIFICATION_API_KEY must be at least 16 characters')
    .transform((value) => value.split(',').map((key) => key.trim()).filter(Boolean)),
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
