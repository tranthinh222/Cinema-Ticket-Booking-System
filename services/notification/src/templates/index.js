import { z } from 'zod';
import { button, escapeHtml, formatCurrency, formatDateTime, layout } from './layout.js';

const url = z.url({ protocol: /^https?$/ });
const REDACTED = '[redacted]';

/**
 * One entry per notification_type. `schema` validates the `data` sent by the caller;
 * `render` returns the subject plus HTML and plain-text bodies, and optionally the
 * `qrCodes` whose images the HTML refers to by cid. `redact` hides one-time links and
 * QR tokens from the copy kept in the database.
 */
export const templates = {
  verify_email: {
    schema: z.object({
      fullName: z.string().min(1).max(100),
      verifyUrl: url,
      expiresInHours: z.number().int().positive().default(24),
    }),
    redact: (data) => ({ ...data, verifyUrl: REDACTED }),
    render: ({ fullName, verifyUrl, expiresInHours }) => {
      const subject = 'Xác thực địa chỉ email của bạn';
      const html = layout({
        title: subject,
        body: `<p>Xin chào ${escapeHtml(fullName)},</p>
    <p>Cảm ơn bạn đã đăng ký tài khoản. Vui lòng bấm nút bên dưới để xác thực email.</p>
    ${button(verifyUrl, 'Xác thực email')}
    <p>Liên kết có hiệu lực trong ${expiresInHours} giờ. Nếu bạn không đăng ký, hãy bỏ qua email này.</p>`,
      });
      const text = `Xin chào ${fullName},\n\nVui lòng mở liên kết sau để xác thực email (hiệu lực ${expiresInHours} giờ):\n${verifyUrl}\n\nNếu bạn không đăng ký, hãy bỏ qua email này.`;
      return { subject, html, text };
    },
  },

  reset_password: {
    schema: z.object({
      fullName: z.string().min(1).max(100),
      resetUrl: url,
      expiresInMinutes: z.number().int().positive().default(30),
    }),
    redact: (data) => ({ ...data, resetUrl: REDACTED }),
    render: ({ fullName, resetUrl, expiresInMinutes }) => {
      const subject = 'Đặt lại mật khẩu';
      const html = layout({
        title: subject,
        body: `<p>Xin chào ${escapeHtml(fullName)},</p>
    <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn.</p>
    ${button(resetUrl, 'Đặt lại mật khẩu')}
    <p>Liên kết có hiệu lực trong ${expiresInMinutes} phút và chỉ dùng được một lần. Nếu bạn không yêu cầu, hãy bỏ qua email này; mật khẩu của bạn không thay đổi.</p>`,
      });
      const text = `Xin chào ${fullName},\n\nMở liên kết sau để đặt lại mật khẩu (hiệu lực ${expiresInMinutes} phút):\n${resetUrl}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này.`;
      return { subject, html, text };
    },
  },

  e_ticket: {
    schema: z.object({
      customerName: z.string().min(1).max(100),
      bookingCode: z.string().min(1).max(32),
      movieTitle: z.string().min(1).max(200),
      cinemaName: z.string().min(1).max(200),
      roomName: z.string().min(1).max(100),
      startsAt: z.iso.datetime({ offset: true }),
      // One ticket per seat; qrToken is tickets.qr_token, the only content of the QR code.
      tickets: z.array(z.object({
        seat: z.string().min(1).max(10),
        qrToken: z.string().regex(/^[A-Za-z0-9._-]{16,128}$/, 'Invalid QR token'),
      })).min(1).max(20)
        .refine((tickets) => new Set(tickets.map(({ qrToken }) => qrToken)).size === tickets.length, 'QR tokens must be unique'),
      totalAmount: z.number().int().nonnegative(),
      fullRefundDeadline: z.iso.datetime({ offset: true }).optional(),
      cancellationDeadline: z.iso.datetime({ offset: true }).optional(),
      manageUrl: url.optional(),
    }),
    redact: ({ manageUrl, ...data }) => ({
      ...data,
      ...(manageUrl && { manageUrl: REDACTED }),
      tickets: data.tickets.map((ticket) => ({ ...ticket, qrToken: REDACTED })),
    }),
    render: (data) => {
      const subject = `Vé xem phim ${data.movieTitle} – Mã đặt chỗ ${data.bookingCode}`;
      const rows = [
        ['Mã đặt chỗ', data.bookingCode],
        ['Phim', data.movieTitle],
        ['Rạp', `${data.cinemaName} – ${data.roomName}`],
        ['Suất chiếu', formatDateTime(data.startsAt)],
        ['Ghế', data.tickets.map(({ seat }) => seat).join(', ')],
        ['Tổng tiền', formatCurrency(data.totalAmount)],
      ];
      const table = rows
        .map(([label, value]) => `<tr><td style="padding:6px 12px 6px 0;color:#71717a">${label}</td><td style="padding:6px 0;font-weight:600">${escapeHtml(value)}</td></tr>`)
        .join('');
      const qrCodes = data.tickets.map(({ qrToken }, index) => ({
        cid: `ticket-${index + 1}@cinema`,
        filename: `ve-${index + 1}.png`,
        value: qrToken,
      }));
      const ticketBlocks = data.tickets
        .map(({ seat }, index) => `<div style="margin:16px 0;padding:16px;border:1px dashed #a1a1aa;border-radius:8px;text-align:center">
      <p style="margin:0 0 8px;font-weight:600">Ghế ${escapeHtml(seat)}</p>
      <img src="cid:${qrCodes[index].cid}" width="200" height="200" alt="Mã QR của vé ghế ${escapeHtml(seat)}" style="display:block;margin:0 auto">
    </div>`)
        .join('');
      const html = layout({
        title: 'Đặt vé thành công',
        body: `<p>Xin chào ${escapeHtml(data.customerName)},</p>
    <p>Cảm ơn bạn đã đặt vé. Thông tin vé của bạn:</p>
    <table style="border-collapse:collapse">${table}</table>
    <p>Vui lòng đưa mã QR của từng vé cho nhân viên soát vé. Không chia sẻ mã QR cho người khác.</p>
    ${data.fullRefundDeadline && data.cancellationDeadline ? `<p>Hủy toàn bộ đơn chậm nhất ${escapeHtml(formatDateTime(data.fullRefundDeadline))}: hoàn 100%. Sau mốc đó đến chậm nhất ${escapeHtml(formatDateTime(data.cancellationDeadline))}: hoàn 70%. Sau thời điểm này không thể hủy vé. Số tiền hoàn được làm tròn xuống đến đồng.</p>` : ''}
    ${ticketBlocks}
    ${data.manageUrl ? button(data.manageUrl, 'Xem chi tiết đặt chỗ') : ''}`,
      });
      const policyText = data.fullRefundDeadline && data.cancellationDeadline ? `\n\nHủy toàn bộ đơn chậm nhất ${formatDateTime(data.fullRefundDeadline)}: hoàn 100%. Sau đó đến chậm nhất ${formatDateTime(data.cancellationDeadline)}: hoàn 70%. Sau đó không thể hủy vé.` : '';
      const text = `Xin chào ${data.customerName},\n\nĐặt vé thành công.\n${rows.map(([l, v]) => `${l}: ${v}`).join('\n')}\n\nMã QR nằm trong phần hình ảnh của email. Nếu không xem được, hãy đọc mã đặt chỗ ${data.bookingCode} cho nhân viên tại quầy.${policyText}${data.manageUrl ? `\n\nXem chi tiết: ${data.manageUrl}` : ''}`;
      return { subject, html, text, qrCodes };
    },
  },

  booking_cancelled: {
    schema: z.object({
      customerName: z.string().min(1).max(100),
      bookingCode: z.string().min(1).max(32),
      movieTitle: z.string().min(1).max(200),
      startsAt: z.iso.datetime({ offset: true }),
      refundAmount: z.number().int().nonnegative(),
      refundPercent: z.number().int().min(0).max(100),
      refundPending: z.boolean().optional(),
    }),
    render: (data) => {
      const subject = `Đã hủy đặt chỗ ${data.bookingCode}`;
      const refundText = data.refundPending
        ? `Khoản hoàn ${formatCurrency(data.refundAmount)} (${data.refundPercent}%) đang chờ rạp xử lý thủ công. Vui lòng liên hệ rạp để cung cấp thông tin nhận tiền; chưa có khoản tiền nào được hoàn.`
        : data.refundPercent
          ? `Đã hoàn ${formatCurrency(data.refundAmount)} (${data.refundPercent}%) qua cổng thanh toán giả lập.`
          : 'Đơn chưa thanh toán nên không phát sinh hoàn tiền.';
      const html = layout({
        title: 'Đặt chỗ đã được hủy',
        body: `<p>Xin chào ${escapeHtml(data.customerName)},</p>
    <p>Đặt chỗ <strong>${escapeHtml(data.bookingCode)}</strong> cho phim <strong>${escapeHtml(data.movieTitle)}</strong>
    (suất ${escapeHtml(formatDateTime(data.startsAt))}) đã được hủy.</p>
    <p>${escapeHtml(refundText)}</p>`,
      });
      const text = `Xin chào ${data.customerName},\n\nĐặt chỗ ${data.bookingCode} (phim ${data.movieTitle}, suất ${formatDateTime(data.startsAt)}) đã được hủy.\n${refundText}`;
      return { subject, html, text };
    },
  },
};

export const notificationTypes = Object.keys(templates);

/** Validates `data` for the given type and renders the email. Throws a ZodError on invalid data. */
export function renderTemplate(type, data) {
  const template = templates[type];
  if (!template) throw new Error(`Unknown notification type: ${type}`);
  return template.render(template.schema.parse(data));
}

/** The part of `data` that may be stored: validated, without links or QR tokens that grant access. */
export function redactPayload(type, data) {
  const { schema, redact = (value) => value } = templates[type];
  return redact(schema.parse(data));
}
