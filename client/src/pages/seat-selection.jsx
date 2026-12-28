import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, TimerOff } from "lucide-react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, buildWsUrl } from "@/lib/api-client";
import { formatVietnamDateTime } from "@/lib/formatters";
import { useAuth } from "@/lib/session";

const MAX_SEATS_PER_HOLD = 8;

const seatTypeLabels = {
  standard: "Ghế thường",
  vip: "Ghế VIP",
  couple: "Ghế đôi",
};

function groupRows(seats) {
  const map = new Map();
  for (const seat of seats) {
    if (!map.has(seat.row_label)) map.set(seat.row_label, []);
    map.get(seat.row_label).push(seat);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([rowLabel, rowSeats]) => ({
      rowLabel,
      seats: [...rowSeats].sort((a, b) => a.column_number - b.column_number),
    }));
}

function seatCode(seat) {
  return `${seat.row_label}${seat.column_number}`;
}

function seatClasses(seat, selected) {
  const base = "inline-flex h-10 items-center justify-center rounded-md border text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring";
  const width = seat.span === 2 ? "w-20" : "w-10";
  if (seat.status === "sold") {
    return `${base} ${width} cursor-not-allowed border-muted bg-muted text-muted-foreground line-through`;
  }
  if (seat.status === "held") {
    return `${base} ${width} cursor-not-allowed border-amber-400 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100`;
  }
  if (selected) {
    return `${base} ${width} border-primary bg-primary text-primary-foreground`;
  }
  if (seat.seat_type === "vip") {
    return `${base} ${width} border-violet-500/60 bg-violet-50 text-violet-900 hover:bg-violet-100 dark:bg-violet-950/50 dark:text-violet-100 dark:hover:bg-violet-900/60`;
  }
  if (seat.seat_type === "couple") {
    return `${base} ${width} border-rose-500/60 bg-rose-50 text-rose-900 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-100 dark:hover:bg-rose-900/60`;
  }
  return `${base} ${width} border-input bg-background hover:bg-accent`;
}

function formatHoldError(error) {
  const code = error?.data?.code;
  if (code === "SEATS_UNAVAILABLE") return "Một số ghế bạn chọn vừa có người khác giữ. Vui lòng chọn lại.";
  if (code === "SHOWTIME_NOT_ON_SALE") return "Suất chiếu này hiện không mở bán.";
  if (code === "HOLD_RATE_LIMITED") return "Bạn thao tác quá nhanh. Vui lòng chờ một lát rồi thử lại.";
  return error?.data?.error || error?.message || "Không thể giữ ghế. Vui lòng thử lại.";
}

