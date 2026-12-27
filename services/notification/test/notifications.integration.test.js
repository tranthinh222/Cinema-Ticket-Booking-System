import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import knex from 'knex';
import * as createNotifications from '../src/db/migrations/20261205000000_create_notifications.js';
import * as addClaimedAt from '../src/db/migrations/20261217000000_add_notifications_claimed_at.js';
import { createNotificationRepository } from '../src/repositories/notificationRepository.js';
import { createEmailService } from '../src/services/emailService.js';

const connection = process.env.NOTIFICATION_TEST_DATABASE_URL;

test('duplicate protection on PostgreSQL', {
  skip: !connection && 'Set NOTIFICATION_TEST_DATABASE_URL to a local test database',
}, async (t) => {
  assert.match(new URL(connection).hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, 'Only run against a local database');
  // Parallel connections are the point of this test, so it uses a throwaway schema, not a transaction.
  const schema = `notification_${randomUUID().replaceAll('-', '')}`;
  const db = knex({ client: 'pg', connection, searchPath: [schema], pool: { min: 0, max: 8 } });
  t.after(async () => {
    try {
      await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
    } finally {
      await db.destroy();
    }
  });
  await db.raw('CREATE SCHEMA ??', [schema]);

  // The new column is filled for rows that already exist, and the migration can be undone.
  await createNotifications.up(db);
  await db('notifications').insert({ type: 'verify_email', recipient_email: 'old@example.com', payload: {}, idempotency_key: 'old-key-1' });
  await addClaimedAt.up(db);
  assert.ok((await db('notifications').first()).claimed_at);
  await addClaimedAt.down(db);
  await addClaimedAt.up(db);
  await db('notifications').del();

  const sent = [];
  let failing = false;
  const mailer = {
    async send(email) {
      await new Promise((resolve) => { setTimeout(resolve, 50); });
      if (failing) throw new Error('SMTP unavailable');
      sent.push(email);
    },
  };
  const service = createEmailService({ repository: createNotificationRepository(db), mailer });
  const send = () => service.send({
    type: 'e_ticket',
    to: 'customer@example.com',
    referenceId: 7,
    idempotencyKey: 'e_ticket:booking:7',
    data: {
      customerName: 'A', bookingCode: 'BK7Q2M', movieTitle: 'Phim', cinemaName: 'Rạp', roomName: 'P1',
      startsAt: '2026-12-20T19:30:00+07:00', totalAmount: 65000, tickets: [{ seat: 'A1', qrToken: 'qr-token-seat-a1-0001' }],
    },
  });
  const parallel = () => Promise.all(Array.from({ length: 6 }, send));
  const row = () => db('notifications').first();

  failing = true;
  assert.equal((await parallel()).filter(({ deliveryError }) => deliveryError).length, 1);
  assert.equal((await row()).status, 'failed');

  failing = false;
  assert.equal((await parallel()).filter(({ duplicate }) => !duplicate).length, 1);
  assert.equal(sent.length, 1);
  assert.equal((await row()).status, 'sent');
  assert.equal((await row()).attempts, 2);
  assert.doesNotMatch(JSON.stringify((await row()).payload), /qr-token/);

  // A sender that died: left alone while the claim is recent, taken over once it is old.
  await db('notifications').update({ status: 'queued', sent_at: null, claimed_at: db.fn.now() });
  assert.equal((await send()).duplicate, true);
  assert.equal(sent.length, 1);
  await db('notifications').update({ claimed_at: db.raw("now() - interval '6 minutes'") });
  assert.equal((await parallel()).filter(({ duplicate }) => !duplicate).length, 1);
  assert.equal(sent.length, 2);
  assert.equal(await db('notifications').count().first().then(({ count }) => Number(count)), 1);
});
