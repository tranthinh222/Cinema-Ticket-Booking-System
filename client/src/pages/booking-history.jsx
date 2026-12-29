import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { Link } from "react-router";
import { CircleCheck, CircleHelp, CircleX, Clock3, TimerOff } from "lucide-react";
import { RequireRole } from "@/auth/require-role";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatVietnamDateTime, formatVnd } from "@/lib/formatters";
import { sessionRequest, useSession } from "@/lib/session";

const pageSize = 10;
const statusMeta = {
  pending: { label: "Chờ thanh toán", Icon: Clock3, tone: "border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-200" },
  confirmed: { label: "Đã xác nhận", Icon: CircleCheck, tone: "border-emerald-500/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200" },
  cancelled: { label: "Đã hủy", Icon: CircleX, tone: "border-rose-500/35 bg-rose-500/15 text-rose-800 dark:text-rose-200" },
  expired: { label: "Hết hạn", Icon: TimerOff, tone: "border-slate-500/35 bg-slate-500/15 text-slate-700 dark:text-slate-200" },
  unknown: { label: "Chưa xác định", Icon: CircleHelp, tone: "border-border bg-muted text-muted-foreground" },
};
const seatLabels = { standard: "Thường", vip: "VIP", couple: "Đôi" };

function DateTime({ value }) {
  return <time dateTime={value}>{formatVietnamDateTime(value)}</time>;
}

