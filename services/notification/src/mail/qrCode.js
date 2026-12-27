import QRCode from 'qrcode';

/**
 * Turns `{ cid, filename, value }` entries into inline PNG attachments. The HTML shows
 * them with `<img src="cid:...">`, because mail clients such as Gmail block data: images.
 */
export function createQrAttachments(qrCodes = []) {
  return Promise.all(qrCodes.map(async ({ cid, filename, value }) => ({
    cid,
    filename,
    contentType: 'image/png',
    contentDisposition: 'inline',
    // margin: the 4-module quiet zone scanners need; width: sharp on high-density screens.
    content: await QRCode.toBuffer(value, { type: 'png', errorCorrectionLevel: 'M', margin: 4, width: 400 }),
  })));
}
