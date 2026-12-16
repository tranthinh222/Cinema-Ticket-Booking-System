import { z } from 'zod';

// Access token settings. The secret signs every JWT, so it must come from the
// environment (never from source code) and be at least 32 bytes long (spec 3.1).
const authEnvSchema = z.object({
  JWT_ACCESS_SECRET: z
    .string({ error: 'JWT_ACCESS_SECRET is required' })
    .refine((value) => Buffer.byteLength(value, 'utf8') >= 32, 'JWT_ACCESS_SECRET must be at least 32 bytes'),
  JWT_ISSUER: z.string().trim().min(1).default('cinema-api'),
  JWT_AUDIENCE: z.string().trim().min(1).default('cinema-client'),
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

let cached;

// Read lazily so that importing the app (tests, OpenAPI generation) does not
// require secrets; server.js calls it at startup to fail fast instead.
export function getAuthConfig() {
  cached ??= loadAuthConfig();
  return cached;
}
