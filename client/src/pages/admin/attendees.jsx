import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck, UsersRound } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { api } from "@/lib/api-client";
import { formatVietnamDateTime } from "@/lib/formatters";
import { sessionRequest, useSession } from "@/lib/session";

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

const fieldClass = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm";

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
  const movies = useMemo(() => [...new Map(loadedShowtimes.map((item) => [String(item.movie_id), item.movie_title])).entries()]
    .sort(([, a], [, b]) => a.localeCompare(b, "vi")), [loadedShowtimes]);
  const showtimes = useMemo(() => (movieFilter
    ? loadedShowtimes.filter((item) => String(item.movie_id) === movieFilter) : loadedShowtimes), [loadedShowtimes, movieFilter]);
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
      <title>Danh sách khán giả | Quản trị Cinema</title>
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

      <div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        {isAdmin && (
          <label className="grid gap-1 text-sm font-medium">
            Cụm rạp
            <select
              className={fieldClass}
              value={cinemaFilter}
              onChange={(event) => {
                setCinemaFilter(event.target.value);
                setMovieFilter("");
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

        <label className="grid gap-1 text-sm font-medium">
          Ngày chiếu
          <DateInput
            className={fieldClass}
            value={dateFilter}
            onChange={(event) => {
              setDateFilter(event.target.value);
              setMovieFilter("");
              setSelectedId("");
            }}
          />
        </label>

        <label className="grid gap-1 text-sm font-medium">
          Phim
          <select
            className={fieldClass}
            value={movieFilter}
            disabled={movies.length === 0}
            onChange={(event) => {
              setMovieFilter(event.target.value);
              setSelectedId("");
            }}
          >
            <option value="">Tất cả phim ({movies.length})</option>
            {movies.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>

        <label className={`grid gap-1 text-sm font-medium ${isAdmin ? "" : "lg:col-span-2"}`}>
          Suất chiếu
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

        <label className="grid gap-1 text-sm font-medium sm:col-span-2 lg:col-span-4">
          Tìm nhanh
          <input
            type="search"
            className={fieldClass}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Mã đặt chỗ, tên, SĐT, ghế..."
          />
        </label>
      </div>

      {selectedShowtime && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">Tổng vé hợp lệ</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{summary.total}</p>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">Đã soát vé</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{summary.checked_in}</p>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">Chưa soát vé</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">{summary.not_checked_in}</p>
          </div>
        </div>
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
        <div role="region" aria-label="Bảng danh sách khán giả" tabIndex={0} className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[52rem] text-left text-sm">
            <caption className="sr-only">Danh sách khán giả theo suất chiếu</caption>
            <thead className="border-b bg-muted/50">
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
