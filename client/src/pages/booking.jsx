import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams, useSearchParams } from "react-router";
import { BookingStepper } from "@/components/booking/booking-stepper";
import { HoldCountdownBar } from "@/components/booking/hold-countdown-bar";
import { useHoldCountdown } from "@/features/booking/hold-countdown";
import { ComboStep } from "@/components/booking/combo-step";
import { CustomerInfoStep } from "@/components/booking/customer-info-step";
import { OrderSummary } from "@/components/booking/order-summary";
import { BookingProvider } from "@/features/booking/booking-provider";
import { useBooking } from "@/features/booking/use-booking";
import { ApiError, api } from "@/lib/api-client";
import { useSession } from "@/lib/session";

export const LAST_BOOKING_STORAGE_KEY = "cinema:last-booking";

const BOOKING_ERROR_MESSAGES = {
  HOLD_EXPIRED: "Thời gian giữ ghế đã hết hạn hoặc ghế đã bị hủy. Vui lòng chọn lại ghế.",
  HOLD_NOT_FOUND: "Không tìm thấy phiếu giữ ghế hợp lệ. Vui lòng chọn lại ghế.",
  HOLD_FORBIDDEN: "Phiếu giữ ghế này thuộc về tài khoản khác.",
  HOLD_TOKEN_REQUIRED: "Thiếu mã xác nhận giữ ghế. Vui lòng chọn lại ghế.",
  HOLD_SEATS_UNAVAILABLE: "Ghế đang giữ không còn khả dụng. Vui lòng chọn lại ghế.",
  SHOWTIME_NOT_ON_SALE: "Suất chiếu hiện không còn mở bán.",
  COMBO_UNAVAILABLE: "Một hoặc nhiều combo đã ngừng bán. Vui lòng kiểm tra lại bắp nước.",
  PRICING_NOT_CONFIGURED: "Chưa có bảng giá vé áp dụng cho suất chiếu này.",
  PAYMENT_SERVICE_UNAVAILABLE: "Cổng thanh toán tạm thời gián đoạn. Vui lòng thử lại sau ít phút.",
  PAYMENT_SERVICE_ERROR: "Không thể khởi tạo giao dịch thanh toán. Vui lòng thử lại.",
};

