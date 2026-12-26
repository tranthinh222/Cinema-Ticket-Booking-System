import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Previous / next pagination with the current page announced to screen readers. */
export function Pager({ label, page, totalPages, onChange, pending = false, total }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-end gap-2">
      <Button type="button" variant="outline" disabled={pending || page <= 1} onClick={() => onChange(page - 1)}>
        <ChevronLeft aria-hidden="true" data-icon="inline-start" /> Trang trước
      </Button>
      <span role="status" className="text-sm tabular-nums">
        {pending ? `Đang tải trang ${page}…` : `Trang ${page} / ${totalPages}${total === undefined ? "" : ` · ${total} mục`}`}
      </span>
      <Button type="button" variant="outline" disabled={pending || page >= totalPages} onClick={() => onChange(page + 1)}>
        Trang sau <ChevronRight aria-hidden="true" data-icon="inline-end" />
      </Button>
    </nav>
  );
}
