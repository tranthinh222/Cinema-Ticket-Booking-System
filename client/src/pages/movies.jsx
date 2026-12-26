import { useQuery } from "@tanstack/react-query";
import { Film, X } from "lucide-react";
import { useSearchParams } from "react-router";
import { api } from "@/lib/api-client";
import { ageRatings, movieStatuses } from "@/lib/movie-catalog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { MovieCard } from "@/components/movies/movie-card";
import { MovieSearch } from "@/components/movies/movie-search";

const selectClass = "min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";
const sortOptions = {
  newest: ["release_date", "desc"],
  upcoming: ["release_date", "asc"],
  title: ["title", "asc"],
};

export function Component() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q")?.trim().slice(0, 100) ?? "";
  const status = params.get("status") ?? "";
  const selectedGenres = [...new Set(params.getAll("genre"))].slice(0, 10);
  const age = params.get("age_rating") ?? "";
  const sort = Object.hasOwn(sortOptions, params.get("sort")) ? params.get("sort") : "newest";
  const page = Math.max(1, Number.parseInt(params.get("page"), 10) || 1);
  const genres = useQuery({ queryKey: ["genres", "all"], queryFn: ({ signal }) => api("/genres?limit=100", { signal }) });
  const queryParams = new URLSearchParams({ page, limit: 12, sort: sortOptions[sort][0], order: sortOptions[sort][1] });
  if (q) queryParams.set("q", q);
  if (movieStatuses[status]) queryParams.set("status", status);
  for (const genre of selectedGenres) queryParams.append("genre", genre);
  if (ageRatings.includes(age)) queryParams.set("age_rating", age);
  const movies = useQuery({ queryKey: ["movies", "list", queryParams.toString()], queryFn: ({ signal }) => api(`/movies?${queryParams}`, { signal }) });

  function update(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next);
  }

  function toggleGenre(slug) {
    const next = new URLSearchParams(params);
    next.delete("genre");
    const values = selectedGenres.includes(slug)
      ? selectedGenres.filter((value) => value !== slug)
      : [...selectedGenres, slug].slice(0, 10);
    for (const value of values) next.append("genre", value);
    next.delete("page");
    setParams(next);
  }

  const genreNames = new Map((genres.data?.data ?? []).map(({ slug, name }) => [slug, name]));
  const activeFilters = [
    ...(q ? [{ label: `Tìm: ${q}`, clear: () => update("q", "") }] : []),
    ...(status ? [{ label: movieStatuses[status] ?? status, clear: () => update("status", "") }] : []),
    ...selectedGenres.map((slug) => ({ label: genreNames.get(slug) ?? slug, clear: () => toggleGenre(slug) })),
    ...(age ? [{ label: `Độ tuổi: ${age}`, clear: () => update("age_rating", "") }] : []),
  ];

  return <section className="flex flex-col gap-7">
    <title>Phim | StarReel</title>
    <header className="flex flex-col gap-2"><h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Khám phá phim</h1><p className="text-muted-foreground">Tìm phim theo tên, thể loại và trạng thái chiếu.</p></header>
    <MovieSearch key={q} initialValue={q} onSearch={(value) => update("q", value)} />
    <fieldset className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4"><legend className="sr-only">Bộ lọc phim</legend>
      <label className="flex flex-col gap-1 text-sm font-medium">Trạng thái
        <select className={selectClass} value={status} onChange={(e) => update("status", e.target.value)}><option value="">Tất cả</option>{Object.entries(movieStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      </label>
      <div className="flex flex-col gap-1 text-sm font-medium"><span>Thể loại</span>
        <details className="relative"><summary aria-label={`Thể loại: ${selectedGenres.length ? `${selectedGenres.length} thể loại đã chọn` : "Tất cả thể loại"}`} className={`${selectClass} flex cursor-pointer list-none items-center focus-visible:outline-2 focus-visible:outline-ring`}>{selectedGenres.length ? `${selectedGenres.length} thể loại đã chọn` : "Tất cả thể loại"}</summary>
          <div className="absolute z-20 mt-1 max-h-64 w-full min-w-48 overflow-y-auto rounded-lg border bg-card p-2 shadow-lg">
            {genres.isPending ? <p role="status" className="p-2">Đang tải thể loại…</p> : genres.data?.data.toSorted((a, b) => a.name.localeCompare(b.name, "vi")).map((item) => (
              <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-2 hover:bg-muted"><input type="checkbox" checked={selectedGenres.includes(item.slug)} onChange={() => toggleGenre(item.slug)} disabled={!selectedGenres.includes(item.slug) && selectedGenres.length >= 10} />{item.name}</label>
            ))}
          </div>
        </details>
      </div>
      <label className="flex flex-col gap-1 text-sm font-medium">Độ tuổi
        <select className={selectClass} value={age} onChange={(e) => update("age_rating", e.target.value)}><option value="">Tất cả</option>{ageRatings.map((value) => <option key={value} value={value}>{value}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">Sắp xếp theo
        <select className={selectClass} value={sort} onChange={(e) => update("sort", e.target.value)}><option value="newest">Mới khởi chiếu</option><option value="upcoming">Khởi chiếu gần nhất</option><option value="title">Tên A–Z</option></select>
      </label>
      {genres.isError && <p role="alert" className="text-sm text-destructive sm:col-span-2 lg:col-span-4">Chưa tải được thể loại. <Button variant="link" onClick={() => genres.refetch()}>Thử lại</Button></p>}
    </fieldset>
    {activeFilters.length > 0 && <div className="flex flex-wrap items-center gap-2" aria-label="Bộ lọc đang áp dụng"><span className="text-sm text-muted-foreground">Đang lọc:</span>{activeFilters.map((filter) => <Button key={filter.label} variant="outline" size="sm" onClick={filter.clear}>{filter.label}<X aria-hidden="true" /></Button>)}<Button variant="link" onClick={() => setParams({})}>Xóa tất cả bộ lọc</Button></div>}
    {movies.isPending ? <div role="status" aria-label="Đang tải phim" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 8 }, (_, n) => <Skeleton key={n} className="aspect-[2/3]" />)}</div>
      : movies.isError ? <div role="alert" className="rounded-xl border bg-card p-6">Không tải được danh sách phim. <Button variant="link" onClick={() => movies.refetch()}>Thử lại</Button></div>
        : movies.data.data.length ? <>
          <p role="status" className="text-sm text-muted-foreground">Có {movies.data.pagination.total} phim phù hợp.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">{movies.data.data.map((movie) => <MovieCard key={movie.id} movie={movie} />)}</div>
          <nav aria-label="Phân trang phim" className="flex flex-wrap items-center justify-center gap-2">
            <Button variant="outline" disabled={page <= 1} onClick={() => update("page", String(page - 1))}>Trang trước</Button>
            {Array.from({ length: Math.min(5, movies.data.pagination.totalPages) }, (_, index) => {
              const first = Math.max(1, Math.min(page - 2, movies.data.pagination.totalPages - 4));
              const number = first + index;
              return <Button key={number} variant={number === page ? "default" : "outline"} aria-label={`Trang ${number}`} aria-current={number === page ? "page" : undefined} onClick={() => update("page", String(number))}>{number}</Button>;
            })}
            <Button variant="outline" disabled={page >= movies.data.pagination.totalPages} onClick={() => update("page", String(page + 1))}>Trang sau</Button>
          </nav>
        </> : <Empty className="min-h-72 border bg-card"><EmptyHeader><EmptyMedia variant="icon"><Film aria-hidden="true" /></EmptyMedia><EmptyTitle>Chưa tìm thấy phim</EmptyTitle><EmptyDescription>Thử tên phim khác hoặc bỏ bớt bộ lọc để xem thêm kết quả.</EmptyDescription></EmptyHeader><EmptyContent><Button variant="outline" onClick={() => setParams({})}>Xóa bộ lọc</Button></EmptyContent></Empty>}
  </section>;
}
