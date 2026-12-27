const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapes untrusted values before they are interpolated into email HTML. */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

const TIME_ZONE = 'Asia/Ho_Chi_Minh';

export const formatDateTime = (value) =>
  new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeStyle: 'short', timeZone: TIME_ZONE }).format(new Date(value));

export const formatCurrency = (amount) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);

export function button(url, label) {
  return `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:#e11d48;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600">${escapeHtml(label)}</a></p>`;
}

/** Wraps the body HTML (already escaped by the caller) in a simple, inline-styled layout. */
export function layout({ title, body }) {
  return `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
  <div style="max-width:560px;margin:24px auto;background:#fff;border-radius:8px;padding:32px">
    <h1 style="margin-top:0;font-size:22px">${escapeHtml(title)}</h1>
    ${body}
    <hr style="border:none;border-top:1px solid #e4e4e7;margin:32px 0 16px">
    <p style="font-size:12px;color:#71717a">Email này được gửi tự động từ hệ thống đặt vé xem phim. Vui lòng không trả lời email này.</p>
  </div>
</body>
</html>`;
}
