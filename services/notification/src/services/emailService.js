import { createHash } from 'node:crypto';
import { createQrAttachments } from '../mail/qrCode.js';
import { redactPayload, renderTemplate } from '../templates/index.js';

export class IdempotencyConflictError extends Error {
  constructor() {
    super('Idempotency key was already used for a different email');
    this.name = 'IdempotencyConflictError';
  }
}

/**
 * Sends a templated email at most once per idempotency key.
 * - new key: record as queued, send, then mark sent/failed
 * - key already sent or in progress: return the stored notification without resending
 * - key previously failed, or its sender crashed: one request claims it and sends again
 */
export function createEmailService({ repository, mailer }) {
  return {
    async send({ type, to, referenceId, idempotencyKey, data }) {
      // Validate and render first so invalid data never reaches the database.
      const { qrCodes, ...content } = renderTemplate(type, data);
      const email = {
        ...content,
        attachments: await createQrAttachments(qrCodes),
        dedupeId: createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 32),
      };

      const { notification, created } = await repository.insertOrGet({
        type,
        recipientEmail: to,
        referenceId,
        payload: redactPayload(type, data),
        idempotencyKey,
      });

      if (!created) {
        if (notification.type !== type || notification.recipient_email !== to) {
          throw new IdempotencyConflictError();
        }
        if (notification.status === 'sent') return { notification, duplicate: true };
        // Failed or interrupted: only the request that wins the claim sends again.
        if (!await repository.claim(notification.id)) {
          return { notification: { ...notification, status: 'queued' }, duplicate: true };
        }
      }

      try {
        await mailer.send({ to, ...email });
      } catch (error) {
        const failed = await repository.markFailed(notification.id, error.message);
        return { notification: failed, duplicate: false, deliveryError: error };
      }
      return { notification: await repository.markSent(notification.id), duplicate: false };
    },
  };
}
