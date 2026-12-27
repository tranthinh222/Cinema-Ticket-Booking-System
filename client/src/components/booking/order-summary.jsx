import { ArrowLeft, CalendarClock, CheckCircle2, Film, MapPin, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBooking } from "@/features/booking/use-booking";
import { useHoldCountdown } from "@/features/booking/hold-countdown";
import { formatVietnamDateTime, formatVnd } from "@/lib/formatters";

const SEAT_TYPE_LABELS = {
  standard: "Thường",
  vip: "VIP",
  couple: "Ghế đôi",
};

const DAY_TYPE_LABELS = {
  weekday: "Ngày thường",
  weekend: "Cuối tuần",
  holiday: "Ngày lễ",
};

function safeFormatShowtime(startsAt) {
  if (!startsAt) return "Chưa cập nhật";
  const parsed = new Date(startsAt);
  if (Number.isNaN(parsed.getTime())) return "Chưa cập nhật";
  return formatVietnamDateTime(parsed);
}

function formatSeatLabel(seat, index) {
  const rowLabel = seat.rowLabel ?? seat.row_label;
  const columnNumber = seat.columnNumber ?? seat.column_number;
  const seatId = seat.seatId ?? seat.seat_id ?? seat.id;
  if (rowLabel && columnNumber) {
    return `${rowLabel}${columnNumber}`;
  }
  if (seatId) {
    return `Ghế #${seatId}`;
  }
  return `Ghế ${index + 1}`;
}

