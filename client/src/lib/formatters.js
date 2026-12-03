const vndFormatter = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
});

const vietnamDateFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const vietnamTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatVnd(amount) {
  if (!Number.isFinite(amount)) {
    throw new TypeError("Amount must be a finite number");
  }

  return vndFormatter.format(amount);
}

export function formatVietnamDateTime(value) {
  const date = new Date(value);
  return `${vietnamDateFormatter.format(date)}, ${vietnamTimeFormatter.format(date)}`;
}
