import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Clock3, MapPin } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { DateInput } from "@/components/ui/date-input";

const FORMAT_OPTIONS = ["2D", "3D", "IMAX"];

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
});

const timeFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function dayKeyVietnam(value) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

function groupShowtimes(items) {
  const byMovie = new Map();
  for (const item of items) {
    let movie = byMovie.get(item.movie_id);
    if (!movie) {
      movie = {
        movie_id: item.movie_id,
        movie_title: item.movie_title,
        movie_slug: item.movie_slug,
        movie_poster_url: item.movie_poster_url,
        duration_minutes: item.duration_minutes,
        age_rating: item.age_rating,
        cinemas: new Map(),
      };
      byMovie.set(item.movie_id, movie);
    }
    let cinema = movie.cinemas.get(item.cinema_id);
    if (!cinema) {
      cinema = {
        cinema_id: item.cinema_id,
        cinema_name: item.cinema_name,
        cinema_city: item.cinema_city,
        showtimes: [],
      };
      movie.cinemas.set(item.cinema_id, cinema);
    }
    cinema.showtimes.push(item);
  }
  return Array.from(byMovie.values(), (movie) => ({
    ...movie,
    cinemas: Array.from(movie.cinemas.values()),
  }));
}

function todayVietnam() {
  return dayKeyVietnam(new Date());
}

