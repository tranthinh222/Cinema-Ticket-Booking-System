import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "react-router";
import { BookingStepper } from "@/components/booking/booking-stepper";
import { ComboStep } from "@/components/booking/combo-step";
import { CustomerInfoStep } from "@/components/booking/customer-info-step";
import { OrderSummary } from "@/components/booking/order-summary";
import { BookingProvider } from "@/features/booking/booking-provider";
import { useBooking } from "@/features/booking/use-booking";
import { api } from "@/lib/api-client";

function BookingWorkspace({ combosQuery }) {
  const { state } = useBooking();

  return (
    <div className="flex flex-col gap-6">
      <BookingStepper />
      {state.step === "summary" ? (
        <OrderSummary mode="final" />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0">
            {state.step === "combos" ? (
              <ComboStep
                isLoading={combosQuery.isPending}
                isError={combosQuery.isError}
                onRetry={() => combosQuery.refetch()}
              />
            ) : (
              <CustomerInfoStep />
            )}
          </div>
          <aside aria-label="Tóm tắt đơn hàng" className="lg:sticky lg:top-6">
            <OrderSummary mode="sidebar" />
          </aside>
        </div>
      )}
    </div>
  );
}

async function fetchAllPaginatedData(basePath, { signal }) {
  const firstPage = await api(basePath, { signal });
  const items = Array.isArray(firstPage?.data) ? [...firstPage.data] : [];
  const totalPages = Math.max(1, Number(firstPage?.pagination?.totalPages) || 1);

  if (totalPages > 1) {
    const separator = basePath.includes("?") ? "&" : "?";
    const restPages = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, index) =>
        api(`${basePath}${separator}page=${index + 2}`, { signal }),
      ),
    );
    for (const page of restPages) {
      if (Array.isArray(page?.data)) {
        items.push(...page.data);
      }
    }
  }

  return items;
}

function parseShowtimeId(rawId) {
  if (!rawId) return null;
  const parsed = Number(rawId);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function Component() {
  const { showtimeId } = useParams();
  const location = useLocation();
  const routeState = location.state && typeof location.state === "object" ? location.state : null;

  const combosQuery = useQuery({
    queryKey: ["booking", "combos"],
    queryFn: ({ signal }) => fetchAllPaginatedData("/combos?is_active=true&limit=50", { signal }),
  });

  const pricesQuery = useQuery({
    queryKey: ["booking", "ticket-prices"],
    queryFn: ({ signal }) => fetchAllPaginatedData("/ticket-prices?limit=100", { signal }),
  });

  const initialState = useMemo(() => {
    const parsedShowtimeId = parseShowtimeId(showtimeId);
    const incomingShowtime =
      routeState?.showtime && typeof routeState.showtime === "object" ? routeState.showtime : {};

    return {
      step: routeState?.step,
      showtime: {
        ...incomingShowtime,
        ...(parsedShowtimeId !== null && incomingShowtime.id === undefined ? { id: parsedShowtimeId } : {}),
      },
      seats: routeState?.seats,
      holdId: routeState?.holdId,
      holdToken: routeState?.holdToken ?? routeState?.hold_token,
      holdExpiresAt: routeState?.holdExpiresAt ?? routeState?.hold_expires_at,
      comboSelections: routeState?.comboSelections,
      customer: routeState?.customer,
    };
  }, [routeState, showtimeId]);

  const combos = combosQuery.data ?? [];
  const ticketPrices = pricesQuery.data ?? [];
  const holidays = Array.isArray(routeState?.holidays) ? routeState.holidays : [];

  return (
    <section className="flex flex-col gap-6">
      <title>Đặt vé | Cinema</title>
      <div>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Đặt vé xem phim</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Chọn combo bắp nước, điền thông tin nhận vé và kiểm tra tổng tiền trước khi thanh toán.
        </p>
      </div>

      <BookingProvider
        key={`${showtimeId ?? "default"}:${location.key ?? "initial"}`}
        initialState={initialState}
        combos={combos}
        ticketPrices={ticketPrices}
        holidays={holidays}
        pricesLoading={pricesQuery.isPending}
        pricesError={pricesQuery.isError ? pricesQuery.error : null}
        onRetryPrices={() => {
          void pricesQuery.refetch();
        }}
      >
        <BookingWorkspace combosQuery={combosQuery} />
      </BookingProvider>
    </section>
  );
}
