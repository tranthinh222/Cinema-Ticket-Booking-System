import { describe, expect, it, vi } from 'vitest';
import knexConfig from '../knexfile.js';
import { createDb } from '../src/db/knex.js';
import * as migration from '../src/db/migrations/20261206000000_create_payment_transactions_and_webhook_deliveries.js';

describe('payment database configuration and migration', () => {
  it('defines development, test, and production knex configurations for cinema_payment', () => {
    expect(knexConfig.development.client).toBe('pg');
    expect(knexConfig.test.client).toBe('pg');
    expect(knexConfig.production.client).toBe('pg');
    expect(knexConfig.development.migrations.directory).toBe('./src/db/migrations');
    expect(knexConfig.development.seeds.directory).toBe('./src/db/seeds');
  });

  it('creates a knex instance via createDb', async () => {
    const instance = createDb(knexConfig.test);
    expect(typeof instance.raw).toBe('function');
    await instance.destroy();
  });

  it('creates payment_transactions and webhook_deliveries tables and payment_status enum on up()', async () => {
    const raw = vi.fn().mockResolvedValue(undefined);
    await migration.up({ raw });

    expect(raw).toHaveBeenCalledTimes(1);
    const sql = raw.mock.calls[0][0];
    expect(sql).toContain("CREATE TYPE payment_status AS ENUM ('pending', 'succeeded', 'failed', 'expired', 'refunded')");
    expect(sql).toContain('CREATE TABLE payment_transactions');
    expect(sql).toContain('return_url text NOT NULL');
    expect(sql).toContain('idempotency_key text UNIQUE NOT NULL');
    expect(sql).toContain('payment_transactions_paid_at_when_succeeded');
    expect(sql).toContain('payment_transactions_refunded_at_when_refunded');
    expect(sql).toContain('payment_transactions_booking_id_idx');
    expect(sql).toContain('payment_transactions_status_idx');
    expect(sql).toContain('CREATE TABLE webhook_deliveries');
    expect(sql).toContain('transaction_id integer NOT NULL REFERENCES payment_transactions (id)');
    expect(sql).toContain('event_id text UNIQUE NOT NULL');
    expect(sql).toContain('attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0)');
    expect(sql).toContain('webhook_deliveries_transaction_id_idx');
  });

  it('drops webhook_deliveries before payment_transactions and payment_status enum on down()', async () => {
    const raw = vi.fn().mockResolvedValue(undefined);
    await migration.down({ raw });

    expect(raw).toHaveBeenCalledTimes(1);
    const sql = raw.mock.calls[0][0];
    const dropDeliveriesIdx = sql.indexOf('DROP TABLE IF EXISTS webhook_deliveries');
    const dropTransactionsIdx = sql.indexOf('DROP TABLE IF EXISTS payment_transactions');
    expect(dropDeliveriesIdx).toBeGreaterThanOrEqual(0);
    expect(dropTransactionsIdx).toBeGreaterThan(dropDeliveriesIdx);
    expect(sql).toContain('DROP TYPE IF EXISTS payment_status');
  });
});
