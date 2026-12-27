import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Clock3, TimerOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HOLD_EXPIRED_RETURN_SECONDS, formatCountdown } from "@/features/booking/hold-countdown";
import { cn } from "@/lib/utils";

// Shows how long the held seats stay reserved. Screen readers hear only the warning and the expiry,
// not every tick.
export function HoldCountdownBar({ remaining, phase, seats = [], showtimeId, autoReturn = true }) {
  if (phase === "none") return null;
  if (phase === "expired") return <HoldExpiredNotice showtimeId={showtimeId} autoReturn={autoReturn} />;
  const seatLabels = seats.map((seat) => seat.label ?? `${seat.rowLabel ?? seat.row_label ?? ""}${seat.columnNumber ?? seat.column_number ?? ""}`).filter(Boolean);
  const announcement = phase === "warning" ? "Còn dưới 2 phút giữ ghế. Hãy hoàn tất đặt vé." : "";

  return (
    <div className={cn("flex flex-wrap items-center gap-3 rounded-2xl border p-3 text-sm sm:px-4",
      phase === "warning" ? "border-amber-400/50 bg-amber-500/10" : "border-white/10 bg-white/[0.04]")}>
      <Clock3 aria-hidden="true" className={cn("size-5 shrink-0", phase === "warning" ? "text-amber-300" : "text-[#ff9f5a]")} />
      <p className="min-w-0 flex-1 text-muted-foreground">
        {seatLabels.length > 0 ? <>Ghế <strong className="text-foreground">{seatLabels.join(", ")}</strong> được giữ trong</> : "Ghế được giữ trong"}
      </p>
      <span role="timer" aria-label={`Thời gian giữ ghế còn lại ${formatCountdown(remaining)}`}
        className={cn("rounded-lg px-2.5 py-1 font-mono text-base font-bold tabular-nums",
          phase === "warning" ? "bg-amber-400 text-[#2a1600]" : "text-[#2a0a1c] [background-image:var(--brand-gradient)]")}>
        {formatCountdown(remaining)}
      </span>
      <span role="status" className="sr-only">{announcement}</span>
    </div>
  );
}

// The released seats are gone, so after a short notice the customer goes back to pick seats again.
function HoldExpiredNotice({ showtimeId, autoReturn }) {
  const navigate = useNavigate();
  const canReturn = Boolean(showtimeId) && autoReturn;
  const [secondsLeft, setSecondsLeft] = useState(HOLD_EXPIRED_RETURN_SECONDS);

  useEffect(() => {
    if (!canReturn) return undefined;
    if (secondsLeft <= 0) {
      navigate(`/showtimes/${showtimeId}/seats`, { replace: true, state: { holdExpired: true } });
      return undefined;
    }
    const timer = setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [canReturn, navigate, secondsLeft, showtimeId]);

  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
      <TimerOff aria-hidden="true" className="size-5 shrink-0 text-red-300" />
      <div className="min-w-0 flex-1 text-red-100">
        <p>Hết thời gian giữ ghế. Ghế đã được nhả cho khách khác, vui lòng chọn lại ghế.</p>
        {canReturn && <p className="mt-1 text-xs text-red-200/80">Tự động quay lại trang chọn ghế sau {secondsLeft} giây.</p>}
      </div>
      {showtimeId && <Button asChild variant="outline"><Link to={`/showtimes/${showtimeId}/seats`} replace state={{ holdExpired: true }}>Chọn lại ghế</Link></Button>}
    </div>
  );
}
