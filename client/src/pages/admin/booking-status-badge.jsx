import { CircleCheck, CircleHelp, CircleX, Clock3, TimerOff } from "lucide-react";

const statusStyles = {
  pending: { Icon: Clock3, tone: "border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-200" },
  confirmed: { Icon: CircleCheck, tone: "border-emerald-500/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200" },
  cancelled: { Icon: CircleX, tone: "border-rose-500/35 bg-rose-500/15 text-rose-800 dark:text-rose-200" },
  expired: { Icon: TimerOff, tone: "border-slate-500/35 bg-slate-500/15 text-slate-700 dark:text-slate-200" },
};

const unknown = { Icon: CircleHelp, tone: "border-border bg-muted text-muted-foreground" };

export function BookingStatusBadge({ status, label }) {
  const { Icon, tone } = statusStyles[status] ?? unknown;
  return (
    <span className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap ${tone}`}>
      <Icon aria-hidden="true" className="size-4" />{label ?? "Chưa xác định"}
    </span>
  );
}
