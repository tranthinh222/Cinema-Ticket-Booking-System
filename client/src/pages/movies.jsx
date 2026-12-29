import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
import { Activity, ArrowUpDown, ChevronDown, Clapperboard, Film, ShieldCheck, Tags, X } from "lucide-react";
import { Popover } from "radix-ui";
import { cn } from "@/lib/utils";
import { useSearchParams } from "react-router";
import { api } from "@/lib/api-client";
import { ageRatings, movieStatuses } from "@/lib/movie-catalog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { MovieCard } from "@/components/movies/movie-card";
import { MovieSearch } from "@/components/movies/movie-search";
import { SelectField } from "@/components/ui/select-field";

const selectClass = "min-h-11 w-full rounded-lg border border-input bg-background/60 px-3 text-sm";
const fieldLabel = "flex flex-col gap-1.5 text-sm font-medium";
const labelIcon = "flex items-center gap-1.5 [&_svg]:size-4 [&_svg]:text-[#ff9f5a]";
const quickStatuses = [["", "Tất cả phim"], ["now_showing", "Đang chiếu"], ["coming_soon", "Sắp chiếu"]];
const sortOptions = {
  newest: ["release_date", "desc"],
  upcoming: ["release_date", "asc"],
  title: ["title", "asc"],
};

