import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";
import { displayDay, parseDisplayDay, vietnamToday } from "@/lib/report-utils";

const weekdays = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const fieldClass = "min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";

export function DatePickerField({ label, id, value, onChange, invalid = false }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => (parseDisplayDay(value) ?? vietnamToday()).slice(0, 7));
  const [year, monthNumber] = month.split("-").map(Number);
  const firstWeekday = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const selected = parseDisplayDay(value);

  function changeMonth(offset) {
    setMonth(new Date(Date.UTC(year, monthNumber - 1 + offset, 1)).toISOString().slice(0, 7));
  }

  return <div className="min-w-0">
    <label htmlFor={id} className="mb-1 block text-sm font-medium">{label} (dd/mm/yyyy)</label>
    <div className="relative">
      <input id={id} type="text" inputMode="numeric" autoComplete="off" maxLength={10} placeholder="dd/mm/yyyy" className={`${fieldClass} pr-12`} value={value} aria-invalid={invalid} onChange={(event) => onChange(event.target.value)} />
      <Popover.Root open={open} onOpenChange={(next) => { if (next) setMonth((parseDisplayDay(value) ?? vietnamToday()).slice(0, 7)); setOpen(next); }}>
        <Popover.Trigger asChild><button type="button" aria-label={`Chọn ${label.toLowerCase()} trên lịch`} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><CalendarDays aria-hidden="true" className="size-5" /></button></Popover.Trigger>
        <Popover.Portal><Popover.Content align="start" sideOffset={6} collisionPadding={8} className="z-50 w-[min(20rem,calc(100vw-1rem))] rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg">
          <div className="mb-2 flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="icon" aria-label="Lịch: tháng trước" onClick={() => changeMonth(-1)}><ChevronLeft aria-hidden="true" /></Button>
            <span className="text-sm font-semibold">Tháng {monthNumber} năm {year}</span>
            <Button type="button" variant="ghost" size="icon" aria-label="Lịch: tháng sau" onClick={() => changeMonth(1)}><ChevronRight aria-hidden="true" /></Button>
          </div>
          <div className="grid grid-cols-7 text-center text-xs text-muted-foreground">{weekdays.map((day) => <span key={day} className="py-2">{day}</span>)}</div>
          <div className="grid grid-cols-7 gap-0.5">{Array.from({ length: firstWeekday }, (_, index) => <span key={`blank-${index}`} />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const iso = `${month}-${String(day).padStart(2, "0")}`;
              return <button key={day} type="button" aria-label={`Chọn ngày ${displayDay(iso)}`} aria-pressed={selected === iso} className="flex size-10 items-center justify-center rounded-lg text-sm hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground" onClick={() => { onChange(displayDay(iso)); setOpen(false); }}>{day}</button>;
            })}
          </div>
        </Popover.Content></Popover.Portal>
      </Popover.Root>
    </div>
  </div>;
}
