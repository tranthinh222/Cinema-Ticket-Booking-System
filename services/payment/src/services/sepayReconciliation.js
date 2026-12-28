import { z } from 'zod';
import { deliverWebhookWithRetry } from './webhookService.js';

const transactionSchema = z.object({
  id: z.string().uuid(),
  bank_account_id: z.string().uuid(),
  transaction_date: z.string(),
  account_number: z.string(),
  va: z.string().nullish(),
  code: z.string().nullish(),
  reference_number: z.string().nullish(),
  transfer_type: z.string(),
  amount_in: z.number().int().nonnegative(),
});

function toTransfer(row) {
  return {
    bankAccountId: row.bank_account_id,
    transactionDate: row.transaction_date,
    accountNumber: row.account_number,
    subAccount: row.va ?? null,
    code: row.code ?? null,
    transferType: row.transfer_type,
    transferAmount: row.amount_in,
    referenceCode: row.reference_number ?? null,
  };
}

export async function reconcileSepayTransactions({ store, config, webhookUrl, webhookSecret, fetchFn = globalThis.fetch, logger = console }) {
  const baseUrl = config.environment === 'production' ? 'https://userapi.sepay.vn/v2' : 'https://userapi-sandbox.sepay.vn/v2';
  const cursor = await store.getSepayReconciliationCursor();
  let lastId = null;
  let page = 1;
  let hasMore = true;
  let count = 0;
  while (hasMore && page <= 100) {
    const url = new URL(`${baseUrl}/transactions`);
    url.searchParams.set('bank_account_id', config.bankAccountId);
    url.searchParams.set('transfer_type', 'in');
    url.searchParams.set('transaction_date_sort', 'asc');
    url.searchParams.set('per_page', '100');
    url.searchParams.set('page', String(page));
    if (cursor) url.searchParams.set('since_id', cursor);
    else url.searchParams.set('transaction_date_from', new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).format(new Date(Date.now() - 24 * 60 * 60_000)));

    let response;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      response = await fetchFn(url, {
        headers: { Authorization: `Bearer ${config.apiToken}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status !== 429) break;
      const retryAfter = Math.min(30, Math.max(1, Number(response.headers.get('retry-after')) || 2));
      await response.body?.cancel?.();
      await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
    }
    if (!response.ok) {
      await response.body?.cancel?.();
      throw new Error(`SePay reconciliation returned HTTP ${response.status}`);
    }
    const body = await response.json();
    if (body?.status !== 'success' || !Array.isArray(body.data) || !body.meta?.pagination) {
      throw new Error('Invalid SePay reconciliation response');
    }
    for (const item of body.data) {
      const row = transactionSchema.parse(item);
      const result = await store.recordSepayApiTransfer({
        apiId: row.id, payload: toTransfer(row), prefix: config.prefix,
        bankCode: config.bankCode, bankAccountId: config.bankAccountId,
        accountNumber: config.accountNumber, vaNumber: config.vaNumber,
      });
      if (result.event.status === 'pending_core' && result.delivery && !result.delivery.delivered_at) {
        const deliveryResult = await deliverWebhookWithRetry({
          store, delivery: result.delivery, targetUrl: webhookUrl, webhookSecret, fetchFn, logger,
        });
        if (deliveryResult.delivered) await store.finalizeSepayApiTransfer(row.id, deliveryResult.applied === true);
      } else if (result.event.status === 'pending_core' && result.delivery?.core_outcome) {
        await store.finalizeSepayApiTransfer(row.id, result.delivery.core_outcome === 'applied');
      }
      lastId = row.id;
      count += 1;
    }
    hasMore = Boolean(body.meta.pagination.has_more);
    page += 1;
    if (hasMore) await new Promise((resolve) => setTimeout(resolve, 400));
  }
  if (hasMore) throw new Error('SePay reconciliation exceeded 100 pages; cursor unchanged');
  if (lastId) await store.setSepayReconciliationCursor(lastId);
  return count;
}

export function createSepayReconciliationWorker(options) {
  let timer = null;
  let activeRun = null;
  async function runOnce() {
    if (activeRun) return activeRun;
    activeRun = reconcileSepayTransactions(options)
      .catch((error) => { options.logger?.error?.({ err: error }, 'SePay reconciliation failed'); return null; })
      .finally(() => { activeRun = null; });
    return activeRun;
  }
  return {
    start() {
      if (timer || options.intervalMs <= 0) return false;
      timer = setInterval(() => { void runOnce(); }, options.intervalMs);
      timer.unref?.();
      return true;
    },
    async stop() { if (timer) clearInterval(timer); timer = null; if (activeRun) await activeRun; },
    runOnce,
  };
}
