import { useQuery } from "@tanstack/react-query";
import { Film } from "lucide-react";
import { useSearchParams } from "react-router";
import { api } from "@/lib/api-client";
import { ageRatings, movieStatuses } from "@/lib/movie-catalog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { MovieCard } from "@/components/movies/movie-card";
import { MovieSearch } from "@/components/movies/movie-search";

const selectClass = "min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";

export function Component() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q")?.trim().slice(0, 100) ?? "";
  const status = params.get("status") ?? "";
  const genre = params.get("genre") ?? "";
  const age = params.get("age_rating") ?? "";
  const page = Math.max(1, Number.parseInt(params.get("page"), 10) || 1);
  const genres = useQuery({ queryKey: ["genres", "all"], queryFn: ({ signal }) => api("/genres?limit=100", { signal }) });
  const queryParams = new URLSearchParams({ page, limit: 12, sort: "release_date", order: "desc" });
  if (q) queryParams.set("q", q);
  if (movieStatuses[status]) queryParams.set("status", status);
  if (genre) queryParams.set("genre", genre);
  if (ageRatings.includes(age)) queryParams.set("age_rating", age);
  const movies = useQuery({ queryKey: ["movies", "list", queryParams.toString()], queryFn: ({ signal }) => api(`/movies?${queryParams}`, { signal }) });

  function update(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next);
  }

  return <section className="flex flex-col gap-7">
    <title>Phim | Cinema</title>
    <header className="flex flex-col gap-2"><h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Khám phá phim</h1><p className="text-muted-foreground">Tìm phim theo tên, thể loại và trạng thái chiếu.</p></header>
    <MovieSearch key={q} initialValue={q} />
    <fieldset className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3"><legend className="sr-only">Bộ lọc phim</legend>
      <label className="flex flex-col gap-1 text-sm font-medium">Trạng thái
        <select className={selectClass} value={status} onChange={(e) => update("status", e.target.value)}><option value="">Tất cả</option>{Object.entries(movieStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">Thể loại
        <select className={selectClass} value={genre} onChange={(e) => update("genre", e.target.value)} disabled={genres.isPending || genres.isError}><option value="">Tất cả</option>{genres.data?.data.map((item) => <option key={item.id} value={item.slug}>{item.name}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">Độ tuổi
        <select className={selectClass} value={age} onChange={(e) => update("age_rating", e.target.value)}><option value="">Tất cả</option>{ageRatings.map((value) => <option key={value} value={value}>{value}</option>)}</select>
      </label>
      {genres.isError && <p role="alert" className="text-sm text-destructive sm:col-span-3">Chưa tải được thể loại. <Button variant="link" onClick={() => genres.refetch()}>Thử lại</Button></p>}
    </fieldset>
    {movies.isPending ? <div role="status" aria-label="Đang tải phim" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 8 }, (_, n) => <Skeleton key={n} className="aspect-[2/3]" />)}</div>
      : movies.isError ? <div role="alert" className="rounded-xl border bg-card p-6">Không tải được danh sách phim. <Button variant="link" onClick={() => movies.refetch()}>Thử lại</Button></div>
        : movies.data.data.length ? <>
          <p role="status" className="text-sm text-muted-foreground">Có {movies.data.pagination.total} phim phù hợp.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">{movies.data.data.map((movie) => <MovieCard key={movie.id} movie={movie} />)}</div>
          <nav aria-label="Phân trang phim" className="flex items-center justify-center gap-3">
            <Button variant="outline" disabled={page <= 1} onClick={() => update("page", String(page - 1))}>Trang trước</Button>
            <span className="text-sm tabular-nums">Trang {page} / {movies.data.pagination.totalPages}</span>
            <Button variant="outline" disabled={page >= movies.data.pagination.totalPages} onClick={() => update("page", String(page + 1))}>Trang sau</Button>
          </nav>
        </> : <Empty className="min-h-72 border bg-card"><EmptyHeader><EmptyMedia variant="icon"><Film aria-hidden="true" /></EmptyMedia><EmptyTitle>Chưa tìm thấy phim</EmptyTitle><EmptyDescription>Thử tên phim khác hoặc bỏ bớt bộ lọc để xem thêm kết quả.</EmptyDescription></EmptyHeader><EmptyContent><Button variant="outline" onClick={() => setParams({})}>Xóa bộ lọc</Button></EmptyContent></Empty>}
  </section>;
}
