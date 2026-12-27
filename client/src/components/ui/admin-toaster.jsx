import { CircleCheck, CircleX, Info, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Toaster, toast } from "sonner";
import "sonner/dist/styles.css";
import { Button } from "@/components/ui/button";

const tones = {
  success: { icon: CircleCheck, surface: "border-[var(--success-border)] bg-[var(--success-bg)]", iconColor: "text-[var(--success-text)]", bar: "bg-[var(--success-border)]", duration: 5000 },
  error: { icon: CircleX, surface: "border-[var(--error-border)] bg-[var(--error-bg)]", iconColor: "text-[var(--error-text)]", bar: "bg-[var(--error-border)]", duration: 9000 },
  info: { icon: Info, surface: "border-[var(--info-border)] bg-[var(--info-bg)]", iconColor: "text-[var(--info-text)]", bar: "bg-[var(--info-border)]", duration: 5000 },
};

export function StatusToast({ id, type, message }) {
  const [remaining, setRemaining] = useState(1);
  const { icon: Icon, surface, iconColor, bar, duration } = tones[type];
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      const next = Math.max(0, 1 - (Date.now() - started) / duration);
      setRemaining(next);
      if (next === 0) toast.dismiss(id);
    }, 100);
    return () => clearInterval(timer);
  }, [id, duration]);
  return (
    <div data-slot="admin-toast" role={type === "error" ? "alert" : "status"} className={`w-full overflow-hidden rounded-xl border text-card-foreground shadow-lg ${surface}`}>
      <div className="flex items-start gap-3 p-3">
        <Icon aria-hidden="true" className={`mt-0.5 size-5 shrink-0 ${iconColor}`} />
        <p className="min-w-0 flex-1 break-words pt-0.5 text-sm">{message}</p>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Đóng thông báo" onClick={() => toast.dismiss(id)}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <div aria-hidden="true" className="h-0.5">
        <div data-slot="toast-progress" className={`h-full transition-[width] duration-100 linear ${bar}`} style={{ width: `${remaining * 100}%` }} />
      </div>
    </div>
  );
}

export function AdminToaster() {
  return <Toaster position="top-center" offset={{ top: 72, left: 16, right: 16 }} mobileOffset={{ top: 72, left: 16, right: 16 }} visibleToasts={2} expand toastOptions={{ className: "w-full" }} />;
}
