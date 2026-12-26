import { cn } from "@/lib/utils";

// "2026-12-27" -> "27/12/2026", "2026-12-27T09:30" -> "27/12/2026 09:30".
function formatVietnameseDateValue(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(value ?? "");
  if (!match) return "";
  const [, year, month, day, time] = match;
  return `${day}/${month}/${year}${time ? ` ${time}` : ""}`;
}

/**
 * A native date (or datetime-local) input that always reads dd/mm/yyyy.
 *
 * Browsers format the native field by the browser language (an English Chrome shows
 * mm/dd/yyyy) and ignore the page's lang. The real input stays in place for the
 * keyboard, the calendar picker and assistive technology; only its painted text is
 * hidden and replaced by the Vietnamese format.
 */
export function DateInput({ type = "date", value, className, ...props }) {
  const placeholder = type === "datetime-local" ? "dd/mm/yyyy --:--" : "dd/mm/yyyy";
  const text = formatVietnameseDateValue(value);
  return (
    <span className="relative grid h-fit min-w-0">
      <input
        type={type}
        value={value}
        className={cn(
          className,
          "w-full min-w-0 [&::-webkit-datetime-edit]:opacity-0 [@supports(-moz-appearance:none)]:text-transparent",
        )}
        {...props}
      />
      <span aria-hidden="true" className={cn("pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm", !text && "text-muted-foreground")}>
        {text || placeholder}
      </span>
    </span>
  );
}