export function OrderSummary({ mode = "sidebar" }) {
  const {
    state,
    pricing,
    pricingError,
    pricesLoading,
    pricesError,
    onRetryPrices,
    setStep,
    prevStep,
    confirmBooking,
  } = useBooking();
  const isFinal = mode === "final";
  const { showtime, customer, submission } = state;
  const isSubmitting = submission.status === "submitting";
  const totalComboCount = pricing.combos.reduce((sum, item) => sum + item.quantity, 0);
  const { phase: holdPhase } = useHoldCountdown(state.holdExpiresAt);
  const holdExpired = holdPhase === "expired";
  const confirmDisabled = isSubmitting || holdExpired || pricesLoading || Boolean(pricesError) || Boolean(pricingError);
  const showtimeMs = Date.parse(showtime.startsAt);

  return (
    <section
      aria-labelledby={isFinal ? "final-summary-heading" : "sidebar-summary-heading"}
      className="flex flex-col gap-5 rounded-2xl border bg-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2
            id={isFinal ? "final-summary-heading" : "sidebar-summary-heading"}
            className="text-xl font-semibold tracking-tight"
          >
            {isFinal ? "Bước 3: Tóm tắt đơn đặt vé" : "Tóm tắt đơn"}
          </h2>
          {isFinal && (
            <p className="mt-1 text-sm text-muted-foreground">
              Kiểm tra kỹ ghế, combo bắp nước và thông tin nhận vé trước khi xác nhận.
            </p>
          )}
        </div>
        {showtime.startsAt && pricing.dayType && (
          <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground">
            {DAY_TYPE_LABELS[pricing.dayType] ?? pricing.dayType}
          </span>
        )}
      </div>

      <div className="grid gap-2 rounded-xl border bg-background p-4 text-sm">
        <p className="flex items-center gap-2 font-semibold">
          <Film aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <span>{showtime.movieTitle || "Suất chiếu đang chọn"}</span>
        </p>
        <p className="flex items-center gap-2 text-muted-foreground">
          <MapPin aria-hidden="true" className="size-4 shrink-0" />
          <span>
            {showtime.cinemaName || "Cụm rạp Cinema"}
            {showtime.roomName ? ` · ${showtime.roomName}` : ""}
          </span>
        </p>
        <p className="flex items-center gap-2 text-muted-foreground">
          <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
          <span>
            {safeFormatShowtime(showtime.startsAt)} · Định dạng {showtime.format || "2D"}
          </span>
        </p>
      </div>

      <div className="grid gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Ticket aria-hidden="true" className="size-4 text-primary" />
          Ghế đã chọn ({state.seats.length})
        </h3>
        {pricesLoading && state.seats.length > 0 && (
          <div role="status" aria-label="Đang tải bảng giá vé" className="grid gap-2">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-3/4" />
          </div>
        )}
        {!pricesLoading && pricesError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <span>Chưa tải được bảng giá vé. Vui lòng thử lại để tính tổng tiền chính xác.</span>
            {onRetryPrices && (
              <Button type="button" size="sm" variant="outline" onClick={onRetryPrices}>
                Thử lại
              </Button>
            )}
          </div>
        )}
        {!pricesLoading && !pricesError && pricingError && state.seats.length > 0 && (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            Chưa đủ bảng giá cho một số ghế đang giữ. Hệ thống sẽ cập nhật giá ngay khi dữ liệu sẵn sàng.
          </p>
        )}
        {!pricesLoading && pricing.seats.length > 0 ? (
          <ul className="grid gap-1.5 text-sm">
            {pricing.seats.map((seat, index) => (
              <li key={seat.seatId ?? `${index}`} className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  <strong className="font-medium text-foreground">{formatSeatLabel(seat, index)}</strong>{" "}
                  ({SEAT_TYPE_LABELS[seat.seatType] ?? seat.seatType})
                </span>
                <span className="font-medium tabular-nums">{formatVnd(seat.unitPrice)}</span>
              </li>
            ))}
          </ul>
        ) : state.seats.length > 0 ? (
          <ul className="grid gap-1.5 text-sm">
            {state.seats.map((seat, index) => {
              const seatType = seat.seatType ?? seat.seat_type ?? "standard";
              const seatId = seat.seatId ?? seat.seat_id ?? seat.id ?? index;
              return (
                <li key={seatId} className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">
                    <strong className="font-medium text-foreground">{formatSeatLabel(seat, index)}</strong>{" "}
                    ({SEAT_TYPE_LABELS[seatType] ?? seatType})
                  </span>
                  <span className="text-xs text-muted-foreground">{pricesLoading ? "Đang tính…" : "—"}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            Chưa có ghế được giữ. Sơ đồ chọn ghế sẽ được gắn vào trước bước thanh toán ở đợt tích hợp tiếp theo.
          </p>
        )}
      </div>

      <div className="grid gap-2 border-t pt-4">
        <h3 className="text-sm font-semibold">Bắp nước ({totalComboCount})</h3>
        {pricing.combos.length > 0 ? (
          <ul className="grid gap-1.5 text-sm">
            {pricing.combos.map((combo) => (
              <li key={combo.comboId} className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  {combo.name || `Combo #${combo.comboId}`} × {combo.quantity}
                </span>
                <span className="font-medium tabular-nums">{formatVnd(combo.lineTotal)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Chưa chọn bắp nước</p>
        )}
      </div>

      {isFinal && (
        <div className="grid gap-2 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Thông tin nhận vé</h3>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setStep("customer")}>
              Chỉnh sửa thông tin
            </Button>
          </div>
          <dl className="grid gap-1.5 rounded-xl border bg-background p-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">Họ và tên</dt>
              <dd className="font-medium break-words">{customer.fullName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Email</dt>
              <dd className="font-medium break-all">{customer.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Số điện thoại</dt>
              <dd className="font-medium">{customer.phone}</dd>
            </div>
          </dl>
        </div>
      )}

      <dl className="grid gap-2 border-t pt-4 text-sm">
        <div className="flex items-center justify-between">
          <dt className="text-muted-foreground">Tiền vé</dt>
          <dd className="font-medium tabular-nums">{formatVnd(pricing.seatsAmount)}</dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-muted-foreground">Tiền bắp nước</dt>
          <dd className="font-medium tabular-nums">{formatVnd(pricing.combosAmount)}</dd>
        </div>
        <div className="flex items-center justify-between border-t pt-2 text-base font-bold">
          <dt>Tổng cộng</dt>
          <dd className="text-primary tabular-nums">{formatVnd(pricing.totalAmount)}</dd>
        </div>
      </dl>

      {isFinal && Number.isFinite(showtimeMs) && <p className="rounded-xl border bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
        Chính sách hủy cả đơn: chậm nhất {formatVietnamDateTime(new Date(showtimeMs - 24 * 3_600_000))} hoàn 100%; sau đó đến chậm nhất {formatVietnamDateTime(new Date(showtimeMs - 3 * 3_600_000))} hoàn 70%; sau đó không thể hủy. Số tiền hoàn gồm vé và combo, làm tròn xuống đến đồng. Đơn chưa thanh toán không phát sinh hoàn tiền.
      </p>}

      {isFinal && submission.status === "succeeded" && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/10 p-4 text-sm text-foreground"
        >
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
          <div>
            <p className="font-semibold">Đơn đặt vé đã sẵn sàng xác nhận</p>
            <p className="mt-0.5 text-muted-foreground">
              Thông tin đơn và tổng tiền {formatVnd(submission.booking?.totalAmount ?? pricing.totalAmount)} đã được ghi nhận qua state đặt vé.
            </p>
          </div>
        </div>
      )}

      {isFinal && submission.status === "error" && (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {submission.error}
        </div>
      )}

      {isFinal && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={prevStep}>
            <ArrowLeft aria-hidden="true" data-icon="inline-start" />
            Quay lại thông tin
          </Button>
          <Button
            type="button"
            disabled={confirmDisabled}
            onClick={() => {
              void confirmBooking();
            }}
          >
            {isSubmitting ? "Đang xử lý…" : holdExpired ? "Đã hết thời gian giữ ghế" : "Xác nhận đặt vé"}
          </Button>
        </div>
      )}
    </section>
  );
}
