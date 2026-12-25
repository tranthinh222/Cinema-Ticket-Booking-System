import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createQrAttachments } from '../src/mail/qrCode.js';

describe('QR attachments', () => {
  test('are inline PNG images, one per code', async () => {
    const attachments = await createQrAttachments([
      { cid: 'a@cinema', filename: 'a.png', value: 'ticket-token-a-0001' },
      { cid: 'b@cinema', filename: 'b.png', value: 'ticket-token-b-0001' },
    ]);
    assert.deepEqual(attachments.map(({ cid }) => cid), ['a@cinema', 'b@cinema']);
    for (const { content, contentType, contentDisposition } of attachments) {
      assert.equal(contentType, 'image/png');
      assert.equal(contentDisposition, 'inline');
      assert.equal(content.subarray(1, 4).toString('latin1'), 'PNG');
    }
    assert.notDeepEqual(attachments[0].content, attachments[1].content);
  });

  test('emails without codes have no attachments', async () => {
    assert.deepEqual(await createQrAttachments(), []);
  });
});