function HistoryItem({ booking, onCancelled }) {
  const { showtime } = booking;
  const fullRefundDeadline = booking.cancellation?.fullRefundDeadline ?? new Date(new Date(showtime.starts_at).getTime() - 24 * 3_600_000).toISOString();
  const cancellationDeadline = booking.cancellation?.deadline ?? new Date(new Date(showtime.starts_at).getTime() - 3 * 3_600_000).toISOString();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const cancel = useMutation({ mutationFn: () => sessionRequest(`/bookings/mine/${encodeURIComponent(booking.code)}/cancel`, { method: "POST" }), onSuccess: (result) => { setConfirmOpen(false); onCancelled(result); } });
  const status = statusMeta[booking.status] ?? statusMeta.unknown;
  const StatusIcon = status.Icon;
  return (
    <article className="space-y-4 rounded-xl border bg-card p-5 text-card-foreground">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="min-w-0 text-xl font-semibold break-words">{showtime.movie_title}</h2>
        <span className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap ${status.tone}`}>
          <StatusIcon aria-hidden="true" className="size-4" />{status.label}
        </span>
      </div>
      <dl className="grid gap-4 text-sm wrap-anywhere sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Mã đặt vé</dt><dd className="font-medium break-words">{booking.code}</dd></div>
        <div><dt className="text-muted-foreground">Ngày đặt</dt><dd><DateTime value={booking.created_at} /></dd></div>
        <div><dt className="text-muted-foreground">Rạp và phòng</dt><dd>{showtime.cinema_name} · {showtime.room_name}</dd></div>
        <div><dt className="text-muted-foreground">Suất chiếu</dt><dd><DateTime value={showtime.starts_at} /> · {showtime.format}</dd></div>
        <div><dt className="text-muted-foreground">Ghế</dt><dd>{booking.seats.map(({ label, seat_type }) => `${label} (${seatLabels[seat_type]})`).join(", ") || "Chưa có thông tin ghế"}</dd></div>
        <div><dt className="text-muted-foreground">Tổng tiền</dt><dd className="font-semibold tabular-nums">{formatVnd(booking.total_amount)}</dd></div>
        {booking.status === "cancelled" && <div><dt className="text-muted-foreground">Hoàn tiền</dt><dd className="font-semibold tabular-nums">{booking.refund_amount && !booking.refunded_at ? `Chờ rạp hoàn thủ công ${formatVnd(booking.refund_amount)} (${booking.refund_percent}%)` : booking.refund_percent ? `Đã hoàn tiền ${formatVnd(booking.refund_amount)} (${booking.refund_percent}%)` : "Không phát sinh hoàn tiền"}</dd></div>}
      </dl>
      {booking.cancellation?.eligible && <Button type="button" variant="destructive" onClick={() => { setCancelError(""); setConfirmOpen(true); }}>Hủy vé</Button>}
      {cancelError && <p role="alert" className="text-sm text-destructive">{cancelError}</p>}
      <Dialog.Root open={confirmOpen} onOpenChange={(open) => { if (!cancel.isPending) setConfirmOpen(open); }}>
        <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" /><Dialog.Content className="dark theme-cinema fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border bg-card p-6 text-card-foreground shadow-2xl shadow-black/50">
          <Dialog.Title className="text-xl font-semibold">Xác nhận hủy cả đơn vé?</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-muted-foreground">Thao tác này không thể hoàn tác. Số tiền hoàn được tính lại tại thời điểm xác nhận.</Dialog.Description>
          <p className="mt-4 text-sm">Số tiền hoàn dự kiến: <strong>{formatVnd(booking.cancellation?.refundAmount ?? 0)}{booking.cancellation?.refundPercent ? ` (${booking.cancellation.refundPercent}%)` : " · Đơn chưa thanh toán"}</strong></p>
          <p className="mt-2 text-xs text-muted-foreground">Hoàn 100% đến {formatVietnamDateTime(fullRefundDeadline)}; hoàn 70% đến {formatVietnamDateTime(cancellationDeadline)}.</p>
          <div className="mt-5 flex justify-end gap-2"><Dialog.Close asChild><Button type="button" variant="outline" disabled={cancel.isPending}>Giữ vé</Button></Dialog.Close><Button type="button" variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate(undefined, { onError: (error) => { setConfirmOpen(false); setCancelError(error.data?.code === "REFUND_UNAVAILABLE" ? "Chưa hỗ trợ hoàn tiền tự động qua SePay. Vé chưa bị hủy; vui lòng liên hệ rạp để được hỗ trợ." : error.status === 409 ? "Vé không còn đủ điều kiện hủy. Vui lòng tải lại trang." : "Chưa thể hủy vé. Vui lòng thử lại."); } })}>{cancel.isPending ? "Đang hủy…" : "Xác nhận hủy"}</Button></div>
        </Dialog.Content></Dialog.Portal>
      </Dialog.Root>
    </article>
  );
}

function HistoryFeedback({ history, page, onCancelled }) {
  if (history.isPending) return (
    <div role="status" className="space-y-3">
      <p>Đang tải lịch sử đặt vé…</p>
      <Skeleton aria-hidden="true" className="h-40" />
    </div>
  );

  if (history.isError) {
    const { status } = history.error;
    const message = status === 403
      ? "Tài khoản của bạn không có quyền xem lịch sử đặt vé."
      : status === 401 ? "Phiên đã hết hạn. Vui lòng đăng nhập lại." : "Không thể tải lịch sử đặt vé.";
    return (
      <div className="space-y-3 rounded-xl border bg-card p-5">
        <p role="alert">{message}</p>
        {status !== 401 && status !== 403 && <Button variant="outline" onClick={() => history.refetch()}>Thử lại</Button>}
      </div>
    );
  }

  if (!history.data.data.length) return (
    <div className="space-y-3 rounded-xl border bg-card p-5">
      <p role="status">{page === 1 ? "Bạn chưa có lượt đặt vé nào." : "Trang này không có lượt đặt vé."}</p>
      {page === 1 && <Button asChild><Link to="/movies">Khám phá phim</Link></Button>}
    </div>
  );

  return (
    <ul role="list" className="space-y-3">
      {history.data.data.map((booking) => <li key={booking.code}><HistoryItem booking={booking} onCancelled={onCancelled} /></li>)}
    </ul>
  );
}

function BookingHistory({ userId }) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState(1);
  const [showPagination, setShowPagination] = useState(false);
  const history = useQuery({
    queryKey: ["customer-booking-history", userId, page],
    queryFn: ({ signal }) => sessionRequest(`/bookings/mine?page=${page}&limit=${pageSize}`, { signal }),
    retry: false,
  });
  const pagination = history.isSuccess ? history.data.pagination : null;
  const previous = page > 1 && !history.isFetching;
  const next = pagination && page < pagination.totalPages && !history.isFetching;

  function goTo(nextPage) {
    setShowPagination(true);
    setPage(nextPage);
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <title>Lịch sử đặt vé | StarReel</title>
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Lịch sử đặt vé</h1>
      {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{notice}</p>}
      <HistoryFeedback history={history} page={page} onCancelled={(result) => { setNotice(result.refundAmount && !result.refundedAt ? `Đã hủy vé · Khoản hoàn ${formatVnd(result.refundAmount)} đang chờ rạp xử lý thủ công. Vui lòng liên hệ rạp để cung cấp thông tin nhận tiền.` : result.refundPercent ? `Đã hủy · Đã hoàn ${formatVnd(result.refundAmount)} (${result.refundPercent}%).` : "Đã hủy · Đơn chưa thanh toán nên không phát sinh hoàn tiền."); queryClient.invalidateQueries({ queryKey: ["customer-booking-history", userId] }); }} />
      {(showPagination || (pagination?.totalPages > 1)) && (
        <nav aria-label="Phân trang lịch sử đặt vé" className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" aria-disabled={!previous} className="aria-disabled:opacity-50"
            onClick={() => { if (previous) goTo(page - 1); }}>Trang trước</Button>
          <p role="status" className="text-sm text-muted-foreground">
            Trang {page}{pagination?.totalPages >= page ? ` / ${pagination.totalPages}` : ""}
          </p>
          <Button variant="outline" aria-disabled={!next} className="aria-disabled:opacity-50"
            onClick={() => { if (next) goTo(page + 1); }}>Trang sau</Button>
        </nav>
      )}
    </section>
  );
}

export function Component() {
  const session = useSession();
  return (
    <RequireRole deniedElement="section">
      {session && <BookingHistory key={session.user.id} userId={session.user.id} />}
    </RequireRole>
  );
}
