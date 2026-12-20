import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Ticket } from "lucide-react";
import { api } from "@/lib/api-client";
import { formatVietnamDateTime, formatVnd } from "@/lib/formatters";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";

const lookupSchema = z.object({ code: z.string().trim().regex(/^[A-Za-z0-9-]{6,32}$/, "Mã vé gồm 6–32 ký tự chữ, số hoặc dấu gạch nối.") });
const cancelSchema = z.object({ phone: z.string().trim().regex(/^\+?[0-9]{9,15}$/, "Nhập số điện thoại gồm 9–15 chữ số.") });
const statusText = { pending: "Chờ thanh toán", confirmed: "Đã xác nhận", cancelled: "Đã hủy", expired: "Hết hạn" };
const seatTypes = { standard: "Thường", vip: "VIP", couple: "Đôi" };

export function Component() {
  const [booking, setBooking] = useState(null);
  const [notice, setNotice] = useState("");
  const [lookupError, setLookupError] = useState("");
  const [cancelError, setCancelError] = useState("");
  const lookupForm = useForm({ resolver: zodResolver(lookupSchema), defaultValues: { code: "" } });
  const cancelForm = useForm({ resolver: zodResolver(cancelSchema), defaultValues: { phone: "" } });
  const lookup = useMutation({ mutationFn: ({ code }) => api(`/guest-bookings/${encodeURIComponent(code)}`) });
  const cancel = useMutation({ mutationFn: ({ code, phone }) => api(`/guest-bookings/${encodeURIComponent(code)}/cancel`, { method: "POST", body: { phone } }) });

  async function find({ code }) {
    setBooking(null); setNotice(""); setLookupError(""); setCancelError("");
    try { setBooking(await lookup.mutateAsync({ code })); }
    catch (error) {
      setLookupError(error.status === 404 ? "Không tìm thấy vé khách vãng lai với mã này." : "Không thể tra cứu vé. Vui lòng thử lại.");
    }
  }

  async function requestCancel({ phone }) {
    if (!booking) return;
    const message = booking.status === "pending"
      ? "Bạn có chắc muốn hủy đặt chỗ chưa thanh toán?"
      : "Bạn có chắc muốn hủy vé đã thanh toán? Số tiền đã thanh toán sẽ không được trả lại.";
    if (!window.confirm(message)) return;
    setCancelError(""); setNotice("");
    try {
      const result = await cancel.mutateAsync({ code: booking.code, phone });
      setBooking(result);
      cancelForm.reset();
      setNotice("Đã hủy vé.");
    } catch (error) {
      setCancelError(error.status === 404 ? "Mã vé hoặc số điện thoại không khớp." : error.status === 409 ? "Vé không còn đủ điều kiện hủy." : "Chưa thể xác nhận yêu cầu hủy. Vui lòng thử lại hoặc liên hệ rạp.");
    }
  }

  return <section className="mx-auto flex max-w-3xl flex-col gap-6">
    <title>Tra cứu vé | Cinema</title>
    <header className="space-y-2"><h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Tra cứu vé</h1><p className="text-muted-foreground">Nhập mã đặt vé để xem lịch chiếu và tình trạng vé của bạn.</p></header>
    <form onSubmit={lookupForm.handleSubmit(find)} className="grid gap-3 rounded-2xl border bg-card p-5 sm:grid-cols-[1fr_auto] sm:items-end">
      <FormField label="Mã đặt vé" autoComplete="off" placeholder="Ví dụ: DEMOBK02" error={lookupForm.formState.errors.code?.message} {...lookupForm.register("code")} />
      <Button type="submit" disabled={lookup.isPending}>{lookup.isPending ? "Đang tra cứu…" : "Tra cứu"}</Button>
    </form>
    {lookupError && <p role="alert" className="rounded-xl border border-destructive p-4 text-destructive">{lookupError}</p>}
    {notice && <p role="status" className="rounded-xl bg-secondary p-4 text-secondary-foreground">{notice}</p>}
    {booking && <article className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex items-center gap-3 border-b bg-secondary p-5"><Ticket aria-hidden="true" className="size-6 text-primary" /><div><h2 className="text-xl font-bold">{booking.movieTitle}</h2><p className="text-sm">Mã {booking.code} · {statusText[booking.status] ?? booking.status}</p></div></div>
      <dl className="grid gap-4 p-5 sm:grid-cols-2">
        <div><dt className="text-sm text-muted-foreground">Suất chiếu</dt><dd className="font-medium">{formatVietnamDateTime(booking.startsAt)}</dd></div>
        <div><dt className="text-sm text-muted-foreground">Rạp và phòng</dt><dd className="font-medium">{booking.cinemaName} · {booking.roomName}</dd></div>
        <div><dt className="text-sm text-muted-foreground">Ghế</dt><dd className="font-medium">{booking.seats.map((seat) => `${seat.label} (${seatTypes[seat.type] ?? seat.type})`).join(", ") || "Chưa có ghế"}</dd></div>
        <div><dt className="text-sm text-muted-foreground">Tổng tiền</dt><dd className="font-semibold tabular-nums">{formatVnd(Number(booking.totalAmount))}</dd></div>
      </dl>
      {booking.cancellation.eligible && <div className="border-t p-5">
        <h3 className="font-semibold">Hủy vé</h3>
        <p className="mt-1 text-sm text-muted-foreground">Có thể hủy trước giờ chiếu ít nhất 3 giờ. Số tiền đã thanh toán sẽ không được trả lại.</p>
        <form onSubmit={cancelForm.handleSubmit(requestCancel)} className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <FormField label="Số điện thoại đã đặt vé" type="tel" autoComplete="tel" error={cancelForm.formState.errors.phone?.message} {...cancelForm.register("phone")} />
          <Button type="submit" variant="destructive" className="bg-destructive text-white hover:bg-destructive/90" disabled={cancel.isPending}>{cancel.isPending ? "Đang hủy…" : "Hủy vé"}</Button>
        </form>
        {cancelError && <p role="alert" className="mt-3 text-sm text-destructive">{cancelError}</p>}
      </div>}
    </article>}
  </section>;
}
