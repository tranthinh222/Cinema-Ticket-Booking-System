import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Empty, EmptyTitle } from "@/components/ui/empty";
import { Pager } from "@/components/ui/pager";
import { adminToast } from "@/components/ui/admin-toast";
import { api } from "@/lib/api-client";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { formatVietnamDateTime } from "@/lib/formatters";
import { sessionRequest, useSession } from "@/lib/session";
import { SelectField } from "@/components/ui/select-field";

const statusLabels = {
  scheduled: "Đã lên lịch",
  on_sale: "Đang mở bán",
  started: "Đang chiếu",
  completed: "Đã kết thúc",
  cancelled: "Đã hủy",
};

const fieldClass = "min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground";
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

  const [createOpen, setCreateOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [cinemaFilter, setCinemaFilter] = useState(user.role === "manager" ? String(user.cinema_id ?? "") : "");
  const [form, setForm] = useState({ movie_id: "", cinema_id: user.role === "manager" ? String(user.cinema_id ?? "") : "", room_id: "", format: "2D", starts_at: "" });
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
      adminToast.success("Đã tạo suất chiếu mới ở trạng thái Đã lên lịch.");
      setForm((prev) => ({ ...prev, starts_at: "" }));
      setFormError("");
      setCreateOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admin", "showtimes"] });
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => sessionRequest(`/showtimes/${id}`, { method: "PATCH", body: { status } }),
    onSuccess: (updated) => {
      adminToast.success(`Đã cập nhật suất #${updated.id} sang “${statusLabels[updated.status] ?? updated.status}”.`);
      void queryClient.invalidateQueries({ queryKey: ["admin", "showtimes"] });
    },
    onError: (error) => adminToast.error(errorMessage(error)),
  });

  function selectMovie(id) {
    if (!id) return;
    setPickedMovie(shownMovies.find((movie) => String(movie.id) === id) ?? null);
    setForm((prev) => ({ ...prev, movie_id: id }));
    setFormError("");
  }

  function handleSubmit(event) {
    event.preventDefault();
    const startsAtIso = toIsoFromLocal(form.starts_at);
    const missing = [];
    if (!form.movie_id) missing.push("phim");
    if (!form.room_id) missing.push("phòng chiếu");
    if (!startsAtIso) missing.push("giờ bắt đầu");
    if (missing.length > 0) {
      setFormError(`Vui lòng chọn đầy đủ: ${missing.join(", ")}.`);
      return;
    }
    setFormError("");
    createMutation.mutate({
      movie_id: Number(form.movie_id),
      room_id: Number(form.room_id),
      format: form.format,
      starts_at: startsAtIso,
    });
  }

  const startsAtIso = toIsoFromLocal(form.starts_at);

  return (
    <section className="mt-4 space-y-5">
      <title>Quản lý suất chiếu | StarReel Quản trị</title>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Vận hành suất chiếu</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {user.role === "manager"
              ? "Tạo lịch chiếu, mở bán và hủy suất trong cụm rạp được phân công."
              : "Tạo lịch chiếu, mở bán và hủy suất cho toàn bộ cụm rạp."}
          </p>
        </div>
        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus aria-hidden="true" data-icon="inline-start" />
          Thêm suất chiếu
        </Button>
      </header>

      <Dialog.Root
        open={createOpen}
        onOpenChange={(open) => {
          if (!createMutation.isPending) {
            setFormError("");
            setCreateOpen(open);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
          <Dialog.Content
            aria-describedby="create-showtime-description"
            className="fixed left-1/2 top-1/2 z-40 max-h-[calc(100dvh-2rem)] w-[min(50rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border bg-card p-5 text-card-foreground shadow-xl sm:p-6"
          >
            <Dialog.Title className="text-xl font-semibold">Thêm suất chiếu</Dialog.Title>
            <Dialog.Description id="create-showtime-description" className="mt-1 text-sm text-muted-foreground">
              Chọn phim, phòng chiếu và giờ bắt đầu. Suất chiếu mới sẽ ở trạng thái Đã lên lịch trước khi mở bán.
            </Dialog.Description>

            <form aria-label="Thêm suất chiếu" onSubmit={handleSubmit} className="mt-5 grid gap-5 md:grid-cols-12">
              <div className="grid min-w-0 content-start gap-2 md:col-span-5">
                {/* The label avoids the word "Phim" so the select below keeps a unique name. */}
                <label className="grid min-w-0 gap-1 text-sm font-medium">
                  Tìm theo tên
                  <input
                    type="search"
                    className={fieldClass}
                    value={movieSearch}
                    placeholder="Nhập tên phim để thu hẹp danh sách"
                    onChange={(event) => setMovieSearch(event.target.value)}
                  />
                </label>
                <label className="grid min-w-0 gap-1 text-sm font-medium">
                  Phim
                  {/* A fixed-height list instead of a dropdown: long catalogues scroll inside the form. */}
                  <select
                    size={MOVIE_LIST_ROWS}
                    aria-describedby="showtime-movie-count"
                    className="h-52 w-full overflow-y-auto rounded-lg border border-input bg-card p-1 text-sm [&_optgroup]:pt-1 [&_optgroup]:text-xs [&_optgroup]:font-semibold [&_optgroup]:text-muted-foreground [&_option]:rounded-md [&_option]:px-2 [&_option]:py-1.5 [&_option]:text-sm [&_option]:font-normal [&_option]:text-foreground [&_option:checked]:bg-primary [&_option:checked]:text-primary-foreground"
                    value={form.movie_id}
                    onChange={(event) => selectMovie(event.target.value)}
                  >
                    <option value="" disabled hidden>Chọn phim</option>
                    {groupedMovies.map(([label, movies]) => (
                      <optgroup key={label} label={`${label} (${movies.length})`}>
                        {movies.map((movie) => (
                          <option key={movie.id} value={movie.id} onClick={() => selectMovie(String(movie.id))}>{movie.title}</option>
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

              <div className="flex min-w-0 flex-col gap-3 md:col-span-7">
                {user.role === "admin" && (
                  <label className="grid min-w-0 gap-1 text-sm font-medium">
                    Cụm rạp
                    <SelectField
                      className={fieldClass}
                      value={form.cinema_id}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, cinema_id: event.target.value, room_id: "" }));
                        setFormError("");
                      }}
                    >
                      <option value="">Chọn rạp</option>
                      {cinemasQuery.data?.data?.map((cinema) => (
                        <option key={cinema.id} value={cinema.id}>{cinema.name}</option>
                      ))}
                    </SelectField>
                  </label>
                )}

                <label className="grid min-w-0 gap-1 text-sm font-medium">
                  Phòng chiếu
                  <SelectField
                    className={fieldClass}
                    value={form.room_id}
                    disabled={!form.cinema_id}
                    onChange={(event) => {
                      setForm((prev) => ({ ...prev, room_id: event.target.value }));
                      setFormError("");
                    }}
                  >
                    <option value="">Chọn phòng</option>
                    {roomsQuery.data?.data?.map((room) => (
                      <option key={room.id} value={room.id}>
                        {room.name} ({room.screen_type}{room.supports_3d ? ", 3D" : ""})
                      </option>
                    ))}
                  </SelectField>
                </label>

                <div className="grid min-w-0 gap-3 sm:grid-cols-5">
                  <label className="grid min-w-0 gap-1 text-sm font-medium sm:col-span-2">
                    Định dạng
                    <SelectField
                      className={fieldClass}
                      value={form.format}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, format: event.target.value }));
                        setFormError("");
                      }}
                    >
                      <option value="2D">2D</option>
                      <option value="3D">3D</option>
                      <option value="IMAX">IMAX</option>
                    </SelectField>
                  </label>

                  <label className="grid min-w-0 gap-1 text-sm font-medium sm:col-span-3">
                    Giờ bắt đầu
                    <DateInput
                      type="datetime-local"
                      className={fieldClass}
                      value={form.starts_at}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, starts_at: event.target.value }));
                        setFormError("");
                      }}
                    />
                  </label>
                </div>

                {pickedMovie && (
                  <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                    <p className="font-semibold text-foreground">{pickedMovie.title}</p>
                    <p className="mt-1">
                      {pickedMovie.duration_minutes ? `${pickedMovie.duration_minutes} phút · ` : ""}
                      Định dạng {form.format}
                      {startsAtIso ? ` · Bắt đầu ${formatVietnamDateTime(startsAtIso)}` : ""}
                    </p>
                  </div>
                )}
              </div>

              {formError && (
                <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive md:col-span-12">
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4 md:col-span-12">
                <Dialog.Close asChild>
                  <Button type="button" variant="outline" disabled={createMutation.isPending}>
                    Hủy
                  </Button>
                </Dialog.Close>
                <Button type="submit" disabled={createMutation.isPending}>
                  <Plus aria-hidden="true" data-icon="inline-start" />
                  {createMutation.isPending ? "Đang tạo..." : "Lưu suất chiếu"}
                </Button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="grid min-w-44 gap-1 text-sm font-medium">
          Lọc trạng thái
          <SelectField
            className={fieldClass}
            value={statusFilter}
            onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}
          >
            <option value="">Tất cả</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </SelectField>
        </label>
        {user.role === "admin" && (
          <label className="grid min-w-48 gap-1 text-sm font-medium">
            Lọc cụm rạp
            <SelectField
              className={fieldClass}
              value={cinemaFilter}
              onChange={(event) => { setCinemaFilter(event.target.value); setPage(1); }}
            >
              <option value="">Tất cả</option>
              {cinemasQuery.data?.data?.map((cinema) => (
                <option key={cinema.id} value={cinema.id}>{cinema.name}</option>
              ))}
            </SelectField>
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