export function parsePositiveInt(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export const bookingNavigation = {
  redirect(url) {
    window.location.assign(url);
  },
};

function saveLastBookingSummary(summary) {
  try {
    window.sessionStorage?.setItem(LAST_BOOKING_STORAGE_KEY, JSON.stringify(summary));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

function formatApiBookingError(error) {
  if (error instanceof ApiError) {
    const code = error.data?.code;
    if (code && BOOKING_ERROR_MESSAGES[code]) {
      return BOOKING_ERROR_MESSAGES[code];
    }
    if (error.status === 502) {
      return BOOKING_ERROR_MESSAGES.PAYMENT_SERVICE_ERROR;
    }
    if (error.status === 503) {
      return BOOKING_ERROR_MESSAGES.PAYMENT_SERVICE_UNAVAILABLE;
    }
    if (typeof error.data?.error === "string" && error.data.error) {
      return error.data.error;
    }
  }
  return error instanceof Error ? error.message : "Chưa thể xác nhận đặt vé. Vui lòng thử lại.";
}

export function normalizeIncomingBookingState(routeState, searchParams, parsedShowtimeId) {
  const incomingShowtime =
    routeState?.showtime && typeof routeState.showtime === "object" ? routeState.showtime : {};

  const holdId =
    routeState?.holdId ??
    routeState?.hold_id ??
    parsePositiveInt(searchParams?.get("holdId") ?? searchParams?.get("hold_id")) ??
    null;

  const holdToken =
    routeState?.holdToken ??
    routeState?.hold_token ??
    searchParams?.get("holdToken") ??
    searchParams?.get("hold_token") ??
    null;

  const holdExpiresAt =
    routeState?.holdExpiresAt ??
    routeState?.hold_expires_at ??
    searchParams?.get("holdExpiresAt") ??
    searchParams?.get("hold_expires_at") ??
    null;

  const step = routeState?.step ?? searchParams?.get("step") ?? undefined;

  return {
    step,
    showtime: {
      ...incomingShowtime,
      ...(parsedShowtimeId !== null && incomingShowtime.id === undefined ? { id: parsedShowtimeId } : {}),
    },
    seats: routeState?.seats,
    holdId,
    holdToken,
    holdExpiresAt,
    comboSelections: routeState?.comboSelections,
    customer: routeState?.customer,
  };
}

function hasCompletePricingShowtime(showtime) {
  if (!showtime || typeof showtime !== "object") return false;
  const hasStartsAt = Boolean(showtime.startsAt ?? showtime.starts_at);
  const hasFormat = Boolean(showtime.format);
  const hasCinema = (showtime.cinemaId ?? showtime.cinema_id) !== undefined && (showtime.cinemaId ?? showtime.cinema_id) !== null;
  return hasStartsAt && hasFormat && hasCinema;
}

function ShowtimeHydrator({ showtime }) {
  const { setShowtime } = useBooking();

  useEffect(() => {
    if (showtime) {
      setShowtime(showtime);
    }
  }, [setShowtime, showtime]);

  return null;
}

function BookingWorkspace({ combosQuery }) {
  const { state } = useBooking();
  const { remaining, phase } = useHoldCountdown(state.holdExpiresAt);

  return (
    <div className="flex flex-col gap-6">
      <HoldCountdownBar
        remaining={remaining}
        phase={phase}
        seats={state.seats}
        showtimeId={state.showtime?.id}
        autoReturn={!["submitting", "succeeded"].includes(state.submission.status)}
      />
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

export function Component({ onRedirectToPayment } = {}) {
  const { showtimeId } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const session = useSession();
  const routeState = location.state && typeof location.state === "object" ? location.state : null;
  const parsedShowtimeId = parsePositiveInt(showtimeId);

  const initialState = useMemo(
    () => normalizeIncomingBookingState(routeState, searchParams, parsedShowtimeId),
    [parsedShowtimeId, routeState, searchParams],
  );

  const needsShowtimeHydration =
    parsedShowtimeId !== null && !hasCompletePricingShowtime(initialState.showtime);

  const showtimeQuery = useQuery({
    queryKey: ["booking", "showtime", parsedShowtimeId],
    queryFn: ({ signal }) => api(`/showtimes/${parsedShowtimeId}`, { signal }),
    enabled: needsShowtimeHydration,
  });

  const combosQuery = useQuery({
    queryKey: ["booking", "combos"],
    queryFn: ({ signal }) => fetchAllPaginatedData("/combos?is_active=true&limit=50", { signal }),
  });

  const pricesQuery = useQuery({
    queryKey: ["booking", "ticket-prices"],
    queryFn: ({ signal }) => fetchAllPaginatedData("/ticket-prices?limit=100", { signal }),
  });

  const combos = combosQuery.data ?? [];
  const ticketPrices = pricesQuery.data ?? [];
  const holidays = Array.isArray(routeState?.holidays) ? routeState.holidays : [];

  async function handleConfirmBooking({ state, pricing, customer }) {
    const holdId = parsePositiveInt(state.holdId);
    const holdToken = typeof state.holdToken === "string" ? state.holdToken.trim() : "";
    if (!holdId || !holdToken) {
      throw new Error("Bạn chưa giữ ghế cho suất chiếu này. Vui lòng chọn ghế trước khi xác nhận đặt vé.");
    }

    const resolvedShowtimeId = parsePositiveInt(parsedShowtimeId ?? state.showtime?.id);
    const returnUrl = new URL("/booking/result", window.location.origin);
    if (resolvedShowtimeId !== null) {
      returnUrl.searchParams.set("showtimeId", String(resolvedShowtimeId));
    }

    try {
      const response = await api("/bookings", {
        method: "POST",
        token: session?.token,
        headers: {
          "X-Hold-Token": holdToken,
        },
        body: {
          hold_id: holdId,
          combos: state.comboSelections.map((item) => ({
            combo_id: item.comboId,
            quantity: item.quantity,
          })),
          customer: {
            full_name: customer.fullName,
            email: customer.email,
            phone: customer.phone,
          },
          return_url: returnUrl.toString(),
        },
      });

      const summaryShowtimeId = parsePositiveInt(response?.booking?.showtime_id) ?? resolvedShowtimeId;
      const summary = {
        code: response?.booking?.code ?? null,
        totalAmount: response?.booking?.total_amount ?? pricing.totalAmount,
        transactionId: response?.payment?.transaction_id ?? null,
        showtimeId: summaryShowtimeId ?? null,
      };
      saveLastBookingSummary(summary);

      const checkoutUrl = response?.payment?.checkout_url;
      if (checkoutUrl) {
        if (onRedirectToPayment) {
          onRedirectToPayment(checkoutUrl);
        } else {
          bookingNavigation.redirect(checkoutUrl);
        }
      }

      return {
        ...summary,
        booking: response?.booking ?? null,
        payment: response?.payment ?? null,
      };
    } catch (error) {
      throw new Error(formatApiBookingError(error));
    }
  }

  return (
    <section className="flex flex-col gap-6">
      <title>Đặt vé | StarReel</title>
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
        onConfirmBooking={handleConfirmBooking}
      >
        <ShowtimeHydrator showtime={showtimeQuery.data} />
        <BookingWorkspace combosQuery={combosQuery} />
      </BookingProvider>
    </section>
  );
}
