import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

const inputClass = "min-h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive aria-invalid:focus-visible:ring-destructive/30";

/** Labelled input with its hint and error linked for assistive technology. */
export function FormField({ label, error, hint, type, ...props }) {
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  const password = type === "password";
  const input = (
    <input
      id={id}
      type={password && revealed ? "text" : type}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy || undefined}
      className={password ? `${inputClass} pr-12` : inputClass}
      {...props}
    />
  );
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {password ? (
        <div className="relative">
          {input}
          {/* The name avoids the word "mật khẩu" so the field label stays unique. */}
          <button
            type="button"
            aria-controls={id}
            aria-pressed={revealed}
            aria-label={revealed ? "Ẩn ký tự đã nhập" : "Hiện ký tự đã nhập"}
            onClick={() => setRevealed((value) => !value)}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground"
          >
            {revealed ? <EyeOff aria-hidden="true" className="size-5" /> : <Eye aria-hidden="true" className="size-5" />}
          </button>
        </div>
      ) : input}
      {hint && <p id={`${id}-hint`} className="text-sm text-muted-foreground">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-red-800 dark:text-red-200">{error}</p>}
    </div>
  );
}
