import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ZodError } from 'zod';
import { escapeHtml } from '../src/templates/layout.js';
import { notificationTypes, redactPayload, renderTemplate } from '../src/templates/index.js';
import { createMailer } from '../src/mail/transport.js';

const samples = {
  verify_email: { fullName: 'Nguyễn Văn A', verifyUrl: 'http://localhost:5173/verify-email?token=abc' },
  reset_password: { fullName: 'Nguyễn Văn A', resetUrl: 'http://localhost:5173/reset-password?token=abc' },
  e_ticket: {
    customerName: 'Nguyễn Văn A',
    bookingCode: 'BK7Q2M',
    movieTitle: 'Phim mẫu',
    cinemaName: 'Rạp mẫu Sao Mai',
    roomName: 'Phòng 01',
    startsAt: '2026-12-20T19:30:00+07:00',
    fullRefundDeadline: '2026-12-19T12:30:00Z',
    cancellationDeadline: '2026-12-20T09:30:00Z',
    tickets: [{ seat: 'A1', qrToken: 'qr-token-seat-a1-0001' }, { seat: 'A2', qrToken: 'qr-token-seat-a2-0001' }],
    totalAmount: 130000,
  },
  booking_cancelled: {
    customerName: 'Nguyễn Văn A',
    bookingCode: 'BK7Q2M',
    movieTitle: 'Phim mẫu',
    startsAt: '2026-12-20T19:30:00+07:00',
    refundAmount: 91000,
    refundPercent: 70,
  },
};

describe('email templates', () => {
  test('there is a sample for every notification type', () => {
    assert.deepEqual(Object.keys(samples).sort(), [...notificationTypes].sort());
  });

  for (const type of Object.keys(samples)) {
    test(`${type} renders subject, html and text`, () => {
      const email = renderTemplate(type, samples[type]);
      assert.ok(email.subject.length > 0);
      assert.match(email.html, /^<!DOCTYPE html>/);
      assert.ok(email.text.includes('Nguyễn Văn A'));
    });
  }

  test('e_ticket formats time in Vietnam time zone and amount in VND', () => {
    const { text } = renderTemplate('e_ticket', samples.e_ticket);
    assert.match(text, /19:30/);
    assert.match(text, /130\.000\s?₫/);
    assert.match(text, /hoàn 100%/);
    assert.match(text, /hoàn 70%/);
  });

  test('cancellation email states the simulated refund amount and tier', () => {
    const { text } = renderTemplate('booking_cancelled', samples.booking_cancelled);
    assert.match(text, /91\.000\s?₫/);
    assert.match(text, /70%/);
  });

  test('cancellation email keeps a manual refund pending rather than claiming it was paid', () => {
    const { text, html } = renderTemplate('booking_cancelled', { ...samples.booking_cancelled, refundPending: true });
    assert.match(text, /đang chờ rạp xử lý thủ công/);
    assert.match(text, /chưa có khoản tiền nào được hoàn/);
    assert.doesNotMatch(html, /Đã hoàn/);
  });

  test('e_ticket needs one valid, distinct QR token per seat', () => {
    const [first, second] = samples.e_ticket.tickets;
    for (const tickets of [[], [{ seat: 'A1' }], [{ ...first, qrToken: 'short' }], [first, { ...second, qrToken: first.qrToken }]]) {
      assert.throws(() => renderTemplate('e_ticket', { ...samples.e_ticket, tickets }), ZodError);
    }
  });

  test('e_ticket shows one QR image per seat and never prints the token', () => {
    const { html, text, qrCodes } = renderTemplate('e_ticket', samples.e_ticket);
    assert.deepEqual(qrCodes.map(({ value }) => value), samples.e_ticket.tickets.map(({ qrToken }) => qrToken));
    for (const { cid, value } of qrCodes) {
      assert.ok(html.includes(`src="cid:${cid}"`));
      assert.ok(!html.includes(value) && !text.includes(value));
    }
  });

  test('the stored payload has no links or QR tokens', () => {
    for (const type of notificationTypes) {
      const data = type === 'e_ticket' ? { ...samples[type], manageUrl: 'http://localhost:5173/b?token=abc' } : samples[type];
      assert.doesNotMatch(JSON.stringify(redactPayload(type, data)), /token=|qr-token/, type);
    }
    assert.equal(redactPayload('e_ticket', samples.e_ticket).bookingCode, 'BK7Q2M');
    assert.equal(redactPayload('e_ticket', samples.e_ticket).tickets[1].seat, 'A2');
  });

  test('user-supplied values are HTML-escaped', () => {
    const { html } = renderTemplate('verify_email', {
      ...samples.verify_email,
      fullName: '<script>alert(1)</script>',
    });
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;'));
  });

  test('rejects invalid data and non-http links', () => {
    assert.throws(() => renderTemplate('verify_email', { fullName: 'A' }), ZodError);
    assert.throws(
      () => renderTemplate('verify_email', { fullName: 'A', verifyUrl: 'javascript:alert(1)' }),
      ZodError,
    );
  });

  test('escapeHtml escapes all special characters', () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });
});

describe('mailer', () => {
  test('sends with the configured sender', async () => {
    const sent = [];
    const transport = { sendMail: async (message) => { sent.push(message); return { messageId: '<id@test>' }; } };
    const mailer = createMailer({ transport, from: 'Cinema <no-reply@cinema.local>' });

    const result = await mailer.send({ to: 'a@example.com', subject: 'S', html: '<p>H</p>', text: 'T' });

    assert.equal(result.messageId, '<id@test>');
    assert.equal(sent[0].from, 'Cinema <no-reply@cinema.local>');
    assert.equal(sent[0].to, 'a@example.com');
  });

  test('keeps the Message-ID stable for the same email', async () => {
    const sent = [];
    const transport = { sendMail: async (message) => { sent.push(message); return { messageId: message.messageId }; } };
    const mailer = createMailer({ transport, from: 'Cinema <no-reply@cinema.local>' });
    const { messageId } = await mailer.send({ to: 'a@example.com', subject: 'S', html: 'H', text: 'T', dedupeId: 'abc' });
    assert.equal(messageId, '<abc@cinema.local>');
  });
});
