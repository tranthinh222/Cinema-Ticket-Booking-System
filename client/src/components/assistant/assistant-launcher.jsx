import { lazy, Suspense, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";

// The chat panel is loaded only when a visitor opens it, so it adds nothing to the first page load.
const AssistantPanel = lazy(() => import("./assistant-panel"));

export function AssistantLauncher() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <>
      {open && (
        <Suspense fallback={null}>
          <AssistantPanel onClose={close} />
        </Suspense>
      )}
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-label={open ? "Đóng trợ lý ảo" : "Mở trợ lý ảo"}
        onClick={() => (open ? close() : setOpen(true))}
        className="fixed right-4 bottom-4 z-50 grid size-14 cursor-pointer place-items-center rounded-full text-[#2a0a1c] shadow-xl shadow-black/40 outline-none [background-image:var(--brand-gradient)] focus-visible:ring-4 focus-visible:ring-ring/60"
      >
        <MessageCircle aria-hidden="true" className="size-6" />
      </button>
    </>
  );
}
