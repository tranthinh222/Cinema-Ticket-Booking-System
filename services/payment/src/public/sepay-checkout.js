const heading = document.getElementById('payment-heading');
const description = document.getElementById('payment-description');
const status = document.getElementById('payment-status');
const note = document.getElementById('payment-note');
const qr = document.getElementById('payment-qr');
const statusUrl = new URL(window.location.href);
statusUrl.pathname += '/status';

function scheduleCheck() {
  window.setTimeout(checkStatus, 4000);
}

async function checkStatus() {
  if (document.hidden) {
    scheduleCheck();
    return;
  }

  try {
    const response = await fetch(statusUrl, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('Cannot check payment status');
    const payment = await response.json();

    if (payment.confirmed) {
      window.location.replace(payment.returnUrl);
      return;
    }

    if (payment.status !== 'pending') {
      heading.textContent = 'Trạng thái thanh toán';
      description.textContent = payment.awaitingCore
        ? 'Đã ghi nhận tiền chuyển khoản nhưng đơn đặt vé chưa được xác nhận. Vui lòng không chuyển thêm tiền và liên hệ hỗ trợ nếu trạng thái không cập nhật.'
        : 'Giao dịch không còn chờ thanh toán.';
      status.textContent = payment.label;
      if (qr) qr.hidden = true;

      note.textContent = payment.awaitingCore
        ? 'Hãy giữ lại mã giao dịch ngân hàng để được hỗ trợ đối soát.'
        : '';
      if (!payment.awaitingCore) {
        const link = document.createElement('a');
        link.href = payment.returnUrl;
        link.textContent = 'Quay lại đơn đặt vé';
        note.append(link);
      }
    }

    if (payment.keepPolling) scheduleCheck();
  } catch {
    scheduleCheck();
  }
}

scheduleCheck();
