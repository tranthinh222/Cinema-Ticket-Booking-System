import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, CalendarDays, CircleCheck, Clapperboard, ClipboardCheck, Clock3, Film, Search, Ticket, UsersRound } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { api } from "@/lib/api-client";
import { formatVietnamDateTime } from "@/lib/formatters";
import { sessionRequest, useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const seatTypeLabels = {
  standard: "Thường",
  vip: "VIP",
  couple: "Đôi",
};

const statusLabels = {
  scheduled: "Đã lên lịch",
  on_sale: "Đang mở bán",
  started: "Đang chiếu",
  completed: "Đã kết thúc",
  cancelled: "Đã hủy",
};

const fieldClass = "h-11 w-full rounded-lg border border-input bg-background px-3 text-sm";
const labelRow = "flex items-center gap-1.5 [&_svg]:size-4 [&_svg]:text-violet-600";
const QUICK_DAYS = 6;

// Today and the next days in Vietnam as YYYY-MM-DD.
function upcomingDays(count) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const start = new Date(`${today}T00:00:00Z`);
  return Array.from({ length: count }, (_, offset) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + offset);
    return day.toISOString().slice(0, 10);
  });
}

// "2026-12-27" -> the Vietnam calendar day as an ISO range for the showtimes API.
function vietnamDayRange(date) {
  const from = new Date(`${date}T00:00:00+07:00`);
  return { from: from.toISOString(), to: new Date(from.getTime() + 24 * 60 * 60 * 1000).toISOString() };
}

const timeFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" });

// The movie is the group heading, so an option only needs when, where and its state.
function showtimeOption(item) {
  const when = `${timeFormat.format(new Date(item.starts_at))} · ${dayFormat.format(new Date(item.starts_at))}`;
  return `${when} · ${item.room_name} · ${statusLabels[item.status] ?? item.status} (#${item.id})`;
}

function formatSeat(row) {
  return `${row.row_label}${row.column_number}`;
}

