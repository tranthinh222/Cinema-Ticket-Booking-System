import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { formatVietnamDateTime, formatVnd } from "@/lib/formatters";
import { useBookingDetail } from "./booking-data";
import { BookingError, BookingLoading } from "./booking-feedback";
import { BookingStatusBadge } from "./booking-status-badge";

const seatTypes = { standard: "Ghế thường", vip: "Ghế VIP", couple: "Ghế đôi" };

function optionalDate(timestamp) {
  return timestamp ? formatVietnamDateTime(timestamp) : "Chưa ghi nhận";
}

function BookingFields({ fields }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {fields.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="break-words font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function BookingDetails({ booking, statusLabels }) {
  const { showtime } = booking;
  return (
    <div className="space-y-5">
      <BookingFields fields={[
        ["Mã đặt chỗ", booking.code],
        ["Trạng thái đặt chỗ", <BookingStatusBadge key="status" status={booking.status} label={statusLabels[booking.status]} />],
        ["Cụm rạp", booking.cinemaName],
        ["Phòng chiếu", showtime.roomName],
        ["Phim", showtime.movieTitle],
        ["Suất chiếu", `${formatVietnamDateTime(showtime.startsAt)} · ${showtime.format}`],
      ]} />

      <section className="space-y-2 border-t pt-4">
        <h3 className="font-semibold">Ghế đã đặt</h3>
        {booking.seats.length ? (
          <ul className="divide-y rounded-lg border">
            {booking.seats.map(seat => {
              const label = seat.rowLabel + seat.columnNumber;
              return (
                <li key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-3 py-2">
                  <span>
                    <strong>{label}</strong>
                    {" · "}{seatTypes[seat.type] ?? seat.type}
                    {seat.span > 1 && ` · ${seat.span} vị trí`}
                  </span>
                  <span className="tabular-nums">{formatVnd(seat.unitPrice)}</span>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Đơn này chưa có ghế.</p>}
      </section>

      <section className="space-y-2 border-t pt-4">
        <h3 className="font-semibold">Combo bắp nước</h3>
        {booking.combos.length ? (
          <ul className="divide-y rounded-lg border">
            {booking.combos.map(({ name, quantity, unitPrice }, index) => (
              <li key={index} className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-3 py-2">
                <span className="min-w-0 break-words"><strong>{name}</strong> · Số lượng {quantity}</span>
                <span className="tabular-nums">{formatVnd(unitPrice)} / combo</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Đơn này không có combo.</p>}
        <dl className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
          {[
            ["Tiền vé", booking.seatsAmount],
            ["Tiền combo", booking.combosAmount],
            ["Tổng tiền", booking.totalAmount],
          ].map(([label, amount]) => (
            <div key={label} className="flex justify-between gap-3 last:border-t last:pt-2 last:font-semibold">
              <dt>{label}</dt><dd className="tabular-nums">{formatVnd(amount)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="space-y-2 border-t pt-4">
        <h3 className="font-semibold">Mốc trạng thái</h3>
        <BookingFields fields={[
          ["Tạo đơn", formatVietnamDateTime(booking.createdAt)],
          ["Xác nhận", optionalDate(booking.confirmedAt)],
          ["Hủy", optionalDate(booking.cancelledAt)],
          ...(booking.status === "cancelled" ? [["Hoàn tiền", booking.refundPercent ? `${formatVnd(booking.refundAmount)} (${booking.refundPercent}%) · ${optionalDate(booking.refundedAt)}` : "Không phát sinh hoàn tiền"]] : []),
        ]} />
      </section>
    </div>
  );
}

function BookingDetailContent({ bookingId, statusLabels, source, viewer }) {
  const detail = useBookingDetail(source, viewer, bookingId);
  if (detail.isPending) return <BookingLoading>Đang tải chi tiết đặt chỗ…</BookingLoading>;
  if (detail.isError) return <BookingError detail error={detail.error} onRetry={() => detail.refetch()} />;
  return <BookingDetails booking={detail.data} statusLabels={statusLabels} />;
}

export function BookingDetail({ booking, statusLabels, source, viewer }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button type="button" variant="outline" aria-label={`Xem chi tiết ${booking.code}`}>
          Xem chi tiết
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-card p-4 text-card-foreground shadow-lg sm:p-6">
          <header className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b pb-3">
            <div className="min-w-0">
              <Dialog.Title className="break-words text-xl font-semibold">Chi tiết đặt chỗ {booking.code}</Dialog.Title>
              <Dialog.Description className="text-sm text-muted-foreground">Suất chiếu, ghế, combo và các khoản tiền đã lưu trên đơn.</Dialog.Description>
            </div>
            <Dialog.Close asChild><Button type="button" variant="outline">Đóng</Button></Dialog.Close>
          </header>
          <BookingDetailContent bookingId={booking.id} statusLabels={statusLabels} source={source} viewer={viewer} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
