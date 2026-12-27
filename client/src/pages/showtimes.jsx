import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Clapperboard, Clock3, Film, MapPin, MonitorPlay, RotateCcw, Ticket } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { DateInput } from "@/components/ui/date-input";
import { safeMovieImageUrl } from "@/lib/movie-catalog";
import { cn } from "@/lib/utils";
import { SelectField } from "@/components/ui/select-field";

const FORMAT_OPTIONS = ["2D", "3D", "IMAX"];
const formatTone = {
  "2D": "bg-[#2ec4b6]/15 text-[#5fe0d3] ring-[#2ec4b6]/35",
  "3D": "bg-[#3a86ff]/15 text-[#8db8ff] ring-[#3a86ff]/35",
  IMAX: "bg-[#ff9f5a]/15 text-[#ffb27a] ring-[#ff9f5a]/40",
};
const QUICK_DAYS = 7;
const chipWeekday = new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC", weekday: "short" });
const field = "h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm";
const fieldLabel = "grid min-w-44 flex-1 gap-1.5 text-sm font-medium";
const labelIcon = "flex items-center gap-1.5 [&_svg]:size-4 [&_svg]:text-[#ff9f5a]";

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

// The next week as YYYY-MM-DD keys, starting today in Vietnam.
function upcomingDays(count) {
  const start = new Date(`${dayKeyVietnam(new Date())}T00:00:00Z`);
  return Array.from({ length: count }, (_, offset) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + offset);
    return day.toISOString().slice(0, 10);
  });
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
  const days = useMemo(() => upcomingDays(QUICK_DAYS), []);
  const screeningCount = showtimesQuery.data?.data?.length ?? 0;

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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <span aria-hidden="true" className="hidden size-14 shrink-0 place-items-center rounded-2xl sm:grid text-[#2a0a1c] shadow-lg shadow-[#ff6b9d]/25 [background-image:var(--brand-gradient)]">
            <CalendarDays className="size-7" />
          </span>
          <div className="space-y-1">
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Lịch chiếu</h1>
            <p className="text-sm text-muted-foreground">
              Chọn cụm rạp, ngày chiếu và định dạng, sau đó nhấn vào khung giờ để chọn ghế và đặt vé.
            </p>
          </div>
        </div>
        {showtimesQuery.isSuccess && grouped.length > 0 && (
          <p className="flex items-center gap-2 rounded-full bg-white/5 px-3 py-1.5 text-sm text-muted-foreground ring-1 ring-white/10">
            <Film aria-hidden="true" className="size-4 text-[#ff8fb3]" />
            <span><strong className="text-foreground">{grouped.length}</strong> phim · <strong className="text-foreground">{screeningCount}</strong> suất chiếu</span>
          </p>
        )}
      </div>

      <nav aria-label="Chọn nhanh một ngày trong tuần" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        {days.map((day, index) => {
          const date = new Date(`${day}T00:00:00Z`);
          const active = selectedDate === day;
          return (
            <button
              key={day}
              type="button"
              aria-pressed={active}
              onClick={() => applyFilter(selectedCinema, day, selectedFormat)}
              className={cn(
                "flex min-h-14 min-w-18 shrink-0 cursor-pointer flex-col items-center justify-center rounded-xl px-3 py-1.5 text-center ring-1 transition",
                active
                  ? "font-semibold text-[#2a0a1c] shadow-lg shadow-[#ff6b9d]/25 ring-transparent [background-image:var(--brand-gradient)]"
                  : "bg-card text-foreground ring-white/10 hover:bg-muted",
              )}
            >
              <span className={cn("text-xs", !active && "text-muted-foreground")}>{index === 0 ? "Hôm nay" : chipWeekday.format(date)}</span>
              <span className="text-base font-bold tabular-nums">{`${day.slice(8, 10)}/${day.slice(5, 7)}`}</span>
            </button>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card/80 p-4 shadow-lg shadow-black/20 backdrop-blur">
        <label className={fieldLabel}>
          <span className={labelIcon}><MapPin aria-hidden="true" />Cụm rạp</span>
          <SelectField
            value={selectedCinema}
            onChange={(event) => applyFilter(event.target.value, selectedDate, selectedFormat)}
            className={field}
          >
            <option value="">Tất cả cụm rạp</option>
            {cinemasQuery.data?.data?.map((cinema) => (
              <option key={cinema.id} value={cinema.id}>
                {cinema.name} ({cinema.city})
              </option>
            ))}
          </SelectField>
        </label>
        <label className={fieldLabel}>
          <span className={labelIcon}><CalendarDays aria-hidden="true" />Ngày chiếu</span>
          <DateInput
            value={selectedDate}
            onChange={(event) => applyFilter(selectedCinema, event.target.value, selectedFormat)}
            className={field}
          />
        </label>
        <label className={fieldLabel}>
          <span className={labelIcon}><MonitorPlay aria-hidden="true" />Định dạng</span>
          <SelectField
            value={selectedFormat}
            onChange={(event) => applyFilter(selectedCinema, selectedDate, event.target.value)}
            className={field}
          >
            <option value="">Tất cả định dạng</option>
            {FORMAT_OPTIONS.map((fmt) => (
              <option key={fmt} value={fmt}>
                {fmt}
              </option>
            ))}
          </SelectField>
        </label>
        {(selectedCinema || selectedDate || selectedFormat || movieId) && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setSelectedCinema("");
              setSelectedDate("");
              setSelectedFormat("");
              setSearchParams({}, { replace: true });
            }}
          >
            <RotateCcw aria-hidden="true" data-icon="inline-start" /> Xem tất cả suất đang bán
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
            <article key={movie.movie_id} className="flex gap-4 rounded-2xl border bg-card p-4 shadow-lg shadow-black/20 sm:gap-6 sm:p-5">
              <div className="hidden w-28 shrink-0 self-start overflow-hidden rounded-xl bg-muted ring-1 ring-white/10 sm:block md:w-32">
                <div className="aspect-[2/3]">
                  {safeMovieImageUrl(movie.movie_poster_url)
                    ? <img src={safeMovieImageUrl(movie.movie_poster_url)} alt="" width="128" height="192" loading="lazy" decoding="async" className="size-full object-cover" />
                    : <span aria-hidden="true" className="grid size-full place-items-center text-muted-foreground"><Clapperboard className="size-8" /></span>}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="border-b pb-3">
                  <h2 className="text-xl font-semibold sm:text-2xl">
                    <Link to={`/movies/${encodeURIComponent(movie.movie_slug)}`} className="hover:underline">
                      {movie.movie_title}
                    </Link>
                  </h2>
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2.5 py-0.5 ring-1 ring-white/10">
                      <Clock3 aria-hidden="true" className="size-3.5" />
                      {movie.duration_minutes} phút
                    </span>
                    {movie.age_rating && (
                      <span className="rounded-full bg-[#ff6b9d]/15 px-2.5 py-0.5 text-xs font-bold text-[#ff9fbf] ring-1 ring-[#ff6b9d]/35">
                        {movie.age_rating}
                      </span>
                    )}
                  </p>
                </div>

                <div className="mt-4 flex flex-col gap-4">
                  {movie.cinemas.map((cinema) => (
                    <div key={cinema.cinema_id} className="flex flex-col gap-2.5">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                        <MapPin aria-hidden="true" className="size-4 text-[#ff8fb3]" />
                        {cinema.cinema_name}
                        {cinema.cinema_city && (
                          <span className="text-muted-foreground">· {cinema.cinema_city}</span>
                        )}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {cinema.showtimes.map((showtime) => (
                          <Button key={showtime.id} asChild variant="outline" className="group/slot h-auto max-w-full flex-col items-start gap-1 rounded-xl border-white/15 px-3.5 py-2.5 text-left wrap-anywhere whitespace-normal hover:-translate-y-0.5 hover:border-[#ff9f5a]/60 dark:bg-white/[0.04] dark:hover:bg-white/[0.09]">
                            <Link to={`/showtimes/${showtime.id}/seats`}>
                              <span className="flex items-center gap-2">
                                <span className="text-lg font-bold tabular-nums">
                                  {timeFormatter.format(new Date(showtime.starts_at))}
                                </span>
                                <span className={cn("rounded-md px-1.5 py-0.5 text-[0.7rem] font-bold ring-1", formatTone[showtime.format])}>
                                  {showtime.format}
                                </span>
                                <Ticket aria-hidden="true" className="size-3.5 text-muted-foreground opacity-0 transition group-hover/slot:opacity-100" />
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {dateFormatter.format(new Date(showtime.starts_at))} · {showtime.room_name}
                              </span>
                            </Link>
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
