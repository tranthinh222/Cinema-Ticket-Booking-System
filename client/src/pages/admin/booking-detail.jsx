import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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

function ManualRefundAction({ booking, source, onCompleted }) {
  const referenceId = useId();
  const [reference, setReference] = useState("");
  const [confirming, setConfirming] = useState(false);
  const confirm = useMutation({ mutationFn: () => source.confirmManualRefund(booking.id, reference.trim()), onSuccess: onCompleted });
  return <form className="space-y-3 rounded-lg border border-amber-400/50 bg-amber-500/10 p-4" onSubmit={(event) => {
    event.preventDefault();
    if (!confirming) { setConfirming(true); return; }
    confirm.mutate();
  }}>
    <p className="font-semibold">Chờ hoàn tiền thủ công: {formatVnd(booking.refundAmount)}</p>
    <p className="text-sm text-muted-foreground">{booking.refundDemoEnabled
      ? "Tạo mã cho bài demo rồi xác nhận để đánh dấu khoản hoàn là đã hoàn."
      : `Liên hệ ${booking.customerName} qua ${booking.customerEmail} hoặc ${booking.customerPhone} để xác nhận tài khoản nhận tiền. Chỉ ghi nhận sau khi rạp đã chuyển khoản.`}</p>
    <div className="grid gap-1"><label htmlFor={referenceId} className="text-sm font-medium">Mã tham chiếu chuyển khoản</label>
      <div className="flex flex-wrap gap-2"><input id={referenceId} required maxLength={100} value={reference} disabled={confirm.isPending} onChange={(event) => { setReference(event.target.value); setConfirming(false); confirm.reset(); }}
        className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3" placeholder="Nhập mã giao dịch đã chuyển" />
      {booking.refundDemoEnabled && <Button type="button" variant="outline" className="h-11" onClick={() => {
        setReference(`DEMO-${booking.code}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
        setConfirming(false);
        confirm.reset();
      }} disabled={confirm.isPending}>Tạo mã hoàn tiền demo</Button>}</div>
    </div>
    {confirming && <p role="alert" className="text-sm font-medium">Xác nhận đã hoàn {formatVnd(booking.refundAmount)} cho khách? Hành động này không thể hoàn tác.</p>}
    {confirm.isError && <p role="alert" className="text-sm text-destructive">{confirm.error.status === 409 ? "Khoản hoàn đã được xử lý. Vui lòng tải lại chi tiết." : "Chưa thể ghi nhận hoàn tiền. Vui lòng thử lại."}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={confirm.isPending}>{confirm.isPending ? "Đang ghi nhận…" : confirming ? "Xác nhận đã hoàn" : "Ghi nhận hoàn tiền"}</Button>
      {confirming && <Button type="button" variant="outline" disabled={confirm.isPending} onClick={() => setConfirming(false)}>Quay lại</Button>}
    </div>
  </form>;
}

function BookingDetails({ booking, statusLabels, source, onCompleted }) {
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
          ...(booking.status === "cancelled" ? [["Hoàn tiền", booking.refundAmount && !booking.refundedAt ? `Chờ rạp hoàn thủ công ${formatVnd(booking.refundAmount)} (${booking.refundPercent}%)` : booking.refundPercent ? `${formatVnd(booking.refundAmount)} (${booking.refundPercent}%) · ${optionalDate(booking.refundedAt)}` : "Không phát sinh hoàn tiền"]] : []),
        ]} />
        {booking.manualRefundReference && <p className="text-sm text-muted-foreground">Mã tham chiếu hoàn tiền: {booking.manualRefundReference}</p>}
      </section>
      {booking.status === "cancelled" && booking.refundAmount > 0 && !booking.refundedAt &&
        <ManualRefundAction booking={booking} source={source} onCompleted={onCompleted} />}
    </div>
  );
}

function BookingDetailContent({ bookingId, statusLabels, source, viewer }) {
  const detail = useBookingDetail(source, viewer, bookingId);
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState("");
  if (detail.isPending) return <BookingLoading>Đang tải chi tiết đặt chỗ…</BookingLoading>;
  if (detail.isError) return <BookingError detail error={detail.error} onRetry={() => detail.refetch()} />;
  return <>{notice && <p role="status" className="mb-4 rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-200">{notice}</p>}
    <BookingDetails booking={detail.data} statusLabels={statusLabels} source={source} onCompleted={() => {
      setNotice(`Đã hoàn tiền ${formatVnd(detail.data.refundAmount)}.`);
      void detail.refetch();
      void queryClient.invalidateQueries({ queryKey: ["admin-bookings", viewer.id, viewer.role, viewer.cinema_id, "list"] });
    }} /></>;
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