export function Component() {
  const { id } = useParams();
  const showtimeId = Number(id);
  const validId = Number.isSafeInteger(showtimeId) && showtimeId > 0;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const holdExpired = useLocation().state?.holdExpired === true;
  const { session } = useAuth();

  const [selectedIds, setSelectedIds] = useState([]);
  const [holdError, setHoldError] = useState("");
  const [activeHold, setActiveHold] = useState(null);

  const showtimeQuery = useQuery({
    queryKey: ["public", "showtime", showtimeId],
    enabled: validId,
    queryFn: ({ signal }) => api(`/showtimes/${showtimeId}`, { signal }),
  });

  const seatsQuery = useQuery({
    queryKey: ["public", "showtime-seats", showtimeId],
    enabled: validId,
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 15_000,
    queryFn: ({ signal }) => api(`/showtimes/${showtimeId}/seats`, { signal }),
  });

  useEffect(() => {
    if (!validId || typeof WebSocket === "undefined") return undefined;

    const queryKey = ["public", "showtime-seats", showtimeId];
    const socketUrl = buildWsUrl(`/showtimes/${showtimeId}/seats/ws`);
    let socket = null;
    let reconnectTimer = null;
    let disposed = false;

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const handleMessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload?.event === "seats_updated") {
          void queryClient.invalidateQueries({ queryKey });
        }
      } catch {
        // Ignore malformed frames; 15s polling remains as fallback.
      }
    };

    const closeSocket = () => {
      clearReconnectTimer();
      if (!socket) return;
      const current = socket;
      socket = null;
      current.removeEventListener("message", handleMessage);
      current.close();
    };

    const openSocket = () => {
      if (disposed) return;
      closeSocket();
      const nextSocket = new WebSocket(socketUrl);
      socket = nextSocket;
      nextSocket.addEventListener("message", handleMessage);
      nextSocket.addEventListener("close", () => {
        if (disposed || socket !== nextSocket) return;
        socket = null;
        clearReconnectTimer();
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          openSocket();
        }, 3_000);
      });
    };

    openSocket();

    // Browser Back/Forward cache (bfcache) or tab suspension can close WebSocket
    // without remounting React, so reconnect and resync when the page returns.
    const handlePageShow = (event) => {
      if (event.persisted) {
        openSocket();
        void queryClient.invalidateQueries({ queryKey });
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) {
          openSocket();
        }
        void queryClient.invalidateQueries({ queryKey });
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      disposed = true;
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      closeSocket();
    };
  }, [validId, showtimeId, queryClient]);

  const seats = useMemo(() => seatsQuery.data?.data ?? [], [seatsQuery.data]);
  const rows = useMemo(() => groupRows(seats), [seats]);
  const availableSelectedIds = useMemo(
    () => selectedIds.filter((seatId) => seats.some((seat) => seat.seat_id === seatId && seat.status === "available")),
    [selectedIds, seats],
  );
  const selectedSeats = useMemo(
    () => seats.filter((seat) => availableSelectedIds.includes(seat.seat_id)),
    [seats, availableSelectedIds],
  );

  const holdMutation = useMutation({
    mutationFn: (seatIds) =>
      api(`/showtimes/${showtimeId}/holds`, {
        method: "POST",
        token: session?.token,
        body: { seat_ids: seatIds },
      }),
    onSuccess: (hold) => {
      setHoldError("");
      setActiveHold(hold);
      void queryClient.invalidateQueries({ queryKey: ["public", "showtime-seats", showtimeId] });
      const showtime = showtimeQuery.data;
      navigate(`/booking/${showtimeId}`, {
        state: {
          showtime: showtime
            ? {
                id: showtime.id,
                movieTitle: showtime.movie_title,
                cinemaId: showtime.cinema_id,
                cinemaName: showtime.cinema_name,
                roomName: showtime.room_name,
                format: showtime.format,
                startsAt: showtime.starts_at,
              }
            : { id: showtimeId },
          seats: selectedSeats.map((seat) => ({
            seatId: seat.seat_id,
            rowLabel: seat.row_label,
            columnNumber: seat.column_number,
            seatType: seat.seat_type,
            span: seat.span,
            label: seatCode(seat),
          })),
          holdId: hold.id,
          holdToken: hold.token,
          holdExpiresAt: hold.expires_at,
        },
      });
    },
    onError: (error) => {
      setHoldError(formatHoldError(error));
      void seatsQuery.refetch();
    },
  });

  const releaseMutation = useMutation({
    mutationFn: (hold) =>
      api(`/holds/${hold.id}`, {
        method: "DELETE",
        headers: { "X-Hold-Token": hold.token },
      }),
    onSuccess: () => {
      setActiveHold(null);
      void seatsQuery.refetch();
    },
  });

  function toggleSeat(seat) {
    if (seat.status !== "available") return;
    setHoldError("");
    setSelectedIds(() => {
      if (availableSelectedIds.includes(seat.seat_id)) {
        return availableSelectedIds.filter((item) => item !== seat.seat_id);
      }
      if (availableSelectedIds.length >= MAX_SEATS_PER_HOLD) {
        setHoldError(`Mỗi lần giữ tối đa ${MAX_SEATS_PER_HOLD} ghế.`);
        return availableSelectedIds;
      }
      return [...availableSelectedIds, seat.seat_id];
    });
  }

  if (!validId) {
    return (
      <section className="space-y-4">
        <title>Chọn ghế | StarReel</title>
        <h1 className="text-2xl font-bold">Suất chiếu không hợp lệ</h1>
        <Button asChild variant="outline"><Link to="/showtimes">Quay lại lịch chiếu</Link></Button>
      </section>
    );
  }

  const showtime = showtimeQuery.data;

  return (
    <section className="flex flex-col gap-6">
      <title>{`${showtime?.movie_title ?? "Chọn ghế"} | StarReel`}</title>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="link" className="px-0">
          <Link to="/showtimes"><ArrowLeft aria-hidden="true" /> Quay lại lịch chiếu</Link>
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => seatsQuery.refetch()} disabled={seatsQuery.isFetching}>
          <RefreshCw aria-hidden="true" className={seatsQuery.isFetching ? "animate-spin" : ""} /> Làm mới ghế
        </Button>
      </div>

      {holdExpired && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 text-sm">
          <TimerOff aria-hidden="true" className="size-4 shrink-0 text-amber-600 dark:text-amber-300" />
          Đã hết 10 phút giữ ghế nên ghế cũ đã được nhả. Vui lòng chọn lại ghế.
        </p>
      )}

      {showtime && (
        <header className="rounded-xl border bg-card p-5">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{showtime.movie_title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {showtime.cinema_name} · {showtime.room_name} · {showtime.format} · {formatVietnamDateTime(showtime.starts_at)}
          </p>
        </header>
      )}

      {showtimeQuery.isError || seatsQuery.isError ? (
        <div role="alert" className="rounded-xl border bg-card p-6">
          <p className="font-medium">Không tải được sơ đồ ghế cho suất chiếu này.</p>
          <Button variant="link" className="px-0" onClick={() => { void showtimeQuery.refetch(); void seatsQuery.refetch(); }}>
            Thử lại
          </Button>
        </div>
      ) : seatsQuery.isPending ? (
        <Skeleton className="h-80 w-full rounded-xl" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="overflow-x-auto rounded-xl border bg-card p-6">
            <div className="mx-auto mb-6 max-w-md rounded-full bg-muted py-1.5 text-center text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Màn hình
            </div>

            {rows.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Suất chiếu này chưa có sơ đồ ghế (chưa mở bán).
              </p>
            ) : (
              <div className="mx-auto flex w-fit flex-col gap-2">
                {rows.map(({ rowLabel, seats: rowSeats }) => (
                  <div key={rowLabel} className="flex items-center gap-2">
                    <span className="w-6 text-center text-xs font-semibold text-muted-foreground">{rowLabel}</span>
                    <div className="flex items-center gap-1.5">
                      {rowSeats.map((seat) => {
                        const selected = availableSelectedIds.includes(seat.seat_id);
                        return (
                          <button
                            key={seat.seat_id}
                            type="button"
                            disabled={seat.status !== "available"}
                            aria-pressed={selected}
                            aria-label={`${seatCode(seat)} (${seatTypeLabels[seat.seat_type] ?? seat.seat_type}) - ${
                              seat.status === "available"
                                ? selected ? "Đang chọn" : "Còn trống"
                                : seat.status === "held" ? "Đang được giữ" : "Đã bán"
                            }`}
                            onClick={() => toggleSeat(seat)}
                            className={seatClasses(seat, selected)}
                          >
                            {seatCode(seat)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-6 flex flex-wrap justify-center gap-4 border-t pt-4 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><span className="size-4 rounded border border-input bg-background" /> Trống</span>
              <span className="inline-flex items-center gap-1.5"><span className="size-4 rounded border border-primary bg-primary" /> Đang chọn</span>
              <span className="inline-flex items-center gap-1.5"><span className="size-4 rounded border border-amber-400 bg-amber-100 dark:bg-amber-950" /> Đang giữ</span>
              <span className="inline-flex items-center gap-1.5"><span className="size-4 rounded border border-muted bg-muted" /> Đã bán</span>
              <span className="inline-flex items-center gap-1.5"><span className="size-4 rounded border border-violet-500/60 bg-violet-50 dark:bg-violet-950/50" /> VIP</span>
              <span className="inline-flex items-center gap-1.5"><span className="size-4 rounded border border-rose-500/60 bg-rose-50 dark:bg-rose-950/50" /> Ghế đôi</span>
            </div>
          </div>

          <aside className="flex flex-col gap-4 rounded-xl border bg-card p-5 lg:sticky lg:top-6 lg:self-start">
            <h2 className="text-lg font-semibold">Ghế đã chọn</h2>
            {selectedSeats.length === 0 ? (
              <p className="text-sm text-muted-foreground">Chọn tối đa {MAX_SEATS_PER_HOLD} ghế còn trống để tiếp tục.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {selectedSeats.map((seat) => (
                  <span key={seat.seat_id} className="rounded-md bg-primary/10 px-2.5 py-1 text-sm font-medium text-primary">
                    {seatCode(seat)}
                  </span>
                ))}
              </div>
            )}

            {holdError && (
              <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                {holdError}
              </p>
            )}

            <Button
              type="button"
              disabled={availableSelectedIds.length === 0 || holdMutation.isPending}
              onClick={() => holdMutation.mutate(availableSelectedIds)}
            >
              {holdMutation.isPending ? "Đang giữ ghế..." : "Giữ ghế & tiếp tục đặt vé"}
            </Button>

            {activeHold && (
              <Button
                type="button"
                variant="outline"
                disabled={releaseMutation.isPending}
                onClick={() => releaseMutation.mutate(activeHold)}
              >
                Nhả ghế đã giữ
              </Button>
            )}

            <p className="text-xs text-muted-foreground">
              Ghế sẽ được giữ trong 10 phút sau khi bạn nhấn tiếp tục.
            </p>
          </aside>
        </div>
      )}
    </section>
  );
}
