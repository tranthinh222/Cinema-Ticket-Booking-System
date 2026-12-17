import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as migration from '../src/db/migrations/20261206000000_create_payment_transactions_and_webhook_deliveries.js';
import { seed } from '../src/db/seeds/20261206000000_payment_transactions_and_webhook_deliveries.js';
import { createPaymentStore } from '../src/repositories/paymentStore.js';

const connection = process.env.PAYMENT_TEST_DATABASE_URL;

describe.skipIf(!connection)('payment schema and seed on PostgreSQL', () => {
  let db;
  let trx;
  let schema;

  beforeAll(async () => {
    const target = new URL(connection);
    expect(target.hostname).toMatch(/^(localhost|127\.0\.0\.1|\[::1\])$/);

    db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
    trx = await db.transaction();

    schema = `payment_test_${randomUUID().replaceAll('-', '')}`;
    await trx.raw('CREATE SCHEMA ??', [schema]);
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  });

  afterAll(async () => {
    try {
      await trx?.rollback();
    } finally {
      await db?.destroy();
    }
  });

  async function expectPgError(fn, code) {
    let caught;
    try {
      await trx.transaction((sp) => fn(sp));
    } catch (error) {
      caught = error;
    }
    expect(caught?.code).toBe(code);
  }

  it('applies migration, seeds idempotently, enforces constraints, and rolls back cleanly', async () => {
    await migration.up(trx);

    await seed(trx);
    await seed(trx);

    const transactions = await trx('payment_transactions').orderBy('id');
    const deliveries = await trx('webhook_deliveries').orderBy('id');
    expect(transactions).toHaveLength(3);
    expect(deliveries).toHaveLength(3);

    const succeeded = transactions.find((row) => row.status === 'succeeded');
    expect(succeeded).toBeTruthy();

    // payment_transactions CHECK and UNIQUE constraints
    await expectPgError(
      (sp) =>
        sp('payment_transactions').insert({
          booking_id: 99,
          amount: 0,
          idempotency_key: 'bad-amount',
          return_url: 'http://localhost:5173/return',
        }),
      '23514',
    );
    await expectPgError(
      (sp) =>
        sp('payment_transactions').insert({
          booking_id: 99,
          amount: 50000,
          status: 'succeeded',
          idempotency_key: 'missing-paid-at',
          return_url: 'http://localhost:5173/return',
        }),
      '23514',
    );
    await expectPgError(
      (sp) =>
        sp('payment_transactions').insert({
          booking_id: 99,
          amount: 50000,
          status: 'refunded',
          idempotency_key: 'missing-refunded-at',
          return_url: 'http://localhost:5173/return',
        }),
      '23514',
    );
    await expectPgError(
      (sp) =>
        sp('payment_transactions').insert({
          booking_id: 99,
          amount: 50000,
          idempotency_key: succeeded.idempotency_key,
          return_url: 'http://localhost:5173/return',
        }),
      '23505',
    );

    // webhook_deliveries CHECK, UNIQUE, and FK constraints
    await expectPgError(
      (sp) =>
        sp('webhook_deliveries').insert({
          transaction_id: succeeded.id,
          event_id: 'bad-attempts',
          event_type: 'payment.succeeded',
          payload: {},
          attempts: -1,
        }),
      '23514',
    );
    await expectPgError(
      (sp) =>
        sp('webhook_deliveries').insert({
          transaction_id: succeeded.id,
          event_id: 'demo-evt-payment-001',
          event_type: 'payment.succeeded',
          payload: {},
        }),
      '23505',
    );
    await expectPgError(
      (sp) =>
        sp('webhook_deliveries').insert({
          transaction_id: 999999,
          event_id: 'missing-txn',
          event_type: 'payment.succeeded',
          payload: {},
        }),
      '23503',
    );

    // Rollback and re-apply cleanly
    await migration.down(trx);
    for (const relation of ['webhook_deliveries', 'payment_transactions']) {
      const {
        rows: [row],
      } = await trx.raw('SELECT to_regclass(?) AS relation', [`${schema}.${relation}`]);
      expect(row.relation).toBeNull();
    }
    await migration.up(trx);

    // Exercise createPaymentStore against real PostgreSQL tables
    const store = createPaymentStore(trx);
    const created = await store.createTransaction({
      bookingId: 101,
      amount: 150000,
      idempotencyKey: 'pg-store-idem-101',
      returnUrl: 'http://localhost:5173/booking/result',
    });
    expect(created.created).toBe(true);

    const outcome = await store.recordPaymentOutcome({
      transactionId: created.transaction.id,
      outcome: 'succeeded',
    });
    expect(outcome.transaction.status).toBe('succeeded');
    expect(outcome.delivery.event_type).toBe('payment.succeeded');
    // Fresh delivery starts with an initial lease so background retry worker won't race inline dispatch
    expect(outcome.delivery.next_retry_at).toBeTruthy();
    expect(await store.listRetryableDeliveries({ limit: 10, maxTotalAttempts: 8 })).toEqual([]);

    // Simulate failed inline attempt scheduling an immediate retry
    await store.updateDeliveryAttempt({
      deliveryId: outcome.delivery.id,
      statusCode: 500,
      delivered: false,
      nextRetryAt: new Date(Date.now() - 1000),
    });

    const due = await store.listRetryableDeliveries({ limit: 10, maxTotalAttempts: 8 });
    expect(due.some((item) => item.id === outcome.delivery.id)).toBe(true);
    // Once claimed with SKIP LOCKED lease, a second claim does not pick up the same delivery
    expect(await store.listRetryableDeliveries({ limit: 10, maxTotalAttempts: 8 })).toEqual([]);

    const delivered = await store.updateDeliveryAttempt({
      deliveryId: outcome.delivery.id,
      statusCode: 200,
      delivered: true,
      nextRetryAt: null,
    });
    expect(delivered.delivered_at).toBeTruthy();
    expect(delivered.attempts).toBe(2);

    // Late failed update MUST NOT clear delivered_at back to null
    const afterDelivered = await store.updateDeliveryAttempt({
      deliveryId: outcome.delivery.id,
      statusCode: 500,
      delivered: false,
      nextRetryAt: new Date(Date.now() + 5000),
    });
    expect(afterDelivered.delivered_at).toBeTruthy();
    expect(afterDelivered.attempts).toBe(2);

    const refunded = await store.recordRefund({ transactionId: created.transaction.id });
    expect(refunded.transaction.status).toBe('refunded');
    expect(refunded.delivery.event_type).toBe('payment.refunded');
  });
});
