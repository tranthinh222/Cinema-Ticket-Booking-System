import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as migration from '../src/db/migrations/20261206000000_create_payment_transactions_and_webhook_deliveries.js';
import * as expiresAtMigration from '../src/db/migrations/20261226000000_add_payment_expires_at.js';
import * as refundMigration from '../src/db/migrations/20261227000000_add_payment_refunds.js';
import * as sepayMigration from '../src/db/migrations/20261228000000_add_sepay_webhook_events.js';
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
    await expiresAtMigration.up(trx);
    await refundMigration.up(trx);
    await sepayMigration.up(trx);

    await seed(trx);
    await seed(trx);

    const transactions = await trx('payment_transactions').orderBy('id');
    const deliveries = await trx('webhook_deliveries').orderBy('id');
    expect(transactions).toHaveLength(3);
    expect(deliveries).toHaveLength(2);

    const succeeded = transactions.find((row) => row.status === 'succeeded');
    expect(succeeded).toBeTruthy();
    const refundStore = createPaymentStore(trx);
    const refund = await refundStore.refundTransaction({ transactionId: succeeded.id, bookingId: succeeded.booking_id, refundAmount: Math.floor(succeeded.amount * 0.7) });
    expect(refund.alreadyRefunded).toBe(false);
    expect(refund.transaction.refunded_at).toBeTruthy();
    expect((await refundStore.refundTransaction({ transactionId: succeeded.id, bookingId: succeeded.booking_id, refundAmount: Math.floor(succeeded.amount * 0.7) })).alreadyRefunded).toBe(true);
    expect((await refundStore.refundTransaction({ transactionId: succeeded.id, bookingId: succeeded.booking_id, refundAmount: succeeded.amount })).conflict).toBe(true);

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
    await sepayMigration.down(trx);
    await refundMigration.down(trx);
    await expiresAtMigration.down(trx);
    await migration.down(trx);
    for (const relation of ['webhook_deliveries', 'payment_transactions']) {
      const {
        rows: [row],
      } = await trx.raw('SELECT to_regclass(?) AS relation', [`${schema}.${relation}`]);
      expect(row.relation).toBeNull();
    }
    await migration.up(trx);
    await expiresAtMigration.up(trx);
    await refundMigration.up(trx);
    await sepayMigration.up(trx);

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

    // Exercise expires_at creation, batch expiry job, and blocking expired checkout
    const futureExpiry = new Date(Date.now() + 10 * 60_000);
    const activeCreated = await store.createTransaction({
      bookingId: 102,
      amount: 100000,
      idempotencyKey: 'pg-store-idem-102',
      returnUrl: 'http://localhost:5173/booking/result',
      expiresAt: futureExpiry,
    });
    expect(activeCreated.transaction.expires_at).toBeTruthy();

    const sepayCreated = await store.createTransaction({
      bookingId: 105,
      bookingCode: 'ABCDEFGH',
      amount: 70000,
      idempotencyKey: 'pg-sepay-idem-105',
      returnUrl: 'http://localhost:5173/booking/result',
      expiresAt: futureExpiry,
    });
    const transfer = {
      id: 900001,
      gateway: 'BIDV',
      transactionDate: new Date(Date.now() + 7 * 60 * 60_000).toISOString().slice(0, 19).replace('T', ' '),
      accountNumber: '1234567890',
      subAccount: 'SBSEPAYABCDEFGHIJKL',
      code: 'SRABCDEFGH',
      transferType: 'in',
      transferAmount: 70000,
      referenceCode: 'TEST-REF-001',
    };
    const matchOptions = {
      prefix: 'SR', bankCode: 'BIDV', accountNumber: '1234567890', vaNumber: 'SBSEPAYABCDEFGHIJKL',
    };
    const matched = await store.recordSepayTransfer({ payload: transfer, ...matchOptions });
    expect(matched.event.status).toBe('pending_core');
    expect(matched.delivery.event_id).toBe('sepay-900001-payment.succeeded');
    expect((await store.getTransactionById(sepayCreated.transaction.id)).status).toBe('succeeded');
    const replay = await store.recordSepayTransfer({ payload: transfer, ...matchOptions });
    expect(replay.replay).toBe(true);
    expect(replay.event.id).toBe(matched.event.id);
    const finalized = await store.finalizeSepayTransfer(transfer.id, true);
    expect(finalized.verdict).toBe(true);
    expect((await store.recordSepayTransfer({ payload: transfer, ...matchOptions })).event.verdict).toBe(true);
    const apiDuplicate = await store.recordSepayApiTransfer({
      apiId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      payload: { ...transfer, bankAccountId: 'f9e8d7c6-b5a4-3210-fedc-ba0987654321' },
      bankAccountId: 'f9e8d7c6-b5a4-3210-fedc-ba0987654321', ...matchOptions,
    });
    expect(apiDuplicate.event.verdict).toBe(true);
    expect(apiDuplicate.delivery).toBeNull();
    const secondTransfer = await store.recordSepayTransfer({ payload: { ...transfer, id: 900002 }, ...matchOptions });
    expect(secondTransfer.event.verdict).toBe(false);
    expect((await trx('webhook_deliveries').where({ event_id: 'sepay-900002-payment.succeeded' })).length).toBe(0);
    const wrongAmount = await store.recordSepayTransfer({ payload: { ...transfer, id: 900003, transferAmount: 69999 }, ...matchOptions });
    expect(wrongAmount.event.verdict).toBe(false);
    const wrongAccount = await store.recordSepayTransfer({ payload: { ...transfer, id: 900004, subAccount: 'OTHER' }, ...matchOptions });
    expect(wrongAccount.event.verdict).toBe(false);

    const dueExpiry = new Date(Date.now() - 5000);
    const dueCreated = await store.createTransaction({
      bookingId: 103,
      amount: 120000,
      idempotencyKey: 'pg-store-idem-103',
      returnUrl: 'http://localhost:5173/booking/result',
      expiresAt: dueExpiry,
    });

    const lateOutcome = await store.recordPaymentOutcome({
      transactionId: dueCreated.transaction.id,
      outcome: 'succeeded',
    });
    expect(lateOutcome.conflict).toBe(true);
    expect(lateOutcome.expired).toBe(true);
    expect(lateOutcome.transaction.status).toBe('expired');
    const lateDeliveries = await trx('webhook_deliveries').where({ transaction_id: dueCreated.transaction.id });
    expect(lateDeliveries).toEqual([]);

    const batchDue = await store.createTransaction({
      bookingId: 104,
      amount: 130000,
      idempotencyKey: 'pg-store-idem-104',
      returnUrl: 'http://localhost:5173/booking/result',
      expiresAt: new Date(Date.now() - 10_000),
    });

    const expiredRows = await store.expirePendingTransactions({ limit: 50, expiryMinutes: 10 });
    expect(expiredRows.map((row) => row.id)).toEqual([batchDue.transaction.id]);
    expect((await store.getTransactionById(activeCreated.transaction.id)).status).toBe('pending');
    expect((await store.getTransactionById(created.transaction.id)).status).toBe('succeeded');
  });
});
