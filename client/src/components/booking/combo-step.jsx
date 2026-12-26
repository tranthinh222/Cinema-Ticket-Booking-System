import { ArrowRight, Minus, Plus, Popcorn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { MAX_COMBO_QUANTITY } from "@/features/booking/booking-reducer";
import { ComboArt } from "@/components/booking/combo-art";
import { useBooking } from "@/features/booking/use-booking";
import { formatVnd } from "@/lib/formatters";

function safeComboImageUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

export function ComboStep({ isLoading = false, isError = false, onRetry }) {
  const {
    combos,
    state,
    incrementCombo,
    decrementCombo,
    clearCombos,
    nextStep,
  } = useBooking();

  const activeCombos = combos.filter((combo) => combo.is_active !== false);
  const quantityById = new Map(state.comboSelections.map((item) => [item.comboId, item.quantity]));

  let body;
  if (isLoading) {
    body = (
      <div role="status" aria-label="Đang tải danh sách combo" className="grid gap-4 sm:grid-cols-2">
        {[0, 1, 2, 3].map((item) => (
          <Skeleton key={item} className="h-36 w-full rounded-xl" />
        ))}
      </div>
    );
  } else if (isError) {
    body = (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background p-5">
        <p className="text-sm text-destructive">Chưa tải được danh sách bắp nước. Vui lòng thử lại.</p>
        {onRetry && (
          <Button type="button" variant="outline" onClick={onRetry}>
            Thử lại
          </Button>
        )}
      </div>
    );
  } else if (activeCombos.length === 0) {
    body = (
      <Empty className="min-h-56 border bg-background">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Popcorn aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Hiện chưa có combo bắp nước</EmptyTitle>
          <EmptyDescription>Bạn có thể tiếp tục sang bước nhập thông tin khách hàng.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  } else {
    body = (
      <ul className="grid gap-4 sm:grid-cols-2">
        {activeCombos.map((combo) => {
          const qty = quantityById.get(combo.id) ?? 0;
          const imageUrl = safeComboImageUrl(combo.image_url);
          const lineTotal = combo.price * qty;

          return (
            <li
              key={combo.id}
              className="flex flex-col justify-between gap-4 rounded-xl border bg-background p-4"
            >
              <div className="flex gap-3">
                <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={combo.name}
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  ) : (
                    <ComboArt combo={combo} className="size-full" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold leading-snug">{combo.name}</h3>
                  {combo.description && (
                    <p className="mt-1 text-sm text-muted-foreground">{combo.description}</p>
                  )}
                  <p className="mt-2 text-sm font-semibold text-primary">{formatVnd(combo.price)}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Giảm số lượng ${combo.name}`}
                    disabled={qty === 0}
                    onClick={() => decrementCombo(combo.id)}
                  >
                    <Minus aria-hidden="true" />
                  </Button>
                  <output
                    aria-live="polite"
                    aria-label={`Số lượng ${combo.name}`}
                    className="min-w-8 text-center text-sm font-semibold tabular-nums"
                  >
                    {qty}
                  </output>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Tăng số lượng ${combo.name}`}
                    disabled={qty >= MAX_COMBO_QUANTITY}
                    onClick={() => incrementCombo(combo.id)}
                  >
                    <Plus aria-hidden="true" />
                  </Button>
                </div>

                {qty > 0 && (
                  <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground">
                    {formatVnd(lineTotal)}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section aria-labelledby="combo-step-heading" className="flex flex-col gap-5 rounded-2xl border bg-card p-5 sm:p-6">
      <div>
        <h2 id="combo-step-heading" className="text-xl font-semibold tracking-tight">
          Bước 1: Chọn bắp nước
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Thêm combo bắp nước yêu thích hoặc bỏ qua nếu bạn chỉ đặt vé xem phim.
        </p>
      </div>

      {body}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            clearCombos();
            nextStep();
          }}
        >
          Bỏ qua bắp nước
        </Button>
        <Button type="button" onClick={nextStep}>
          Tiếp tục nhập thông tin
          <ArrowRight aria-hidden="true" data-icon="inline-end" />
        </Button>
      </div>
    </section>
  );
}
