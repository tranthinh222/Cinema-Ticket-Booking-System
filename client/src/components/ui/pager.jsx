import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Previous / next pagination with the current page announced to screen readers. */
export function Pager({ label, page, totalPages, onChange, pending = false, total, error = false, force = false, ref }) {
  if (totalPages <= 1 && !force) return null;
  return (
    <nav ref={ref} tabIndex={-1} aria-label={label} className="flex flex-wrap items-center justify-end gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-ring">
      <Button type="button" variant="outline" disabled={pending || page <= 1} onClick={() => onChange(page - 1)}>
        <ChevronLeft aria-hidden="true" data-icon="inline-start" /> Trang trước
      </Button>
      <span role="status" className="text-sm tabular-nums">
        {error ? `Chưa tải được trang ${page}` : pending ? `Đang tải trang ${page}…` : `Trang ${page} / ${totalPages}${total === undefined ? "" : ` · ${total} mục`}`}
      </span>
      <Button type="button" variant="outline" disabled={pending || error || page >= totalPages} onClick={() => onChange(page + 1)}>
        Trang sau <ChevronRight aria-hidden="true" data-icon="inline-end" />
      </Button>
    </nav>
  );
}