export function Component() {
  const [params, setParams] = useSearchParams();
  const latestParams = useRef(params);
  useLayoutEffect(() => { latestParams.current = params; }, [params]);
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
    const next = new URLSearchParams(latestParams.current);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    latestParams.current = next;
    setParams(next);
  }

  function toggleGenre(slug) {
    const next = new URLSearchParams(latestParams.current);
    const selected = [...new Set(next.getAll("genre"))].slice(0, 10);
    next.delete("genre");
    const values = selected.includes(slug)
      ? selected.filter((value) => value !== slug)
      : [...selected, slug].slice(0, 10);
    for (const value of values) next.append("genre", value);
    next.delete("page");
    latestParams.current = next;
    setParams(next);
  }

  function clearFilters() {
    const next = new URLSearchParams();
    latestParams.current = next;
    setParams(next);
  }

  const genreNames = new Map((genres.data?.data ?? []).map(({ slug, name }) => [slug, name]));
  const activeFilters = [
    ...(q ? [{ label: `Tìm: ${q}`, key: "q" }] : []),
    ...(status ? [{ label: movieStatuses[status] ?? status, key: "status" }] : []),
    ...selectedGenres.map((slug) => ({ label: genreNames.get(slug) ?? slug, key: "genre", value: slug })),
    ...(age ? [{ label: `Độ tuổi: ${age}`, key: "age_rating" }] : []),
  ];

  return <section className="flex flex-col gap-7">
    <title>Phim | StarReel</title>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-4">
        <span aria-hidden="true" className="hidden size-14 shrink-0 place-items-center rounded-2xl text-[#2a0a1c] shadow-lg shadow-[#ff6b9d]/25 [background-image:var(--brand-gradient)] sm:grid">
          <Clapperboard className="size-7" />
        </span>
        <header className="space-y-1"><h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Khám phá phim</h1><p className="text-sm text-muted-foreground">Tìm phim theo tên, thể loại và trạng thái chiếu.</p></header>
      </div>
      <div role="group" aria-label="Lọc nhanh theo trạng thái chiếu" className="flex gap-1 rounded-full bg-white/5 p-1 ring-1 ring-white/10">
        {quickStatuses.map(([value, label]) => {
          const active = status === value;
          return <button key={value || "all"} type="button" aria-pressed={active} onClick={() => update("status", value)}
            className={cn("min-h-11 cursor-pointer rounded-full px-4 text-sm font-medium transition",
              active ? "font-semibold text-[#2a0a1c] shadow-md shadow-[#ff6b9d]/25 [background-image:var(--brand-gradient)]" : "text-muted-foreground hover:bg-white/10 hover:text-foreground")}>{label}</button>;
        })}
      </div>
    </div>
    <div className="relative z-10 flex flex-col gap-4 rounded-2xl border bg-card/80 p-4 shadow-lg shadow-black/20 backdrop-blur sm:p-5">
    <MovieSearch key={q} initialValue={q} onSearch={(value) => update("q", value)} />
    <fieldset className="grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2 lg:grid-cols-4"><legend className="sr-only">Bộ lọc phim</legend>
      <label className={fieldLabel}><span className={labelIcon}><Activity aria-hidden="true" />Trạng thái</span>
        <SelectField className={selectClass} value={status} onChange={(e) => update("status", e.target.value)}><option value="">Tất cả</option>{Object.entries(movieStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
      </label>
      <div className={fieldLabel}><span className={labelIcon}><Tags aria-hidden="true" />Thể loại</span>
        <Popover.Root><Popover.Trigger asChild><button type="button" aria-label={`Thể loại: ${selectedGenres.length ? `${selectedGenres.length} thể loại đã chọn` : "Tất cả thể loại"}`} className={cn(selectClass, "flex cursor-pointer items-center justify-between gap-2 text-left focus-visible:outline-2 focus-visible:outline-ring")}>
          <span className="truncate">{selectedGenres.length ? `${selectedGenres.length} thể loại đã chọn` : "Tất cả thể loại"}</span><ChevronDown aria-hidden="true" className="size-4 shrink-0" />
        </button></Popover.Trigger>
          <Popover.Portal><Popover.Content aria-label="Lọc thể loại" align="start" sideOffset={4} collisionPadding={8} className="z-50 max-h-64 w-[var(--radix-popover-trigger-width)] min-w-48 overflow-y-auto rounded-lg border bg-popover p-2 text-popover-foreground shadow-lg">
            {genres.isPending ? <p role="status" className="p-2">Đang tải thể loại…</p> : genres.data?.data.toSorted((a, b) => a.name.localeCompare(b.name, "vi")).map((item) => (
              <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-2 hover:bg-muted"><input type="checkbox" checked={selectedGenres.includes(item.slug)} onChange={() => toggleGenre(item.slug)} disabled={!selectedGenres.includes(item.slug) && selectedGenres.length >= 10} />{item.name}</label>
            ))}
          </Popover.Content></Popover.Portal>
        </Popover.Root>
      </div>
      <label className={fieldLabel}><span className={labelIcon}><ShieldCheck aria-hidden="true" />Độ tuổi</span>
        <SelectField className={selectClass} value={age} onChange={(e) => update("age_rating", e.target.value)}><option value="">Tất cả</option>{ageRatings.map((value) => <option key={value} value={value}>{value}</option>)}</SelectField>
      </label>
      <label className={fieldLabel}><span className={labelIcon}><ArrowUpDown aria-hidden="true" />Sắp xếp theo</span>
        <SelectField className={selectClass} value={sort} onChange={(e) => update("sort", e.target.value)}><option value="newest">Mới khởi chiếu</option><option value="upcoming">Khởi chiếu gần nhất</option><option value="title">Tên A–Z</option></SelectField>
      </label>
      {genres.isError && <p role="alert" className="text-sm text-destructive sm:col-span-2 lg:col-span-4">Chưa tải được thể loại. <Button variant="link" onClick={() => genres.refetch()}>Thử lại</Button></p>}
    </fieldset>
    </div>
    {activeFilters.length > 0 && <div className="flex flex-wrap items-center gap-2" aria-label="Bộ lọc đang áp dụng"><span className="text-sm text-muted-foreground">Đang lọc:</span>{activeFilters.map((filter) => <Button key={filter.label} variant="outline" size="sm" onClick={() => filter.key === "genre" ? toggleGenre(filter.value) : update(filter.key, "")}>{filter.label}<X aria-hidden="true" /></Button>)}<Button variant="link" onClick={clearFilters}>Xóa tất cả bộ lọc</Button></div>}
    {movies.isPending ? <div role="status" aria-label="Đang tải phim" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 8 }, (_, n) => <Skeleton key={n} className="aspect-[2/3]" />)}</div>
      : movies.isError ? <div role="alert" className="rounded-xl border bg-card p-6">Không tải được danh sách phim. <Button variant="link" onClick={() => movies.refetch()}>Thử lại</Button></div>
        : movies.data.data.length ? <>
          <p role="status" className="flex w-fit items-center gap-2 rounded-full bg-white/5 px-3 py-1.5 text-sm text-muted-foreground ring-1 ring-white/10"><Film aria-hidden="true" className="size-4 text-[#ff8fb3]" /><span>Có <strong className="text-foreground">{movies.data.pagination.total}</strong> phim phù hợp.</span></p>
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
        </> : <Empty className="min-h-72 border bg-card"><EmptyHeader><EmptyMedia variant="icon"><Film aria-hidden="true" /></EmptyMedia><EmptyTitle>Chưa tìm thấy phim</EmptyTitle><EmptyDescription>Thử tên phim khác hoặc bỏ bớt bộ lọc để xem thêm kết quả.</EmptyDescription></EmptyHeader><EmptyContent><Button variant="outline" onClick={clearFilters}>Xóa bộ lọc</Button></EmptyContent></Empty>}
  </section>;
}
