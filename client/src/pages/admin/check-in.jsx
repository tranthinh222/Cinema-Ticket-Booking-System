import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminToast } from "@/components/ui/admin-toast";
import { formatVietnamDateTime } from "@/lib/formatters";
import { sessionRequest } from "@/lib/session";

const reasonLabels = {
  TICKET_CANCELLED: "Vé đã bị hủy.",
  BOOKING_NOT_CONFIRMED: "Đơn đặt vé chưa được thanh toán / xác nhận.",
  SHOWTIME_CANCELLED: "Suất chiếu đã bị hủy.",
  SHOWTIME_ENDED: "Suất chiếu đã kết thúc.",
  ALREADY_CHECKED_IN: "Vé này đã được soát trước đó.",
};

function apiErrorMessage(error) {
  const code = error?.data?.code;
  if (code === "TICKET_NOT_FOUND") return "Không tìm thấy vé trong phạm vi rạp của bạn.";
  if (code === "VALIDATION_ERROR") return "Mã QR không hợp lệ (tối thiểu 8 ký tự, chỉ gồm chữ, số, _ hoặc -).";
  if (code && reasonLabels[code]) return reasonLabels[code];
  return error?.data?.error || error?.message || "Không thể xử lý yêu cầu soát vé.";
}

export function Component() {
  const [qrToken, setQrToken] = useState("");
  const [ticket, setTicket] = useState(null);
  const [feedback, setFeedback] = useState({ type: "", message: "" });

  const lookupMutation = useMutation({
    mutationFn: (token) => sessionRequest("/check-in/lookup", { method: "POST", body: { qr_token: token } }),
    onSuccess: (data) => {
      setTicket(data);
      setFeedback({ type: "", message: "" });
      adminToast.success("Đã tìm thấy vé. Kiểm tra thông tin trước khi soát.");
    },
    onError: (error) => {
      setTicket(null);
      setFeedback({ type: "error", message: apiErrorMessage(error) });
      adminToast.error(apiErrorMessage(error));
    },
  });

  const checkInMutation = useMutation({
    mutationFn: (token) => sessionRequest("/check-in", { method: "POST", body: { qr_token: token } }),
    onSuccess: (data) => {
      setTicket(data);
      setFeedback({ type: "success", message: "Soát vé thành công! Khách có thể vào phòng chiếu." });
      adminToast.success("Soát vé thành công. Khách có thể vào phòng chiếu.");
    },
    onError: (error) => {
      setFeedback({ type: "error", message: apiErrorMessage(error) });
      adminToast.error(apiErrorMessage(error));
    },
  });

  function handleLookup(event) {
    event.preventDefault();
    const cleaned = qrToken.trim();
    if (!cleaned) return;
    lookupMutation.mutate(cleaned);
  }

  return (
    <section className="mt-4 max-w-2xl space-y-5">
      <title>Soát vé | StarReel Quản trị</title>
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Soát vé (Check-in)</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Nhập hoặc quét mã QR trên vé điện tử của khách. Dữ liệu test mẫu: <code>demo-qr-token-001</code> (hợp lệ),{" "}
          <code>demo-qr-token-002</code> (đã soát), <code>demo-qr-token-003</code> (đã hủy).
        </p>
      </div>

      <form onSubmit={handleLookup} className="flex flex-wrap gap-3 rounded-xl border bg-card p-4">
        <label className="grid min-w-64 flex-1 gap-1 text-sm font-medium">
          Mã QR vé
          <input
            type="text"
            autoComplete="off"
            value={qrToken}
            onChange={(event) => setQrToken(event.target.value)}
            placeholder="Ví dụ: demo-qr-token-001"
            className="h-11 rounded-lg border border-input bg-background px-3 text-sm"
          />
        </label>
        <div className="flex items-end">
          <Button type="submit" disabled={!qrToken.trim() || lookupMutation.isPending}>
            {lookupMutation.isPending ? "Đang tra cứu..." : "Kiểm tra vé"}
          </Button>
        </div>
      </form>

      {feedback.message && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${
            feedback.type === "error"
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-emerald-500/40 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"
          }`}
        >
          {feedback.type === "error" ? (
            <XCircle aria-hidden="true" className="size-4 shrink-0" />
          ) : (
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {ticket && (
        <article className="space-y-4 rounded-xl border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div>
              <h2 className="text-xl font-semibold">{ticket.showtime.movie_title}</h2>
              <p className="text-sm text-muted-foreground">
                {ticket.showtime.cinema_name} · {ticket.showtime.room_name} · {ticket.showtime.format}
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                ticket.check_in.allowed
                  ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
                  : "bg-destructive/15 text-destructive"
              }`}
            >
              {ticket.check_in.allowed ? "Hợp lệ — được vào phòng" : reasonLabels[ticket.check_in.reason] ?? "Không hợp lệ"}
            </span>
          </div>

          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-medium text-muted-foreground">Mã đặt chỗ</dt>
              <dd className="font-semibold">{ticket.booking.code}</dd>
            </div>
            <div>
              <dt className="font-medium text-muted-foreground">Khách hàng</dt>
              <dd>{ticket.booking.customer_name}</dd>
            </div>
            <div>
              <dt className="font-medium text-muted-foreground">Ghế</dt>
              <dd className="font-semibold">
                {ticket.seat.row_label}{ticket.seat.column_number} ({ticket.seat.seat_type})
              </dd>
            </div>
            <div>
              <dt className="font-medium text-muted-foreground">Giờ chiếu</dt>
              <dd>{formatVietnamDateTime(ticket.showtime.starts_at)}</dd>
            </div>
            {ticket.checked_in_at && (
              <div className="sm:col-span-2">
                <dt className="font-medium text-muted-foreground">Đã soát lúc</dt>
                <dd>
                  {formatVietnamDateTime(ticket.checked_in_at)}
                  {ticket.checked_in_by?.full_name ? ` bởi ${ticket.checked_in_by.full_name}` : ""}
                </dd>
              </div>
            )}
          </dl>

          <div className="flex flex-wrap gap-3 pt-2">
            <Button
              type="button"
              disabled={!ticket.check_in.allowed || checkInMutation.isPending}
              onClick={() => checkInMutation.mutate(qrToken.trim())}
            >
              {checkInMutation.isPending ? "Đang soát vé..." : "Xác nhận soát vé"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setQrToken("");
                setTicket(null);
                setFeedback({ type: "", message: "" });
              }}
            >
              Quét vé khác
            </Button>
          </div>
        </article>
      )}
    </section>
  );
}