export function Component() {
  const { user } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = user.role === "admin";

  const [cinemaFilter, setCinemaFilter] = useState(isAdmin ? "" : String(user.cinema_id ?? ""));
  const [selectedId, setSelectedId] = useState(searchParams.get("showtime_id") ?? "");
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [movieFilter, setMovieFilter] = useState("");

  const cinemasQuery = useQuery({
    queryKey: ["admin", "attendee-cinemas"],
    enabled: isAdmin,
    queryFn: ({ signal }) => api("/cinemas?limit=100", { signal }),
  });

  const showtimesQueryString = useMemo(() => {
    const params = new URLSearchParams({ limit: "100" });
    if (!isAdmin && user.cinema_id) params.set("cinema_id", String(user.cinema_id));
    else if (cinemaFilter) params.set("cinema_id", cinemaFilter);
    if (dateFilter) for (const [key, value] of Object.entries(vietnamDayRange(dateFilter))) params.set(key, value);
    return params.toString();
  }, [isAdmin, user.cinema_id, cinemaFilter, dateFilter]);

  const showtimesQuery = useQuery({
    queryKey: ["admin", "attendee-showtimes", showtimesQueryString],
    queryFn: ({ signal }) => api(`/showtimes?${showtimesQueryString}`, { signal }),
  });

  const loadedShowtimes = useMemo(() => showtimesQuery.data?.data ?? [], [showtimesQuery.data]);
  const quickDays = useMemo(() => upcomingDays(QUICK_DAYS), []);
  const showtimes = useMemo(() => {
    const term = movieFilter.trim().toLocaleLowerCase("vi");
    return term ? loadedShowtimes.filter((item) => item.movie_title.toLocaleLowerCase("vi").includes(term)) : loadedShowtimes;
  }, [loadedShowtimes, movieFilter]);
  const movies = useMemo(() => [...new Set(showtimes.map((item) => item.movie_id))], [showtimes]);
  const showtimeGroups = useMemo(() => {
    const groups = new Map();
    for (const item of showtimes) groups.set(item.movie_title, [...(groups.get(item.movie_title) ?? []), item]);
    return [...groups.entries()];
  }, [showtimes]);
  const activeShowtimeId = useMemo(() => {
    if (selectedId && showtimes.some((item) => String(item.id) === selectedId)) return selectedId;
    return showtimes.length > 0 ? String(showtimes[0].id) : "";
  }, [selectedId, showtimes]);

  const attendeesQuery = useQuery({
    queryKey: ["admin", "showtime-attendees", activeShowtimeId],
    enabled: Boolean(activeShowtimeId),
    queryFn: ({ signal }) => sessionRequest(`/showtimes/${activeShowtimeId}/attendees`, { signal }),
    retry: false,
  });

  const filteredAttendees = useMemo(() => {
    const rows = attendeesQuery.data?.data ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) =>
      row.booking_code.toLowerCase().includes(term) ||
      row.customer_name.toLowerCase().includes(term) ||
      row.customer_phone.toLowerCase().includes(term) ||
      formatSeat(row).toLowerCase().includes(term),
    );
  }, [attendeesQuery.data, search]);

  function changeDate(day) {
    setDateFilter(day);
    setSelectedId("");
  }

  function handleShowtimeChange(nextId) {
    setSelectedId(nextId);
    const next = new URLSearchParams();
    if (nextId) next.set("showtime_id", nextId);
    setSearchParams(next, { replace: true });
  }

  const summary = attendeesQuery.data?.summary ?? { total: 0, checked_in: 0, not_checked_in: 0 };
  const selectedShowtime = attendeesQuery.data?.showtime;

  return (
    <section className="mt-4 space-y-5">
      <title>Danh sách khán giả | StarReel Quản trị</title>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Danh sách khán giả</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isAdmin
              ? "Xem danh sách vé đã xác nhận và trạng thái soát vé theo từng suất chiếu."
              : "Xem danh sách vé đã xác nhận trong cụm rạp được phân công."}
          </p>
        </div>
        <Button asChild>
          <Link to="/admin/check-in">
            <ClipboardCheck aria-hidden="true" /> Đi tới soát vé
          </Link>
        </Button>
      </div>

      <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="flex items-center gap-2 border-b bg-gradient-to-r from-cyan-50 to-violet-50 px-4 py-3">
          <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-cyan-100 text-cyan-800"><CalendarDays className="size-4" /></span>
          <h2 className="text-sm font-semibold">Chọn suất chiếu</h2>
          <span className="ml-auto text-xs text-muted-foreground">{showtimes.length} suất · {movies.length} phim</span>
        </div>
        <div className="grid gap-4 p-4">
          <div className="flex flex-wrap items-end gap-3">
            {isAdmin && (
              <label className="grid min-w-52 flex-1 gap-1 text-sm font-medium">
                <span className={labelRow}><Building2 aria-hidden="true" />Cụm rạp</span>
                <select
                  className={fieldClass}
                  value={cinemaFilter}
                  onChange={(event) => {
                    setCinemaFilter(event.target.value);
                    setSelectedId("");
                  }}
                >
                  <option value="">Tất cả cụm rạp</option>
                  {cinemasQuery.data?.data?.map((cinema) => (
                    <option key={cinema.id} value={cinema.id}>{cinema.name}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="grid min-w-44 gap-1 text-sm font-medium">
              <span className={labelRow}><CalendarDays aria-hidden="true" />Ngày chiếu</span>
              <DateInput className={fieldClass} value={dateFilter} onChange={(event) => changeDate(event.target.value)} />
            </label>
            <div role="group" aria-label="Chọn nhanh một ngày" className="flex flex-wrap gap-1.5">
              {[["", "Mọi ngày"], ...quickDays.map((day, index) => [day, index === 0 ? "Hôm nay" : `${day.slice(8, 10)}/${day.slice(5, 7)}`])].map(([day, label]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={dateFilter === day}
                  onClick={() => changeDate(day)}
                  className={cn(
                    "min-h-11 cursor-pointer rounded-full px-3.5 text-sm font-medium ring-1 transition-colors",
                    dateFilter === day
                      ? "bg-gradient-to-r from-[#5940b5] to-[#9b3fbf] text-white ring-transparent"
                      : "bg-white text-slate-700 ring-slate-200 hover:bg-violet-50",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
            {/* Text filter instead of a long dropdown; the label avoids "Phim" and "Suất chiếu" on purpose. */}
            <label className="grid gap-1 text-sm font-medium">
              <span className={labelRow}><Film aria-hidden="true" />Lọc theo tên</span>
              <input
                type="search"
                className={fieldClass}
                value={movieFilter}
                placeholder="Nhập tên để thu hẹp danh sách bên cạnh"
                onChange={(event) => {
                  setMovieFilter(event.target.value);
                  setSelectedId("");
                }}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              <span className={labelRow}><Clapperboard aria-hidden="true" />Suất chiếu</span>
              <select
                className={fieldClass}
                value={activeShowtimeId}
                disabled={showtimes.length === 0}
                onChange={(event) => handleShowtimeChange(event.target.value)}
              >
                {showtimes.length === 0 && <option value="">Không có suất chiếu</option>}
                {showtimeGroups.map(([title, items]) => (
                  <optgroup key={title} label={title}>
                    {items.map((item) => <option key={item.id} value={item.id}>{showtimeOption(item)}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>
        </div>
      </div>

      {selectedShowtime && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ["Tổng vé hợp lệ", summary.total, Ticket, "bg-violet-100 text-violet-700", "text-foreground"],
            ["Đã soát vé", summary.checked_in, CircleCheck, "bg-emerald-100 text-emerald-700", "text-emerald-700"],
            ["Chưa soát vé", summary.not_checked_in, Clock3, "bg-amber-100 text-amber-800", "text-amber-700"],
          ].map(([label, value, Icon, tone, color]) => (
            <div key={label} className="flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-sm">
              <span aria-hidden="true" className={cn("grid size-11 shrink-0 place-items-center rounded-xl", tone)}><Icon className="size-5" /></span>
              <div>
                <p className="text-xs font-medium text-muted-foreground">{label}</p>
                <p className={cn("text-2xl font-bold tabular-nums", color)}>{value}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeShowtimeId && (
        <label className="grid max-w-md gap-1 text-sm font-medium">
          <span className={labelRow}><Search aria-hidden="true" />Tìm nhanh</span>
          <input
            type="search"
            className={fieldClass}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Mã đặt chỗ, tên, SĐT, ghế..."
          />
        </label>
      )}

      {showtimesQuery.isPending || (activeShowtimeId && attendeesQuery.isPending) ? (
        <p role="status" className="text-sm text-muted-foreground">Đang tải danh sách khán giả…</p>
      ) : showtimesQuery.isError || attendeesQuery.isError ? (
        <div role="alert" className="rounded-xl border bg-card p-4 text-sm text-destructive">
          Không tải được danh sách khán giả.
          <Button
            variant="link"
            className="ml-2 px-0"
            onClick={() => {
              if (showtimesQuery.isError) void showtimesQuery.refetch();
              if (attendeesQuery.isError) void attendeesQuery.refetch();
            }}
          >
            Thử lại
          </Button>
        </div>
      ) : !activeShowtimeId ? (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon"><UsersRound aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>Chưa có suất chiếu</EmptyTitle>
            <EmptyDescription>Hãy tạo và mở bán suất chiếu trước khi theo dõi danh sách khán giả.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : filteredAttendees.length === 0 ? (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon"><UsersRound aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>{search.trim() ? "Không tìm thấy khán giả phù hợp" : "Chưa có vé được xác nhận cho suất này"}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div role="region" aria-label="Bảng danh sách khán giả" tabIndex={0} className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
          <table className="w-full min-w-[52rem] text-left text-sm">
            <caption className="sr-only">Danh sách khán giả theo suất chiếu</caption>
            <thead className="border-b">
              <tr>
                {["Ghế", "Mã đặt chỗ", "Khách hàng", "Số điện thoại", "Trạng thái", "Thời gian / Nhân viên soát"].map((label) => (
                  <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredAttendees.map((row) => (
                <tr key={row.ticket_id}>
                  <th scope="row" className="whitespace-nowrap px-4 py-3 font-semibold">
                    {formatSeat(row)}
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      ({seatTypeLabels[row.seat_type] ?? row.seat_type})
                    </span>
                  </th>
                  <td className="px-4 py-3 font-mono text-xs">{row.booking_code}</td>
                  <td className="px-4 py-3">{row.customer_name}</td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{row.customer_phone}</td>
                  <td className="px-4 py-3">
                    {row.checked_in_at ? (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
                        Đã soát
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                        Chưa soát
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {row.checked_in_at
                      ? `${formatVietnamDateTime(row.checked_in_at)}${row.checked_in_by?.full_name ? ` · ${row.checked_in_by.full_name}` : ""}`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
