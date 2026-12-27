import { beforeAll, describe, expect, it } from 'vitest';
import {
  generateServiceKeyPair,
  hashApiKey,
  signServiceToken,
  signWebhook,
  verifyApiKey,
  verifyServiceToken,
  verifyWebhookSignature,
} from '../src/security/index.js';

describe('API key helpers', () => {
  it('verifies a matching API key and supports key rotation arrays', () => {
    const validKeys = ['old-key-1234567890', 'new-key-0987654321'];
    expect(verifyApiKey('old-key-1234567890', validKeys)).toBe(true);
    expect(verifyApiKey('new-key-0987654321', validKeys)).toBe(true);
    expect(verifyApiKey('single-key-123456', 'single-key-123456')).toBe(true);
  });

  it('rejects wrong, empty, or missing API keys', () => {
    const validKeys = ['valid-key-12345678'];
    expect(verifyApiKey('wrong-key-12345678', validKeys)).toBe(false);
    expect(verifyApiKey('', validKeys)).toBe(false);
    expect(verifyApiKey(null, validKeys)).toBe(false);
    expect(verifyApiKey('valid-key-12345678', [])).toBe(false);
  });

  it('hashes API keys deterministically with SHA-256', () => {
    const hashA = hashApiKey('secret-api-key-123');
    const hashB = hashApiKey('secret-api-key-123');
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(() => hashApiKey('')).toThrow(TypeError);
  });
});

describe('Webhook HMAC signing & verification', () => {
  const secret = 'super-secret-webhook-key-123456';
  const baseTime = 1_765_000_000;
  const eventId = 'evt_payment_001';
  const body = { bookingCode: 'CTBS-999', status: 'paid' };

  it('signs and verifies a valid webhook within the 5-minute window', () => {
    const { signature } = signWebhook({ secret, timestamp: baseTime, eventId, body });
    const result = verifyWebhookSignature({
      secret,
      signature,
      timestamp: baseTime,
      eventId,
      body,
      nowSeconds: baseTime + 120,
    });
    expect(result).toEqual({ valid: true });
  });

  it('rejects a webhook with a wrong or tampered signature', () => {
    const { signature } = signWebhook({ secret, timestamp: baseTime, eventId, body });
    const wrongSig = signature.slice(0, -4) + 'dead';
    const result = verifyWebhookSignature({
      secret,
      signature: wrongSig,
      timestamp: baseTime,
      eventId,
      body,
      nowSeconds: baseTime,
    });
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('INVALID_SIGNATURE');
  });

  it('rejects a webhook when body or eventId is tampered', () => {
    const { signature } = signWebhook({ secret, timestamp: baseTime, eventId, body });
    const tamperedBody = verifyWebhookSignature({
      secret,
      signature,
      timestamp: baseTime,
      eventId,
      body: { bookingCode: 'CTBS-999', status: 'cancelled' },
      nowSeconds: baseTime,
    });
    const tamperedEvent = verifyWebhookSignature({
      secret,
      signature,
      timestamp: baseTime,
      eventId: 'evt_payment_other',
      body,
      nowSeconds: baseTime,
    });
    expect(tamperedBody).toEqual({ valid: false, reason: 'INVALID_SIGNATURE' });
    expect(tamperedEvent).toEqual({ valid: false, reason: 'INVALID_SIGNATURE' });
  });

  it('rejects a webhook older than 5 minutes (replay protection)', () => {
    const { signature } = signWebhook({ secret, timestamp: baseTime, eventId, body });
    const expired = verifyWebhookSignature({
      secret,
      signature,
      timestamp: baseTime,
      eventId,
      body,
      nowSeconds: baseTime + 301,
    });
    expect(expired).toEqual({ valid: false, reason: 'TIMESTAMP_OUT_OF_RANGE' });
  });

  it('rejects a webhook with invalid timestamp or signature format', () => {
    expect(
      verifyWebhookSignature({
        secret,
        signature: 'md5=1234',
        timestamp: baseTime,
        eventId,
        body,
        nowSeconds: baseTime,
      }),
    ).toEqual({ valid: false, reason: 'INVALID_SIGNATURE_FORMAT' });

    expect(
      verifyWebhookSignature({
        secret,
        signature: 'sha256=' + '0'.repeat(64),
        timestamp: 'not-a-number',
        eventId,
        body,
        nowSeconds: baseTime,
      }),
    ).toEqual({ valid: false, reason: 'INVALID_TIMESTAMP' });
  });
});

describe('Ed25519 service-to-service tokens', () => {
  let keyPair;
  const now = 1_765_000_000;

  beforeAll(async () => {
    keyPair = await generateServiceKeyPair();
  });

  it('signs and verifies a valid 60s Ed25519 service token with issuer, audience, and scope', async () => {
    const token = await signServiceToken({
      privateKeyPem: keyPair.privateKeyPem,
      issuer: 'cinema-api',
      audience: 'cinema-notification',
      scope: ['email:send', 'ticket:qr'],
      nowSeconds: now,
    });

    const { payload, protectedHeader } = await verifyServiceToken({
      token,
      publicKeyPem: keyPair.publicKeyPem,
      issuer: 'cinema-api',
      audience: 'cinema-notification',
      requiredScope: 'email:send',
      nowSeconds: now + 30,
    });

    expect(protectedHeader.alg).toBe('EdDSA');
    expect(payload.iss).toBe('cinema-api');
    expect(payload.aud).toBe('cinema-notification');
    expect(payload.exp - payload.iat).toBe(60);
  });

  it('rejects a token with wrong audience', async () => {
    const token = await signServiceToken({
      privateKeyPem: keyPair.privateKeyPem,
      issuer: 'cinema-api',
      audience: 'cinema-payment',
      scope: 'payment:create',
      nowSeconds: now,
    });

    await expect(
      verifyServiceToken({
        token,
        publicKeyPem: keyPair.publicKeyPem,
        audience: 'cinema-notification',
        nowSeconds: now + 5,
      }),
    ).rejects.toThrow();
  });

  it('rejects an expired token (> 60s)', async () => {
    const token = await signServiceToken({
      privateKeyPem: keyPair.privateKeyPem,
      issuer: 'cinema-api',
      audience: 'cinema-notification',
      scope: 'email:send',
      nowSeconds: now,
    });

    await expect(
      verifyServiceToken({
        token,
        publicKeyPem: keyPair.publicKeyPem,
        audience: 'cinema-notification',
        nowSeconds: now + 61,
      }),
    ).rejects.toThrow();
  });

  it('rejects a token missing the required scope', async () => {
    const token = await signServiceToken({
      privateKeyPem: keyPair.privateKeyPem,
      issuer: 'cinema-api',
      audience: 'cinema-notification',
      scope: 'email:read',
      nowSeconds: now,
    });

    await expect(
      verifyServiceToken({
        token,
        publicKeyPem: keyPair.publicKeyPem,
        audience: 'cinema-notification',
        requiredScope: 'email:send',
        nowSeconds: now + 5,
      }),
    ).rejects.toThrow(/Missing required scope/);
  });

  it('rejects unsigned alg:none or tampered tokens', async () => {
    const unsignedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const fakePayload = Buffer.from(
      JSON.stringify({ iss: 'cinema-api', aud: 'cinema-notification', exp: now + 60 }),
    ).toString('base64url');
    const algNoneToken = `${unsignedHeader}.${fakePayload}.`;

    await expect(
      verifyServiceToken({
        token: algNoneToken,
        publicKeyPem: keyPair.publicKeyPem,
        audience: 'cinema-notification',
        nowSeconds: now,
      }),
    ).rejects.toThrow();
  });
});
