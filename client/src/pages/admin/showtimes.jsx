import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Empty, EmptyTitle } from "@/components/ui/empty";
import { Pager } from "@/components/ui/pager";
import { api } from "@/lib/api-client";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { formatVietnamDateTime } from "@/lib/formatters";
import { sessionRequest, useSession } from "@/lib/session";

const statusLabels = {
  scheduled: "Đã lên lịch",
  on_sale: "Đang mở bán",
  started: "Đang chiếu",
  completed: "Đã kết thúc",
  cancelled: "Đã hủy",
};

const fieldClass = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm";
// Movies to schedule first, then the rest of the catalogue.
const movieGroups = [
  ["now_showing", "Đang chiếu"],
  ["coming_soon", "Sắp chiếu"],
  ["ended", "Ngừng chiếu"],
];
const MOVIE_LIST_ROWS = 8;
const SHOWTIMES_PER_PAGE = 20;

function toIsoFromLocal(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function errorMessage(error) {
  const code = error?.data?.code;
  const messages = {
    SHOWTIME_OVERLAP: "Phòng chiếu đã có suất chiếu khác trùng giờ (cần cách nhau ít nhất 15 phút).",
    FORMAT_NOT_SUPPORTED: "Phòng chiếu không hỗ trợ định dạng này.",
    STARTS_IN_PAST: "Giờ bắt đầu phải ở tương lai.",
    ROOM_HAS_NO_SEATS: "Phòng chiếu chưa có ghế hoạt động, không thể mở bán.",
    SHOWTIME_NOT_EDITABLE: "Chỉ có thể sửa suất chiếu ở trạng thái Đã lên lịch.",
    INVALID_STATUS_TRANSITION: "Không thể chuyển sang trạng thái này.",
  };
  return messages[code] || error?.data?.error || error?.message || "Thao tác thất bại.";
}

export function Component() {
  const { user } = useSession();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState("");
  const [cinemaFilter, setCinemaFilter] = useState(user.role === "manager" ? String(user.cinema_id ?? "") : "");
  const [form, setForm] = useState({ movie_id: "", cinema_id: user.role === "manager" ? String(user.cinema_id ?? "") : "", room_id: "", format: "2D", starts_at: "" });
  const [feedback, setFeedback] = useState({ type: "", message: "" });
  const [page, setPage] = useState(1);
  // A long catalogue is narrowed by name before picking from the list.
  const [movieSearch, setMovieSearch] = useState("");
  const [pickedMovie, setPickedMovie] = useState(null);
  const movieTerm = useDebouncedValue(movieSearch.trim());

  const moviesQuery = useQuery({
    queryKey: ["admin", "showtime-movies", movieTerm],
    queryFn: ({ signal }) => api(`/movies?${new URLSearchParams({ limit: "100", ...(movieTerm && { q: movieTerm }) })}`, { signal }),
    placeholderData: (previous) => previous,
  });
  const movieOptions = moviesQuery.data?.data ?? [];
  // Keep the chosen movie selectable while the search shows other titles.
  const shownMovies = pickedMovie && !movieOptions.some((movie) => movie.id === pickedMovie.id)
    ? [pickedMovie, ...movieOptions] : movieOptions;
  const groupedMovies = movieGroups
    .map(([status, label]) => [label, shownMovies.filter((movie) => movie.status === status)])
    .concat([["Khác", shownMovies.filter((movie) => !movieGroups.some(([status]) => status === movie.status))]])
    .filter(([, movies]) => movies.length);

  const cinemasQuery = useQuery({
    queryKey: ["admin", "showtime-cinemas"],
    queryFn: ({ signal }) => api("/cinemas?limit=100", { signal }),
  });

  const roomsQuery = useQuery({
    queryKey: ["admin", "showtime-rooms", form.cinema_id],
    enabled: Boolean(form.cinema_id),
    queryFn: ({ signal }) => api(`/cinemas/${form.cinema_id}/rooms?limit=100`, { signal }),
  });

  const listQueryString = useMemo(() => {
    const params = new URLSearchParams({ limit: String(SHOWTIMES_PER_PAGE), page: String(page) });
    if (statusFilter) params.set("status", statusFilter);
    if (user.role === "manager" && user.cinema_id) params.set("cinema_id", String(user.cinema_id));
    else if (cinemaFilter) params.set("cinema_id", cinemaFilter);
    return params.toString();
  }, [statusFilter, cinemaFilter, user, page]);

  const showtimesQuery = useQuery({
    queryKey: ["admin", "showtimes", listQueryString],
    queryFn: ({ signal }) => api(`/showtimes?${listQueryString}`, { signal }),
    placeholderData: (previous) => previous,
  });
  const totalPages = Math.max(1, showtimesQuery.data?.pagination?.totalPages ?? 1);

  const createMutation = useMutation({
    mutationFn: (payload) => sessionRequest("/showtimes", { method: "POST", body: payload }),
    onSuccess: () => {
      setFeedback({ type: "success", message: "Đã tạo suất chiếu mới (trạng thái Đã lên lịch)." });
      setForm((prev) => ({ ...prev, starts_at: "" }));
      void queryClient.invalidateQueries({ queryKey: ["admin", "showtimes"] });
    },
    onError: (error) => setFeedback({ type: "error", message: errorMessage(error) }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => sessionRequest(`/showtimes/${id}`, { method: "PATCH", body: { status } }),
    onSuccess: (updated) => {
      setFeedback({
        type: "success",
        message: `Đã cập nhật suất #${updated.id} sang "${statusLabels[updated.status] ?? updated.status}".`,
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "showtimes"] });
    },
    onError: (error) => setFeedback({ type: "error", message: errorMessage(error) }),
  });

  function handleSubmit(event) {
    event.preventDefault();
    const startsAtIso = toIsoFromLocal(form.starts_at);
    if (!form.movie_id || !form.room_id || !startsAtIso) {
      setFeedback({ type: "error", message: "Vui lòng chọn đầy đủ phim, phòng chiếu và giờ bắt đầu." });
      return;
    }
    createMutation.mutate({
      movie_id: Number(form.movie_id),
      room_id: Number(form.room_id),
      format: form.format,
      starts_at: startsAtIso,
    });
  }

  return (
    <section className="mt-4 space-y-5">
      <title>Quản lý suất chiếu | StarReel Quản trị</title>
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Vận hành suất chiếu</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {user.role === "manager"
            ? "Tạo lịch chiếu, mở bán và hủy suất trong cụm rạp được phân công."
            : "Tạo lịch chiếu, mở bán và hủy suất cho toàn bộ cụm rạp."}
        </p>
      </div>

      {feedback.message && (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          className={`rounded-lg border p-3 text-sm ${
            feedback.type === "error"
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-emerald-500/40 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"
          }`}
        >
          {feedback.message}
        </p>
      )}

      <form onSubmit={handleSubmit} className="grid items-start gap-3 rounded-xl border bg-card p-4 md:grid-cols-6">
        <div className="grid gap-2 md:col-span-2">
          {/* The label avoids the word "Phim" so the select below keeps a unique name. */}
          <label className="grid gap-1 text-sm font-medium">
            Tìm theo tên
            <input
              type="search"
              className={fieldClass}
              value={movieSearch}
              placeholder="Nhập tên phim để thu hẹp danh sách"
              onChange={(event) => setMovieSearch(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Phim
            {/* A fixed-height list instead of a dropdown: long catalogues scroll inside the form. */}
            <select
              size={MOVIE_LIST_ROWS}
              aria-describedby="showtime-movie-count"
              className="h-56 w-full overflow-y-auto rounded-lg border border-input bg-background p-1 text-sm [&_optgroup]:pt-1 [&_optgroup]:text-xs [&_optgroup]:font-semibold [&_optgroup]:text-muted-foreground [&_option]:rounded-md [&_option]:px-2 [&_option]:py-1.5 [&_option]:text-sm [&_option]:font-normal [&_option]:text-foreground [&_option:checked]:bg-primary [&_option:checked]:text-primary-foreground"
              value={form.movie_id}
              onChange={(event) => {
                const id = event.target.value;
                setPickedMovie(shownMovies.find((movie) => String(movie.id) === id) ?? null);
                setForm((prev) => ({ ...prev, movie_id: id }));
              }}
            >
              {groupedMovies.map(([label, movies]) => (
                <optgroup key={label} label={`${label} (${movies.length})`}>
                  {movies.map((movie) => (
                    <option key={movie.id} value={movie.id}>{movie.title}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <p id="showtime-movie-count" className="text-xs text-muted-foreground">
            {moviesQuery.isFetching
              ? "Đang tìm phim…"
              : pickedMovie
                ? `Đã chọn: ${pickedMovie.title}`
                : movieTerm ? `${movieOptions.length} phim khớp "${movieTerm}".` : `${movieOptions.length} phim · gõ tên ở trên để thu hẹp.`}
          </p>
        </div>

        {user.role === "admin" && (
          <label className="grid gap-1 text-sm font-medium">
            Cụm rạp
            <select
              className={fieldClass}
              value={form.cinema_id}
              onChange={(event) => setForm((prev) => ({ ...prev, cinema_id: event.target.value, room_id: "" }))}
            >
              <option value="">Chọn rạp</option>
              {cinemasQuery.data?.data?.map((cinema) => (
                <option key={cinema.id} value={cinema.id}>{cinema.name}</option>
              ))}
            </select>
          </label>
        )}

        <label className="grid gap-1 text-sm font-medium">
          Phòng chiếu
          <select
            className={fieldClass}
            value={form.room_id}
            disabled={!form.cinema_id}
            onChange={(event) => setForm((prev) => ({ ...prev, room_id: event.target.value }))}
          >
            <option value="">Chọn phòng</option>
            {roomsQuery.data?.data?.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name} ({room.screen_type}{room.supports_3d ? ", 3D" : ""})
              </option>
            ))}
          </select>
        </label>

        <label className="grid gap-1 text-sm font-medium">
          Định dạng
          <select
            className={fieldClass}
            value={form.format}
            onChange={(event) => setForm((prev) => ({ ...prev, format: event.target.value }))}
          >
            <option value="2D">2D</option>
            <option value="3D">3D</option>
            <option value="IMAX">IMAX</option>
          </select>
        </label>

        <label className="grid gap-1 text-sm font-medium">
          Giờ bắt đầu
          <DateInput
            type="datetime-local"
            className={fieldClass}
            value={form.starts_at}
            onChange={(event) => setForm((prev) => ({ ...prev, starts_at: event.target.value }))}
          />
        </label>

        <div className="flex items-end md:col-span-6">
          <Button type="submit" disabled={createMutation.isPending}>
            {createMutation.isPending ? "Đang tạo..." : "Thêm suất chiếu"}
          </Button>
        </div>
      </form>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="grid min-w-44 gap-1 text-sm font-medium">
          Lọc trạng thái
          <select
            className={fieldClass}
            value={statusFilter}
            onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}
          >
            <option value="">Tất cả</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        {user.role === "admin" && (
          <label className="grid min-w-48 gap-1 text-sm font-medium">
            Lọc cụm rạp
            <select
              className={fieldClass}
              value={cinemaFilter}
              onChange={(event) => { setCinemaFilter(event.target.value); setPage(1); }}
            >
              <option value="">Tất cả</option>
              {cinemasQuery.data?.data?.map((cinema) => (
                <option key={cinema.id} value={cinema.id}>{cinema.name}</option>
              ))}
            </select>
          </label>
        )}
        <div className="ml-auto">
          <Pager label="Phân trang suất chiếu" page={page} totalPages={totalPages} total={showtimesQuery.data?.pagination?.total}
            pending={showtimesQuery.isFetching} onChange={setPage} />
        </div>
      </div>

      {showtimesQuery.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">Đang tải suất chiếu…</p>
      ) : showtimesQuery.isError ? (
        <p role="alert" className="text-sm text-destructive">Không tải được danh sách suất chiếu.</p>
      ) : (showtimesQuery.data?.data?.length ?? 0) === 0 ? (
        <Empty className="border bg-card"><EmptyTitle>Chưa có suất chiếu</EmptyTitle></Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[52rem] text-left text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                {["#", "Phim", "Cụm rạp / Phòng", "Định dạng", "Bắt đầu", "Trạng thái", "Thao tác"].map((label) => (
                  <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {showtimesQuery.data.data.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 tabular-nums">{item.id}</td>
                  <th scope="row" className="px-4 py-3 font-medium">{item.movie_title}</th>
                  <td className="px-4 py-3">{item.cinema_name} · {item.room_name}</td>
                  <td className="px-4 py-3">{item.format}</td>
                  <td className="whitespace-nowrap px-4 py-3">{formatVietnamDateTime(item.starts_at)}</td>
                  <td className="px-4 py-3">{statusLabels[item.status] ?? item.status}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="flex gap-2">
                      {item.status === "scheduled" && (
                        <Button
                          size="sm"
                          disabled={statusMutation.isPending}
                          onClick={() => statusMutation.mutate({ id: item.id, status: "on_sale" })}
                        >
                          Mở bán
                        </Button>
                      )}
                      {(item.status === "scheduled" || item.status === "on_sale") && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={statusMutation.isPending}
                          onClick={() => statusMutation.mutate({ id: item.id, status: "cancelled" })}
                        >
                          Hủy suất
                        </Button>
                      )}
                    </div>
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
