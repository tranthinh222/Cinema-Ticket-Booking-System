import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { deliverWebhookWithRetry } from '../services/webhookService.js';

const payloadSchema = z.object({
  id: z.number().int().positive().safe(),
  gateway: z.string(),
  transactionDate: z.string(),
  accountNumber: z.string(),
  subAccount: z.string().nullish(),
  code: z.string().nullish(),
  transferType: z.string(),
  transferAmount: z.number().int().positive(),
  referenceCode: z.string().nullish(),
}).passthrough();

function verifiedSignature(req, secret) {
  if (!secret || !Buffer.isBuffer(req.body)) return false;
  const timestamp = req.get('x-sepay-timestamp');
  const signature = req.get('x-sepay-signature');
  if (!/^\d{10}$/.test(timestamp || '') || !/^sha256=[0-9a-fA-F]{64}$/.test(signature || '')) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret)
    .update(timestamp).update('.').update(req.body).digest();
  const received = Buffer.from(signature.slice(7), 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

export function createSepayWebhookHandler({ store, config, webhookUrl, webhookSecret, fetchFn }) {
  return [express.raw({ type: 'application/json', limit: '100kb' }), async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!store || !config?.enabled || !config.webhookSecret || !webhookSecret || !config.bankCode || !config.accountNumber) {
      return res.status(503).json({ success: false });
    }
    if (!verifiedSignature(req, config.webhookSecret)) {
      return res.status(401).json({ success: false });
    }
    let payload;
    try {
      payload = payloadSchema.parse(JSON.parse(req.body.toString('utf8')));
    } catch {
      return res.status(400).json({ success: false });
    }
    try {
      const result = await store.recordSepayTransfer({
        payload,
        prefix: config.prefix,
        bankCode: config.bankCode,
        accountNumber: config.accountNumber,
        vaNumber: config.vaNumber,
      });
      if (result.event.status !== 'pending_core') {
        return res.status(200).json({ success: result.event.verdict === true });
      }
      if (result.delivery?.delivered_at && result.delivery.core_outcome) {
        const event = await store.finalizeSepayTransfer(payload.id, result.delivery.core_outcome === 'applied');
        return res.status(200).json({ success: event.verdict === true });
      }
      if (!result.delivery) return res.status(503).json({ success: false });
      const outcome = await deliverWebhookWithRetry({
        store,
        delivery: result.delivery,
        targetUrl: webhookUrl,
        webhookSecret,
        fetchFn,
        logger: req.log,
      });
      if (!outcome.delivered) return res.status(503).json({ success: false });
      const event = await store.finalizeSepayTransfer(payload.id, outcome.applied === true);
      return res.status(200).json({ success: event.verdict === true });
    } catch (error) {
      return next(error);
    }
  }];
}
