import { Link } from "react-router";
import { Clock3, TimerOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCountdown } from "@/features/booking/hold-countdown";
import { cn } from "@/lib/utils";

// Shows how long the held seats stay reserved. Screen readers hear only the warning and the expiry,
// not every tick.
export function HoldCountdownBar({ remaining, phase, seats = [], showtimeId }) {
  if (phase === "none") return null;
  const seatLabels = seats.map((seat) => seat.label ?? `${seat.rowLabel ?? seat.row_label ?? ""}${seat.columnNumber ?? seat.column_number ?? ""}`).filter(Boolean);
  const announcement = phase === "warning" ? "Còn dưới 2 phút giữ ghế. Hãy hoàn tất đặt vé." : phase === "expired" ? "Đã hết thời gian giữ ghế." : "";

  if (phase === "expired") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <TimerOff aria-hidden="true" className="size-5 shrink-0 text-red-300" />
        <p className="min-w-0 flex-1 text-red-100">Hết thời gian giữ ghế. Ghế đã được nhả cho khách khác, vui lòng chọn lại ghế.</p>
        {showtimeId && <Button asChild variant="outline"><Link to={`/showtimes/${showtimeId}/seats`}>Chọn lại ghế</Link></Button>}
      </div>
    );
  }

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
