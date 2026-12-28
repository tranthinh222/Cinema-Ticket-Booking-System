import { describe, expect, it, vi } from 'vitest';
import { reconcileSepayTransactions } from '../src/services/sepayReconciliation.js';

const config = {
  environment: 'sandbox', bankAccountId: '11111111-2222-4333-8444-555555555555',
  bankCode: 'BIDV', accountNumber: '1234567890', vaNumber: 'VA001', prefix: 'SR', apiToken: 'test-token',
};
const apiRow = {
  id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  bank_account_id: config.bankAccountId, transaction_date: '2026-12-28 10:00:00',
  account_number: config.accountNumber, va: 'VA001', code: 'SRABCDEFGH',
  reference_number: 'BANK-REF', transfer_type: 'in', amount_in: 70000,
};

describe('SePay API v2 reconciliation', () => {
  it('fetches sandbox transactions, matches by account ID, and advances the UUID cursor after processing', async () => {
    const store = {
      getSepayReconciliationCursor: vi.fn().mockResolvedValue(null),
      recordSepayApiTransfer: vi.fn().mockResolvedValue({ event: { status: 'unmatched', verdict: false } }),
      setSepayReconciliationCursor: vi.fn(),
    };
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ status: 'success', data: [apiRow], meta: { pagination: { has_more: false } } }),
    });
    const count = await reconcileSepayTransactions({ store, config, webhookUrl: 'http://core.test', webhookSecret: 'internal', fetchFn });
    expect(count).toBe(1);
    expect(fetchFn.mock.calls[0][0].hostname).toBe('userapi-sandbox.sepay.vn');
    expect(fetchFn.mock.calls[0][0].searchParams.get('bank_account_id')).toBe(config.bankAccountId);
    expect(store.recordSepayApiTransfer).toHaveBeenCalledWith(expect.objectContaining({
      apiId: apiRow.id, bankAccountId: config.bankAccountId,
      payload: expect.objectContaining({ code: apiRow.code, transferAmount: apiRow.amount_in }),
    }));
    expect(store.setSepayReconciliationCursor).toHaveBeenCalledWith(apiRow.id);
  });

  it('keeps the cursor when the API response is invalid', async () => {
    const store = { getSepayReconciliationCursor: vi.fn().mockResolvedValue(null), setSepayReconciliationCursor: vi.fn() };
    const fetchFn = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ status: 'error' }) });
    await expect(reconcileSepayTransactions({ store, config, webhookUrl: 'http://core.test', webhookSecret: 'internal', fetchFn }))
      .rejects.toThrow('Invalid SePay reconciliation response');
    expect(store.setSepayReconciliationCursor).not.toHaveBeenCalled();
  });

  it('delivers a missed payment to Core once and records the applied outcome', async () => {
    const delivery = { id: 7, event_id: `sepay-api-${apiRow.id}-payment.succeeded`, attempts: 0,
      payload: { event_id: `sepay-api-${apiRow.id}-payment.succeeded` } };
    const store = {
      getSepayReconciliationCursor: vi.fn().mockResolvedValue(null),
      recordSepayApiTransfer: vi.fn().mockResolvedValue({ event: { status: 'pending_core' }, delivery }),
      updateDeliveryAttempt: vi.fn().mockResolvedValue({ ...delivery, delivered_at: new Date() }),
      finalizeSepayApiTransfer: vi.fn(),
      setSepayReconciliationCursor: vi.fn(),
    };
    const fetchFn = vi.fn().mockImplementation(async (url) => String(url).includes('/transactions')
      ? { ok: true, status: 200, json: async () => ({ status: 'success', data: [apiRow], meta: { pagination: { has_more: false } } }) }
      : { ok: true, status: 200, json: async () => ({ outcome: 'applied' }) });
    await reconcileSepayTransactions({ store, config, webhookUrl: 'http://core.test/api/webhooks/payment', webhookSecret: 'internal', fetchFn });
    expect(store.finalizeSepayApiTransfer).toHaveBeenCalledWith(apiRow.id, true);
    expect(store.updateDeliveryAttempt).toHaveBeenCalledWith(expect.objectContaining({ delivered: true, coreOutcome: 'applied' }));
    expect(store.setSepayReconciliationCursor).toHaveBeenCalledWith(apiRow.id);
  });
});
