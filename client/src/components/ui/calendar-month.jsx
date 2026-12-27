import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { displayDay } from "@/lib/report-utils";

const weekdays = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

export function CalendarMonth({ month, selected, onMonthChange, onSelect }) {
  const [year, monthNumber] = month.split("-").map(Number);
  const firstWeekday = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

  function changeMonth(offset) {
    onMonthChange(new Date(Date.UTC(year, monthNumber - 1 + offset, 1)).toISOString().slice(0, 7));
  }

  return <>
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
        return <button key={day} type="button" aria-label={`Chọn ngày ${displayDay(iso)}`} aria-pressed={selected === iso} className="flex size-10 items-center justify-center rounded-lg text-sm hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground" onClick={() => onSelect(iso)}>{day}</button>;
      })}
    </div>
  </>;
}
