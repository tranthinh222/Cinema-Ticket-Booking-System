import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Popover } from "radix-ui";
import { CalendarMonth } from "@/components/ui/calendar-month";
import { displayDay, parseDisplayDay, vietnamToday } from "@/lib/report-utils";

const fieldClass = "min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";

export function DatePickerField({ label, id, value, onChange, invalid = false }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => (parseDisplayDay(value) ?? vietnamToday()).slice(0, 7));
  const selected = parseDisplayDay(value);

  return <div className="min-w-0">
    <label htmlFor={id} className="mb-1 block text-sm font-medium">{label} (dd/mm/yyyy)</label>
    <div className="relative">
      <input id={id} type="text" inputMode="numeric" autoComplete="off" maxLength={10} placeholder="dd/mm/yyyy" className={`${fieldClass} pr-12`} value={value} aria-invalid={invalid} onChange={(event) => onChange(event.target.value)} />
      <Popover.Root open={open} onOpenChange={(next) => { if (next) setMonth((parseDisplayDay(value) ?? vietnamToday()).slice(0, 7)); setOpen(next); }}>
        <Popover.Trigger asChild><button type="button" aria-label={`Chọn ${label.toLowerCase()} trên lịch`} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><CalendarDays aria-hidden="true" className="size-5" /></button></Popover.Trigger>
        <Popover.Portal><Popover.Content align="start" sideOffset={6} collisionPadding={8} className="z-50 w-[min(20rem,calc(100vw-1rem))] rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg">
          <CalendarMonth month={month} selected={selected} onMonthChange={setMonth} onSelect={(iso) => { onChange(displayDay(iso)); setOpen(false); }} />
        </Popover.Content></Popover.Portal>
      </Popover.Root>
    </div>
  </div>;
}
