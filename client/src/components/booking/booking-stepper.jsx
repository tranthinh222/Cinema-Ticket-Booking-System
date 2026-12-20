import { Check } from "lucide-react";
import { BOOKING_STEP_META, BOOKING_STEPS } from "@/features/booking/booking-reducer";
import { useBooking } from "@/features/booking/use-booking";
import { cn } from "@/lib/utils";

export function BookingStepper() {
  const { state, setStep } = useBooking();
  const currentIndex = BOOKING_STEP_META[state.step]?.index ?? 0;
  const isSubmitting = state.submission.status === "submitting";

  return (
    <nav aria-label="Các bước đặt vé" className="rounded-2xl border bg-card p-3 sm:p-4">
      <ol className="grid gap-2 sm:grid-cols-3">
        {BOOKING_STEPS.map((stepKey) => {
          const meta = BOOKING_STEP_META[stepKey];
          const isActive = state.step === stepKey;
          const isCompleted = meta.index < currentIndex;

          return (
            <li key={stepKey}>
              <button
                type="button"
                disabled={isSubmitting}
                aria-current={isActive ? "step" : undefined}
                onClick={() => setStep(stepKey)}
                className={cn(
                  "flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  isActive
                    ? "border-primary bg-primary text-primary-foreground"
                    : isCompleted
                      ? "border-primary/40 bg-secondary text-secondary-foreground hover:bg-secondary/80"
                      : "border-transparent bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                    isActive
                      ? "bg-primary-foreground text-primary"
                      : isCompleted
                        ? "bg-primary text-primary-foreground"
                        : "bg-background text-foreground",
                  )}
                >
                  {isCompleted ? <Check className="size-4" /> : meta.index + 1}
                </span>
                <span className="truncate">{meta.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
