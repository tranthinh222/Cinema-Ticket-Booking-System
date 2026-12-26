import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Film, Plus, X } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router";
import { api } from "@/lib/api-client";
import { movieStatuses, safeMovieImageUrl } from "@/lib/movie-catalog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";

const selectClass = "min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";
const statusClasses = { now_showing: "bg-emerald-100 text-emerald-950", coming_soon: "bg-sky-100 text-sky-950", ended: "bg-muted text-muted-foreground" };
const ratingClasses = { P: "bg-emerald-100 text-emerald-950", K: "bg-blue-100 text-blue-950", T13: "bg-amber-100 text-amber-950", T16: "bg-orange-100 text-orange-950", T18: "bg-red-100 text-red-950" };

function thumbnail(url) {
  const safe = safeMovieImageUrl(url);
  if (!safe) return null;
  const parsed = new URL(safe);
  if (parsed.hostname === "res.cloudinary.com") parsed.pathname = parsed.pathname.replace("/image/upload/", "/image/upload/w_96,h_144,c_fill,f_auto,q_auto/");
  return parsed.href;
}

export function Component() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get("page")) || 1);
  const status = params.get("status") ?? "";
  const sort = params.get("sort") ?? "release_date";
  const search = params.get("q") ?? "";
  const [queryText, setQueryText] = useState(search);
  const searchTimer = useRef(null);
  useEffect(() => {
    const syncBack = () => setQueryText(new URLSearchParams(window.location.search).get("q") ?? "");
    window.addEventListener("popstate", syncBack);
    return () => { window.removeEventListener("popstate", syncBack); clearTimeout(searchTimer.current); };
  }, []);

  function update(changes, replace = false) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) {
        if (value === "" || value == null) next.delete(key);
        else next.set(key, String(value));
      }
      return next;
    }, { replace });
  }

  function changeSearch(value) {
    setQueryText(value);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => update({ q: value.trim(), page: "" }, true), 250);
  }

  const query = new URLSearchParams({ page, limit: 10, sort, order: sort === "title" ? "asc" : "desc" });
  if (status) query.set("status", status);
  if (search) query.set("q", search);
  const movies = useQuery({ queryKey: ["movies", "admin", query.toString()], queryFn: ({ signal }) => api(`/movies?${query}`, { signal }) });
  const notice = location.state?.notice;

  return <section className="mt-4 flex flex-col gap-5">
    <title>Phim | StarReel Quản trị</title>
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-3xl font-bold tracking-tight">Quản lý phim</h1><p className="mt-1 text-sm text-muted-foreground">Xem, thêm và cập nhật phim trong danh mục.</p></div><Button asChild><Link to={`new${location.search}`}><Plus aria-hidden="true" data-icon="inline-start" />Thêm phim</Link></Button></header>
    {notice && <p role="status" className="rounded-lg bg-secondary p-3 text-sm text-secondary-foreground">{notice}</p>}
    <div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3">
      <div className="relative"><label htmlFor="admin-movie-search" className="mb-1 block text-sm font-medium">Tìm tên phim</label><input id="admin-movie-search" type="search" value={queryText} onChange={(event) => changeSearch(event.target.value)} maxLength={100} placeholder="Tìm tên phim…" className={`${selectClass} pr-10`} />{queryText && <button type="button" aria-label="Xóa tìm kiếm" className="absolute bottom-0 right-0 flex size-11 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-ring" onClick={() => { clearTimeout(searchTimer.current); setQueryText(""); update({ q: "", page: "" }, true); }}><X aria-hidden="true" className="size-4" /></button>}</div>
      <label className="text-sm font-medium">Trạng thái<select value={status} onChange={(event) => update({ status: event.target.value, page: "" })} className={`${selectClass} mt-1`}><option value="">Tất cả</option>{Object.entries(movieStatuses).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
      <label className="text-sm font-medium">Sắp xếp<select value={sort} onChange={(event) => update({ sort: event.target.value, page: "" })} className={`${selectClass} mt-1`}><option value="release_date">Khởi chiếu mới nhất</option><option value="title">Tên phim A–Z</option><option value="created_at">Mới tạo</option></select></label>
    </div>
    {movies.isPending ? <div role="status" aria-label="Đang tải danh sách phim" className="flex flex-col gap-3">{[0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-16" />)}</div>
      : movies.isError ? <p role="alert" className="rounded-xl border bg-card p-5">Chưa tải được danh sách phim. <Button variant="link" onClick={() => movies.refetch()}>Thử lại</Button></p>
        : movies.data.data.length ? <>
          <p role="status" className="text-sm text-muted-foreground">Hiển thị {(page - 1) * 10 + 1}–{Math.min(page * 10, movies.data.pagination.total)} / {movies.data.pagination.total} phim{search ? ` cho “${search}”` : ""}.</p>
          <div role="region" aria-label="Bảng quản lý phim" tabIndex={0} className="overflow-x-auto rounded-xl border bg-card focus-visible:outline-2 focus-visible:outline-ring"><table className="w-full min-w-[48rem] text-left text-sm"><caption className="sr-only">Danh sách phim trong hệ thống</caption><thead className="bg-muted text-muted-foreground"><tr><th scope="col" className="p-3">Phim</th><th scope="col" className="p-3">Trạng thái</th><th scope="col" className="p-3">Thể loại</th><th scope="col" className="p-3">Khởi chiếu</th><th scope="col" className="p-3">Thao tác</th></tr></thead><tbody className="divide-y">{movies.data.data.map((movie) => <tr key={movie.id} className="hover:bg-muted/40"><th scope="row" className="p-3 font-medium"><div className="flex items-center gap-3">{thumbnail(movie.poster_url) ? <img src={thumbnail(movie.poster_url)} alt="" loading="lazy" width="40" height="56" className="h-14 w-10 rounded object-cover" /> : <div className="flex h-14 w-10 items-center justify-center rounded bg-muted"><Film aria-hidden="true" className="size-5 text-muted-foreground" /></div>}<div className="min-w-0"><Link to={`${movie.slug}/edit${location.search}`} className="hover:underline">{movie.title}</Link><p className="mt-1 text-xs font-normal text-muted-foreground"><span className={`rounded px-1.5 py-0.5 font-semibold ${ratingClasses[movie.age_rating] ?? "bg-muted"}`}>{movie.age_rating}</span><span className="ml-2">{movie.duration_minutes} phút</span></p></div></div></th><td className="p-3"><span className={`inline-block rounded px-2 py-1 text-xs font-medium ${statusClasses[movie.status] ?? "bg-muted"}`}>{movieStatuses[movie.status] ?? movie.status}</span></td><td className="p-3"><div className="flex flex-wrap gap-1">{movie.genres.slice(0, 2).map((genre) => <span key={genre.id} className="rounded bg-muted px-2 py-1 text-xs" title={movie.genres.map((item) => item.name).join(", ")}>{genre.name}</span>)}{movie.genres.length > 2 && <span className="rounded bg-muted px-2 py-1 text-xs" title={movie.genres.slice(2).map((item) => item.name).join(", ")}>+{movie.genres.length - 2}</span>}</div></td><td className="p-3 tabular-nums whitespace-nowrap">{movie.release_date ? movie.release_date.split("-").reverse().join("/") : "Chưa có"}</td><td className="p-3"><Button asChild variant="outline"><Link to={`${movie.slug}/edit${location.search}`} aria-label={`Sửa phim ${movie.title}`}>Sửa</Link></Button></td></tr>)}</tbody></table></div>
          <nav aria-label="Phân trang quản lý phim" className="flex items-center justify-center gap-3"><Button variant="outline" disabled={page <= 1} onClick={() => update({ page: page - 1 })}>Trang trước</Button><span className="text-sm tabular-nums">Trang {page} / {movies.data.pagination.totalPages}</span><Button variant="outline" disabled={page >= movies.data.pagination.totalPages} onClick={() => update({ page: page + 1 })}>Trang sau</Button></nav>
        </> : <Empty className="min-h-64 border bg-card"><EmptyHeader><EmptyMedia variant="icon"><Film aria-hidden="true" /></EmptyMedia><EmptyTitle>Chưa có phim phù hợp</EmptyTitle><EmptyDescription>Thử bỏ bộ lọc hoặc thêm phim mới.</EmptyDescription></EmptyHeader></Empty>}
  </section>;
}