export function Component() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCinema = searchParams.get("cinema_id") ?? "";
  const movieId = searchParams.get("movie_id") ?? "";
  const initialDate = searchParams.get("date") ?? (movieId ? "" : todayVietnam());
  const rawFormat = searchParams.get("format") ?? "";
  const initialFormat = FORMAT_OPTIONS.includes(rawFormat) ? rawFormat : "";

  const [selectedCinema, setSelectedCinema] = useState(initialCinema);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedFormat, setSelectedFormat] = useState(initialFormat);

  const cinemasQuery = useQuery({
    queryKey: ["public", "cinemas"],
    queryFn: ({ signal }) => api("/cinemas?limit=100", { signal }),
  });

  const queryString = useMemo(() => {
    const params = new URLSearchParams({ status: "on_sale", limit: "100" });
    if (selectedCinema) params.set("cinema_id", selectedCinema);
    if (selectedFormat) params.set("format", selectedFormat);
    if (movieId) params.set("movie_id", movieId);
    if (selectedDate) {
      const from = new Date(`${selectedDate}T00:00:00+07:00`);
      const to = new Date(from.getTime() + 24 * 60 * 60 * 1000);
      if (!Number.isNaN(from.getTime())) {
        params.set("from", from.toISOString());
        params.set("to", to.toISOString());
      }
    }
    return params.toString();
  }, [selectedCinema, selectedDate, selectedFormat, movieId]);

  const showtimesQuery = useQuery({
    queryKey: ["public", "showtimes", queryString],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams(queryString);
      if (!selectedDate) params.set("from", new Date().toISOString());
      return api(`/showtimes?${params}`, { signal });
    },
  });

  const grouped = useMemo(
    () => groupShowtimes(showtimesQuery.data?.data ?? []),
    [showtimesQuery.data],
  );

  function applyFilter(nextCinema, nextDate, nextFormat) {
    setSelectedCinema(nextCinema);
    setSelectedDate(nextDate);
    setSelectedFormat(nextFormat);
    const next = new URLSearchParams();
    if (nextCinema) next.set("cinema_id", nextCinema);
    if (nextDate) next.set("date", nextDate);
    if (nextFormat) next.set("format", nextFormat);
    if (movieId) next.set("movie_id", movieId);
    setSearchParams(next, { replace: true });
  }

  return (
    <section className="flex flex-col gap-6">
      <title>Lịch chiếu | StarReel</title>
      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Lịch chiếu</h1>
        <p className="text-sm text-muted-foreground">
          Chọn cụm rạp, ngày chiếu và định dạng, sau đó nhấn vào khung giờ để chọn ghế và đặt vé.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="grid min-w-48 flex-1 gap-1 text-sm font-medium">
          Cụm rạp
          <select
            value={selectedCinema}
            onChange={(event) => applyFilter(event.target.value, selectedDate, selectedFormat)}
            className="h-11 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="">Tất cả cụm rạp</option>
            {cinemasQuery.data?.data?.map((cinema) => (
              <option key={cinema.id} value={cinema.id}>
                {cinema.name} ({cinema.city})
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-44 flex-1 gap-1 text-sm font-medium">
          Ngày chiếu
          <DateInput
            value={selectedDate}
            onChange={(event) => applyFilter(selectedCinema, event.target.value, selectedFormat)}
            className="h-11 rounded-lg border border-input bg-background px-3 text-sm"
          />
        </label>
        <label className="grid min-w-40 flex-1 gap-1 text-sm font-medium">
          Định dạng
          <select
            value={selectedFormat}
            onChange={(event) => applyFilter(selectedCinema, selectedDate, event.target.value)}
            className="h-11 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="">Tất cả định dạng</option>
            {FORMAT_OPTIONS.map((fmt) => (
              <option key={fmt} value={fmt}>
                {fmt}
              </option>
            ))}
          </select>
        </label>
        {(selectedCinema || selectedDate || selectedFormat || movieId) && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSelectedCinema("");
              setSelectedDate("");
              setSelectedFormat("");
              setSearchParams({}, { replace: true });
            }}
          >
            Xem tất cả suất đang bán
          </Button>
        )}
      </div>

      {showtimesQuery.isPending ? (
        <div role="status" aria-label="Đang tải lịch chiếu" className="grid gap-4">
          <Skeleton className="h-36 w-full rounded-xl" />
          <Skeleton className="h-36 w-full rounded-xl" />
        </div>
      ) : showtimesQuery.isError ? (
        <div role="alert" className="rounded-xl border bg-card p-6">
          <p className="font-medium">Chưa tải được lịch chiếu.</p>
          <Button variant="link" className="px-0" onClick={() => showtimesQuery.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : grouped.length === 0 ? (
        <Empty className="min-h-64 border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarDays aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Chưa có suất chiếu phù hợp</EmptyTitle>
            <EmptyDescription>
              Hãy thử chọn ngày khác, định dạng khác hoặc xem tất cả cụm rạp.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-5">
          {grouped.map((movie) => (
            <article key={movie.movie_id} className="rounded-xl border bg-card p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-3">
                <div>
                  <h2 className="text-xl font-semibold">
                    <Link to={`/movies/${encodeURIComponent(movie.movie_slug)}`} className="hover:underline">
                      {movie.movie_title}
                    </Link>
                  </h2>
                  <p className="mt-1 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Clock3 aria-hidden="true" className="size-4" />
                      {movie.duration_minutes} phút
                    </span>
                    {movie.age_rating && (
                      <span className="rounded-full border px-2 py-0.5 text-xs font-medium text-foreground">
                        {movie.age_rating}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-4">
                {movie.cinemas.map((cinema) => (
                  <div key={cinema.cinema_id} className="flex flex-col gap-2">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <MapPin aria-hidden="true" className="size-4 text-primary" />
                      {cinema.cinema_name}
                      {cinema.cinema_city && (
                        <span className="text-muted-foreground">· {cinema.cinema_city}</span>
                      )}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {cinema.showtimes.map((showtime) => (
                        <Button key={showtime.id} asChild variant="outline" className="h-auto max-w-full flex-col items-start px-3 py-2 text-left wrap-anywhere whitespace-normal">
                          <Link to={`/showtimes/${showtime.id}/seats`}>
                            <span className="text-sm font-semibold tabular-nums">
                              {timeFormatter.format(new Date(showtime.starts_at))}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {dateFormatter.format(new Date(showtime.starts_at))} · {showtime.format} · {showtime.room_name}
                            </span>
                          </Link>
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
