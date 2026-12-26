import { CheckCircle2, Clock, Film, RotateCcw, Ticket, XCircle } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/formatters";
import { LAST_BOOKING_STORAGE_KEY } from "./booking";

function parsePositiveInt(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function readLastBookingSummary() {
  try {
    const raw = window.sessionStorage?.getItem(LAST_BOOKING_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

const ERROR_REASON_MESSAGES = {
  payment_failed: "Cổng thanh toán từ chối hoặc không thể hoàn tất giao dịch.",
  cancelled: "Giao dịch đã bị hủy trước khi hoàn tất thanh toán.",
  canceled: "Giao dịch đã bị hủy trước khi hoàn tất thanh toán.",
  user_cancelled: "Giao dịch đã bị hủy trước khi hoàn tất thanh toán.",
  transaction_expired: "Phiên giao dịch tại cổng thanh toán đã hết thời hạn.",
  hold_expired: "Thời gian giữ ghế của bạn đã hết hạn.",
  gateway_error: "Cổng thanh toán gặp sự cố tạm thời trong quá trình xử lý.",
  payment_service_error: "Cổng thanh toán gặp sự cố tạm thời trong quá trình xử lý.",
  amount_mismatch: "Số tiền giao dịch không khớp với đơn đặt vé.",
};

function resolveErrorDetail(searchParams) {
  const raw = (searchParams.get("reason") || searchParams.get("error") || "").trim();
  if (!raw) return null;
  const mapped = ERROR_REASON_MESSAGES[raw.toLowerCase()];
  if (mapped) return mapped;
  return raw.slice(0, 200);
}

function resolveMatchingSavedSummary(savedSummary, queryCode, queryTransactionId) {
  if (!savedSummary) return null;
  if (
    queryTransactionId &&
    savedSummary.transactionId !== null &&
    savedSummary.transactionId !== undefined &&
    String(savedSummary.transactionId).trim() !== queryTransactionId
  ) {
    return null;
  }
  if (
    queryCode &&
    savedSummary.code &&
    String(savedSummary.code).trim().toUpperCase() !== queryCode.toUpperCase()
  ) {
    return null;
  }
  return savedSummary;
}

const STATUS_CONFIG = {
  succeeded: {
    role: "status",
    isRetryable: false,
    title: "Thanh toán thành công",
    description:
      "Giao dịch đã được ghi nhận. Hệ thống đang hoàn tất xác nhận đơn và gửi vé điện tử qua email của bạn.",
    Icon: CheckCircle2,
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    iconClass: "text-emerald-600 dark:text-emerald-400",
  },
  failed: {
    role: "alert",
    isRetryable: true,
    title: "Thanh toán chưa thành công",
    description:
      "Giao dịch không thể hoàn tất hoặc đã bị hủy. Các ghế trong đơn đã được trả về trạng thái trống để bạn có thể đặt lại.",
    Icon: XCircle,
    badgeClass: "border-destructive/40 bg-destructive/10 text-destructive",
    iconClass: "text-destructive",
  },
  expired: {
    role: "alert",
    isRetryable: true,
    title: "Giao dịch đã hết hạn",
    description:
      "Thời gian giữ ghế và thanh toán đã hết. Đơn đặt chỗ đã tự động hết hạn và các ghế đã được giải phóng, bạn có thể chọn lại ghế để đặt lại vé.",
    Icon: Clock,
    badgeClass: "border-destructive/40 bg-destructive/10 text-destructive",
    iconClass: "text-destructive",
  },
  pending: {
    role: "status",
    isRetryable: false,
    title: "Đang xử lý kết quả thanh toán",
    description:
      "Hệ thống đang cập nhật trạng thái giao dịch từ cổng thanh toán. Vui lòng kiểm tra lại trong trang tra cứu đặt chỗ.",
    Icon: Clock,
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    iconClass: "text-amber-600 dark:text-amber-400",
  },
};

export function Component() {
  const [searchParams] = useSearchParams();
  const savedSummary = readLastBookingSummary();

  const rawStatus = (searchParams.get("status") || "").trim().toLowerCase();
  const statusKey = Object.hasOwn(STATUS_CONFIG, rawStatus) ? rawStatus : "pending";
  const meta = STATUS_CONFIG[statusKey];
  const StatusIcon = meta.Icon;

  const queryCode = (searchParams.get("code") || "").trim();
  const queryTransactionId = (searchParams.get("transactionId") || "").trim();
  const queryShowtimeId = parsePositiveInt(searchParams.get("showtimeId"));
  const matchedSummary = resolveMatchingSavedSummary(savedSummary, queryCode, queryTransactionId);

  const code = queryCode || (matchedSummary?.code ? String(matchedSummary.code).trim() : "") || null;
  const transactionId =
    queryTransactionId ||
    (matchedSummary?.transactionId !== null && matchedSummary?.transactionId !== undefined
      ? String(matchedSummary.transactionId).trim()
      : "") ||
    null;
  const totalAmount =
    matchedSummary && Number.isFinite(Number(matchedSummary.totalAmount))
      ? Number(matchedSummary.totalAmount)
      : null;
  const showtimeId = queryShowtimeId ?? parsePositiveInt(matchedSummary?.showtimeId);
  const errorDetail = meta.isRetryable ? resolveErrorDetail(searchParams) : null;

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <title>{`${meta.title} | Cinema`}</title>

      <div role={meta.role} className={`flex flex-col gap-4 rounded-2xl border p-6 sm:p-8 ${meta.badgeClass}`}>
        <div className="flex items-start gap-3">
          <StatusIcon aria-hidden="true" className={`mt-0.5 size-7 shrink-0 ${meta.iconClass}`} />
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{meta.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{meta.description}</p>
            {errorDetail ? (
              <p className="mt-2 text-sm font-medium text-destructive">Chi tiết: {errorDetail}</p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-6">
        <h2 className="text-base font-semibold">Thông tin giao dịch</h2>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
          <div className="rounded-xl border bg-background p-3.5">
            <dt className="text-xs text-muted-foreground">Mã đặt chỗ</dt>
            <dd className="mt-1 font-mono text-base font-bold tracking-wide text-foreground">
              {code ?? "Đang cập nhật"}
            </dd>
          </div>
          <div className="rounded-xl border bg-background p-3.5">
            <dt className="text-xs text-muted-foreground">Mã giao dịch</dt>
            <dd className="mt-1 font-mono text-base font-semibold text-foreground">
              {transactionId ? `#${transactionId}` : "—"}
            </dd>
          </div>
          <div className="rounded-xl border bg-background p-3.5">
            <dt className="text-xs text-muted-foreground">Tổng thanh toán</dt>
            <dd className="mt-1 text-base font-semibold tabular-nums text-foreground">
              {totalAmount !== null ? formatVnd(totalAmount) : "—"}
            </dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-3 border-t pt-5">
          {meta.isRetryable ? (
            <>
              <Button asChild>
                <Link to={showtimeId !== null ? `/showtimes/${showtimeId}/seats` : "/movies"}>
                  <RotateCcw aria-hidden="true" data-icon="inline-start" />
                  {showtimeId !== null ? "Đặt lại ghế" : "Đặt lại vé"}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/guest-bookings">
                  <Ticket aria-hidden="true" data-icon="inline-start" />
                  Tra cứu đặt chỗ
                </Link>
              </Button>
              {showtimeId !== null ? (
                <Button asChild variant="outline">
                  <Link to="/movies">
                    <Film aria-hidden="true" data-icon="inline-start" />
                    Xem phim khác
                  </Link>
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <Button asChild>
                <Link to="/guest-bookings">
                  <Ticket aria-hidden="true" data-icon="inline-start" />
                  Tra cứu đặt chỗ
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/movies">
                  <Film aria-hidden="true" data-icon="inline-start" />
                  Xem phim khác
                </Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
