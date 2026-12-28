import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Dialog } from "radix-ui";
import { Copy, KeyRound, LoaderCircle, LogIn, Mail, Ticket, TicketCheck, TriangleAlert } from "lucide-react";
import { api } from "@/lib/api-client";
import { sessionRequest, useAuth } from "@/lib/session";
import { formatVietnamDateTime, formatVnd } from "@/lib/formatters";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";

const lookupSchema = z.object({ code: z.string().regex(/^[A-Z0-9-]{6,32}$/, "Mã vé gồm 6–32 ký tự chữ, số hoặc dấu gạch nối.") });
const cancelSchema = z.object({ phone: z.string().trim().regex(/^\+?[0-9]{9,15}$/, "Nhập số điện thoại gồm 9–15 chữ số.") });
const seatTypes = { standard: "Thường", vip: "VIP", couple: "Đôi" };
const localTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const localDay = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });

const normalizeCode = (value) => value.replace(/\s+/g, "").toUpperCase();
const cutoffOf = (booking) => booking.cancellation.deadline ?? new Date(new Date(booking.startsAt).getTime() - 3 * 3_600_000).toISOString();

function statusOf(booking, now) {
  if (booking.status === "cancelled") return { label: "Đã hủy", tone: "border-destructive/40 bg-destructive/10 text-red-800 dark:text-red-200" };
  if (booking.checkedIn) return { label: "Đã soát vé", tone: "border-sky-300 bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-200" };
  if (booking.status === "expired" || new Date(booking.startsAt).getTime() <= now) return { label: "Đã qua suất chiếu", tone: "border-border bg-muted text-muted-foreground" };
  if (booking.status === "pending") return { label: "Chờ thanh toán", tone: "border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200" };
  return { label: "Hiệu lực", tone: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" };
}

export function Component() {
  const { session, restoring } = useAuth();
  const queryClient = useQueryClient();
  const [booking, setBooking] = useState(null);
  const [notice, setNotice] = useState("");
  const [lookupError, setLookupError] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const bookingRef = useRef(null);
  const keepRef = useRef(null);
  const deepLinkHandled = useRef(false);
  const lookupForm = useForm({ resolver: zodResolver(lookupSchema), defaultValues: { code: "" }, mode: "onSubmit" });
  const cancelForm = useForm({ resolver: zodResolver(cancelSchema), defaultValues: { phone: "" }, mode: "onSubmit" });
  const lookup = useMutation({ mutationFn: ({ code }) => {
    const path = `/guest-bookings/${encodeURIComponent(code)}`;
    return session?.user.role === "customer" ? sessionRequest(path) : api(path);
  } });
  const cancel = useMutation({ mutationFn: ({ code, phone, accountBooking }) => accountBooking
    ? sessionRequest(`/bookings/mine/${encodeURIComponent(code)}/cancel`, { method: "POST" })
    : api(`/guest-bookings/${encodeURIComponent(code)}/cancel`, { method: "POST", body: { phone } }) });
  const lookupRequest = lookup.mutateAsync;
  const codeField = lookupForm.register("code");

  const find = useCallback(async ({ code }) => {
    setBooking(null); setNotice(""); setLookupError(""); setCancelError("");
    try { setBooking(await lookupRequest({ code })); }
    catch (error) {
      setLookupError(error.status === 404 ? "Không tìm thấy vé với mã này. Vui lòng kiểm tra lại mã trong email hoặc tin nhắn xác nhận."
        : error.status === 429 ? "Bạn đã tra cứu quá nhiều lần. Vui lòng thử lại sau ít phút."
          : "Không thể tra cứu vé. Vui lòng thử lại.");
    }
  }, [lookupRequest]);

  const invalidLookup = useCallback(() => {
    setBooking(null); setNotice(""); setLookupError("");
  }, []);

  useEffect(() => {
    if (restoring || deepLinkHandled.current) return;
    deepLinkHandled.current = true;
    const code = new URLSearchParams(window.location.search).get("ma");
    if (!code) return;
    lookupForm.setValue("code", normalizeCode(code));
    void lookupForm.handleSubmit(find, invalidLookup)();
  }, [restoring, lookupForm, find, invalidLookup]);

  useEffect(() => { if (booking) bookingRef.current?.focus(); }, [booking]);
  useEffect(() => {
    if (!booking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [booking]);

  async function requestCancel() {
    if (!booking) return;
    setCancelError(""); setNotice("");
    try {
      const result = await cancel.mutateAsync({ code: booking.code, accountBooking: booking.accountBooking,
        phone: booking.accountBooking ? undefined : cancelForm.getValues("phone").trim() });
      setConfirmOpen(false); setBooking(result); cancelForm.reset();
      if (booking.accountBooking && session?.user?.id != null) {
        void queryClient.invalidateQueries({ queryKey: ["customer-booking-history", session.user.id] });
      }
      setNotice(result.refundAmount && !result.refundedAt
        ? `Đã hủy vé · Khoản hoàn ${formatVnd(result.refundAmount)} đang chờ rạp xử lý thủ công. Vui lòng liên hệ rạp để cung cấp thông tin nhận tiền.`
        : result.refundPercent ? `Đã hủy · Đã hoàn ${formatVnd(result.refundAmount)} (${result.refundPercent}%).`
          : "Đã hủy · Đơn chưa thanh toán nên không phát sinh hoàn tiền.");
    } catch (error) {
      setConfirmOpen(false);
      setCancelError(error.data?.code === "REFUND_UNAVAILABLE" ? "Chưa hỗ trợ hoàn tiền tự động qua SePay. Vé chưa bị hủy; vui lòng liên hệ rạp để được hỗ trợ."
        : error.status === 401 ? "Phiên đã hết hạn. Vui lòng đăng nhập lại."
        : error.status === 404 ? booking.accountBooking ? "Không tìm thấy vé trong tài khoản của bạn." : "Mã vé hoặc số điện thoại không khớp."
        : error.status === 409 ? "Vé không còn đủ điều kiện hủy. Hãy tra cứu lại để xem trạng thái mới nhất."
          : error.status === 429 ? "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau ít phút."
            : "Chưa thể xác nhận yêu cầu hủy. Vui lòng thử lại hoặc liên hệ rạp.");
    }
  }

  const status = booking ? statusOf(booking, now) : null;
  const cutoff = booking ? cutoffOf(booking) : null;
  const canCancel = Boolean(booking?.cancellation.eligible && new Date(cutoff).getTime() >= now);
  const cancelWindowClosed = booking && ["pending", "confirmed"].includes(booking.status) && !booking.checkedIn
    && new Date(booking.startsAt).getTime() > now && !canCancel;
  const remaining = booking ? new Date(booking.startsAt).getTime() - now : 0;

  return <section className="mx-auto flex max-w-3xl flex-col gap-6">
    <title>Tra cứu vé | StarReel</title>
    <div className="flex items-center gap-4">
      <span aria-hidden="true" className="hidden size-14 shrink-0 place-items-center rounded-2xl text-[#2a0a1c] shadow-lg shadow-[#ff6b9d]/25 [background-image:var(--brand-gradient)] sm:grid">
        <TicketCheck className="size-7" />
      </span>
      <header className="space-y-1"><h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Tra cứu vé</h1><p className="text-sm text-muted-foreground">Nhập mã đặt vé để xem thông tin, tình trạng và hủy vé.</p></header>
    </div>
    <form onSubmit={lookupForm.handleSubmit(find, invalidLookup)} noValidate className="relative grid gap-3 overflow-hidden rounded-2xl border bg-card/80 p-5 shadow-lg shadow-black/20 backdrop-blur before:absolute before:inset-x-0 before:top-0 before:h-1 before:[background-image:var(--brand-gradient)] sm:grid-cols-[1fr_auto] sm:items-start sm:p-6">
      <FormField label="Mã đặt vé" autoComplete="off" autoCapitalize="characters" maxLength={32} placeholder="Nhập mã trên xác nhận đặt vé"
        error={lookupForm.formState.errors.code?.message} {...codeField}
        onChange={(event) => { event.target.value = normalizeCode(event.target.value); codeField.onChange(event); setBooking(null); setLookupError(""); setCancelError(""); setNotice(""); }} />
      <Button type="submit" className="w-full sm:mt-6 sm:w-auto" disabled={restoring || lookup.isPending}>
        {lookup.isPending && <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}{lookup.isPending ? "Đang tra cứu…" : "Tra cứu"}
      </Button>
    </form>
    {lookupError && <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-red-800 dark:text-red-200"><TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{lookupError}</p>}
    {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{notice}</p>}
    {booking ? <article ref={bookingRef} tabIndex={-1} aria-live="polite" aria-label={`Thông tin vé ${booking.code}`} className="overflow-hidden rounded-2xl border bg-card focus:outline-2 focus:outline-ring">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-dashed bg-gradient-to-r from-[#ff6b9d]/15 via-[#ff9f5a]/10 to-transparent p-5">
        <div className="flex min-w-0 gap-4">
          {booking.posterUrl ? <img src={booking.posterUrl} alt="" loading="lazy" width="72" height="108" className="h-[108px] w-[72px] shrink-0 rounded-md object-cover" /> : <div aria-hidden="true" className="flex h-[108px] w-[72px] shrink-0 items-center justify-center rounded-md bg-muted"><Ticket className="size-7" /></div>}
          <div className="min-w-0"><h2 className="text-xl font-bold">{booking.movieTitle}</h2><p className="mt-1 text-sm text-muted-foreground">Mã đặt vé <span className="font-mono font-semibold text-foreground">{booking.code}</span></p>
            <Button type="button" variant="ghost" className="mt-1" onClick={async () => { try { await navigator.clipboard.writeText(booking.code); setNotice("Đã sao chép mã đặt vé."); } catch { setNotice("Không thể sao chép mã tự động."); } }}><Copy aria-hidden="true" />Sao chép mã</Button>
          </div>
        </div>
        <span className={`inline-flex min-h-9 items-center rounded-full border px-3 py-1 text-sm font-semibold ${status.tone}`}>{status.label}</span>
      </div>
      <div className="space-y-5 p-5">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div><dt className="text-sm text-muted-foreground">Suất chiếu</dt><dd className="font-medium">{localDay.format(new Date(booking.startsAt))} · {localTime.format(new Date(booking.startsAt))}{booking.endsAt ? ` – ${localTime.format(new Date(booking.endsAt))}` : ""}</dd>{remaining > 0 && remaining < 6 * 3_600_000 && <p className="text-sm text-muted-foreground">Còn {Math.floor(remaining / 3_600_000)} giờ {Math.floor(remaining % 3_600_000 / 60_000)} phút</p>}</div>
          <div><dt className="text-sm text-muted-foreground">Rạp và phòng</dt><dd className="font-medium">{booking.cinemaName} · {booking.roomName}</dd></div>
          <div className="sm:col-span-2"><dt className="text-sm text-muted-foreground">Ghế</dt><dd className="mt-2 flex flex-wrap gap-2">{booking.seats.length ? booking.seats.map((seat) => <span key={seat.label} className="rounded-lg border bg-muted/50 px-2.5 py-1.5 text-sm font-medium">{seat.label} · {seatTypes[seat.type] ?? seat.type}{seat.price != null ? ` · ${formatVnd(Number(seat.price))}` : ""}</span>) : "Chưa có ghế"}</dd></div>
        </dl>
        <dl className="space-y-2 border-t pt-4 text-sm">
          {booking.seatsAmount != null && <div className="flex justify-between gap-4"><dt>Tiền vé</dt><dd className="tabular-nums">{formatVnd(Number(booking.seatsAmount))}</dd></div>}
          {Number(booking.combosAmount) > 0 && <div className="flex justify-between gap-4"><dt>Combo</dt><dd className="tabular-nums">{formatVnd(Number(booking.combosAmount))}</dd></div>}
          <div className="flex justify-between gap-4 font-semibold"><dt>Tổng tiền</dt><dd className="tabular-nums">{formatVnd(Number(booking.totalAmount))}</dd></div>
        </dl>
      </div>
      <div className="space-y-4 border-t bg-muted/20 p-5">
        <div><h3 className="font-semibold">Chính sách hủy</h3><p className="mt-1 text-sm text-muted-foreground">Hủy cả đơn chậm nhất {formatVietnamDateTime(booking.cancellation.fullRefundDeadline ?? new Date(new Date(booking.startsAt).getTime() - 24 * 3_600_000))}: hoàn 100% nếu đã thanh toán. Sau mốc đó đến chậm nhất {formatVietnamDateTime(cutoff)}: hoàn 70%. Sau đó không thể hủy. Đơn chờ thanh toán không phát sinh hoàn tiền.</p></div>
        {booking.accountBooking && <p className="text-sm text-muted-foreground">Vé này thuộc tài khoản của bạn. Bạn có thể <Link to="/booking-history" className="font-medium text-primary underline-offset-4 hover:underline">xem lịch sử đặt vé</Link>.</p>}
        {canCancel ? booking.accountBooking ? <Button type="button" variant="destructive" className="w-full text-red-800 sm:w-auto dark:text-red-200" onClick={() => { setCancelError(""); setConfirmOpen(true); }}>Hủy vé</Button>
          : <form onSubmit={cancelForm.handleSubmit(() => setConfirmOpen(true))} noValidate className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start">
          <FormField label="Số điện thoại đã đặt vé" type="tel" autoComplete="tel" error={cancelForm.formState.errors.phone?.message} {...cancelForm.register("phone")} />
          <Button type="submit" variant="destructive" className="w-full text-red-800 sm:mt-6 sm:w-auto dark:text-red-200">Hủy vé</Button>
        </form> : cancelWindowClosed ? <div className="space-y-2"><Button type="button" variant="destructive" className="text-red-800 dark:text-red-200" disabled>Đã quá hạn hủy</Button><p className="text-sm text-muted-foreground">Đã quá hạn hủy lúc {formatVietnamDateTime(cutoff)}.</p></div>
          : <p className="text-sm text-muted-foreground">{booking.status === "cancelled" ? `Vé đã hủy${booking.cancelledAt ? ` lúc ${formatVietnamDateTime(booking.cancelledAt)}` : ""}. ${booking.refundAmount && !booking.refundedAt ? `Khoản hoàn ${formatVnd(booking.refundAmount)} đang chờ rạp xử lý thủ công; chưa chuyển tiền.` : booking.refundPercent ? `Đã hoàn tiền ${formatVnd(booking.refundAmount)} (${booking.refundPercent}%).` : "Không phát sinh hoàn tiền."}`
            : booking.checkedIn ? "Vé đã được soát và không thể hủy." : "Suất chiếu hoặc đặt chỗ này không còn đủ điều kiện hủy."}</p>}
        {cancelError && <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-red-800 dark:text-red-200"><TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{cancelError}</p>}
        {booking.status === "cancelled" && <Button asChild variant="outline"><Link to="/movies">Đặt vé khác</Link></Button>}
      </div>
    </article> : !lookup.isPending && !lookupError && <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Cách tra cứu</h2>
      <ol className="grid gap-3 sm:grid-cols-3">
        {[
          [Mail, "Mở xác nhận đặt vé", "Mã đặt vé có 6–32 ký tự, được gửi trong xác nhận đặt vé.", "bg-pink-500/15 text-pink-300"],
          [KeyRound, "Nhập mã", "Dán hoặc gõ mã vào ô phía trên rồi nhấn Tra cứu.", "bg-orange-500/15 text-orange-300"],
          [Ticket, "Xem hoặc hủy vé", "Xem suất chiếu, ghế, tổng tiền và hủy vé nếu còn trong hạn.", "bg-amber-500/15 text-amber-200"],
        ].map(([Icon, title, text, tone], index) => <li key={title} className="flex flex-col gap-3 rounded-2xl border bg-card/70 p-4">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center rounded-xl ${tone}`}><Icon className="size-5" /></span>
            <span aria-hidden="true" className="text-sm font-bold text-muted-foreground">0{index + 1}</span>
          </div>
          <div><h3 className="font-semibold">{title}</h3><p className="mt-1 text-sm text-muted-foreground">{text}</p></div>
        </li>)}
      </ol>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm text-muted-foreground">
        <LogIn aria-hidden="true" className="size-5 shrink-0 text-[#ff9f5a]" />
        <p className="min-w-0 flex-1"><Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">Đã có tài khoản? Đăng nhập</Link> để xem vé của bạn. Nếu cần hỗ trợ, hãy liên hệ rạp nơi đặt vé.</p>
      </div>
    </div>}
    <Dialog.Root open={confirmOpen} onOpenChange={(open) => { if (!cancel.isPending) setConfirmOpen(open); }}>
      <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" /><Dialog.Content onOpenAutoFocus={(event) => { event.preventDefault(); keepRef.current?.focus(); }} className="dark theme-cinema fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border bg-card p-5 text-card-foreground shadow-2xl shadow-black/50 sm:p-6">
        <Dialog.Title className="text-xl font-semibold">Xác nhận hủy cả đơn vé?</Dialog.Title>
        <Dialog.Description className="mt-2 text-sm text-muted-foreground">Thao tác này không thể hoàn tác. Số tiền hoàn sẽ được tính lại tại thời điểm xác nhận.</Dialog.Description>
        {booking && <dl className="mt-4 space-y-2 rounded-lg bg-muted/50 p-4 text-sm"><div><dt className="font-medium">Phim</dt><dd>{booking.movieTitle}</dd></div><div><dt className="font-medium">Suất chiếu</dt><dd>{formatVietnamDateTime(booking.startsAt)}</dd></div><div><dt className="font-medium">Ghế</dt><dd>{booking.seats.map((seat) => seat.label).join(", ")}</dd></div><div><dt className="font-medium">Số tiền hoàn dự kiến</dt><dd>{formatVnd(booking.cancellation.refundAmount)}{booking.cancellation.refundPercent ? ` (${booking.cancellation.refundPercent}%)` : " · Đơn chưa thanh toán"}</dd></div></dl>}
        <div className="mt-5 flex flex-wrap justify-end gap-2"><Dialog.Close asChild><Button ref={keepRef} type="button" variant="outline" disabled={cancel.isPending}>Giữ vé</Button></Dialog.Close><Button type="button" variant="destructive" className="text-red-800 dark:text-red-200" disabled={cancel.isPending} onClick={requestCancel}>{cancel.isPending && <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}{cancel.isPending ? "Đang hủy…" : "Xác nhận hủy vé"}</Button></div>
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
  </section>;
}
