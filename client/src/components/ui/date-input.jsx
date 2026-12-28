import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Popover } from "radix-ui";
import { Button } from "@/components/ui/button";
import { CalendarMonth } from "@/components/ui/calendar-month";
import { displayDay, parseDisplayDay, vietnamToday } from "@/lib/report-utils";
import { cn } from "@/lib/utils";

function formatValue(value) {
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(value ?? "");
  return match ? `${displayDay(match[1])}${match[2] ? ` ${match[2]}` : ""}` : "";
}

function parseValue(text, withTime) {
  const trimmed = text.trim();
  const isoMatch = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(trimmed);
  const displayMatch = /^(\d{2}\/\d{2}\/\d{4})(?:\s+(\d{2}:\d{2}))?$/.exec(trimmed);
  const day = isoMatch ? parseDisplayDay(displayDay(isoMatch[1])) : displayMatch ? parseDisplayDay(displayMatch[1]) : null;
  const time = isoMatch?.[2] ?? displayMatch?.[2];
  if (!day || (withTime && !time) || (!withTime && time)) return null;
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  return `${day}${withTime ? `T${time}` : ""}`;
}

export function DateInput({ type = "date", value = "", onChange, className, ...props }) {
  const withTime = type === "datetime-local";
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => (value || vietnamToday()).slice(0, 7));
  const [editing, setEditing] = useState(null);
  const [timeEditing, setTimeEditing] = useState(null);
  const draft = editing?.source === value ? editing.text : formatValue(value);
  const timeDraft = timeEditing?.source === value ? timeEditing.text : value.slice(11, 16) || "09:00";

  function changeValue(next) {
    onChange?.({ target: { value: next } });
    setEditing(null);
    setTimeEditing(null);
  }

  return <span className="relative block min-w-0">
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder={withTime ? "dd/mm/yyyy HH:mm" : "dd/mm/yyyy"}
      value={draft}
      className={cn(className, "min-w-0 pr-11")}
      onChange={(event) => {
        const text = event.target.value;
        setEditing({ source: value, text });
        if (!text.trim()) changeValue("");
        else {
          const parsed = parseValue(text, withTime);
          if (parsed) changeValue(parsed);
        }
      }}
      onBlur={() => setEditing(null)}
      {...props}
    />
    <Popover.Root open={open} onOpenChange={(next) => { if (next) setMonth((value || vietnamToday()).slice(0, 7)); setOpen(next); }}>
      <Popover.Trigger asChild><button type="button" aria-label={withTime ? "Mở lịch chọn giờ bắt đầu" : "Mở lịch chọn ngày"} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><CalendarDays aria-hidden="true" className="size-5" /></button></Popover.Trigger>
      <Popover.Portal><Popover.Content align="start" sideOffset={6} collisionPadding={8} className="z-50 w-[min(20rem,calc(100vw-1rem))] rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg">
        <CalendarMonth month={month} selected={value.slice(0, 10)} onMonthChange={setMonth} onSelect={(day) => {
          changeValue(withTime ? `${day}T${value.slice(11, 16) || "09:00"}` : day);
          if (!withTime) setOpen(false);
        }} />
        {withTime && <div className="mt-3 flex items-end gap-2 border-t pt-3">
          <label className="grid flex-1 gap-1 text-sm font-medium">Giờ chiếu
            <input type="text" inputMode="numeric" maxLength={5} placeholder="HH:mm" value={timeDraft} className="h-11 w-full rounded-lg border border-input bg-card px-3 text-sm placeholder:text-muted-foreground" onChange={(event) => {
              const time = event.target.value;
              setTimeEditing({ source: value, text: time });
              if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) changeValue(`${value.slice(0, 10) || vietnamToday()}T${time}`);
            }} onBlur={() => setTimeEditing(null)} />
          </label>
          <Button type="button" onClick={() => setOpen(false)}>Xong</Button>
        </div>}
      </Popover.Content></Popover.Portal>
    </Popover.Root>
  </span>;
}
