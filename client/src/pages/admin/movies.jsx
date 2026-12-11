import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Film, Plus } from "lucide-react";
import { Link } from "react-router";
import { api } from "@/lib/api-client";
import { movieStatuses } from "@/lib/movie-catalog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { MovieEditor } from "./movie-editor";

const selectClass = "min-h-11 rounded-lg border border-input bg-card px-3 text-sm";

export function Component() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("release_date");
  const [search, setSearch] = useState("");
  const [queryText, setQueryText] = useState("");
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const genres = useQuery({ queryKey: ["genres", "all"], queryFn: ({ signal }) => api("/genres?limit=100", { signal }) });
  const params = new URLSearchParams({ page, limit: 10, sort, order: sort === "title" ? "asc" : "desc" });
  if (status) params.set("status", status);
  if (search) params.set("q", search);
  const movies = useQuery({ queryKey: ["movies", "admin", params.toString()], queryFn: ({ signal }) => api(`/movies?${params}`, { signal }) });

  return <section className="mt-4 flex flex-col gap-5">
    <title>Phim | Quản trị Cinema</title>
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-3xl font-bold tracking-tight">Quản lý phim</h1><p className="mt-1 text-sm text-muted-foreground">Xem, thêm và cập nhật phim trong danh mục.</p></div><Button onClick={() => { setEditing({}); setNotice(""); }} disabled={genres.isPending || genres.isError}><Plus aria-hidden="true" data-icon="inline-start" />Thêm phim</Button></header>
    {notice && <p role="status" className="rounded-lg bg-secondary p-3 text-sm text-secondary-foreground">{notice}</p>}
    {genres.isError && <p role="alert" className="rounded-lg border p-3">Không tải được thể loại nên chưa thể chỉnh sửa phim. <Button variant="link" onClick={() => genres.refetch()}>Thử lại</Button></p>}
    {editing && <MovieEditor key={editing.id ?? "new"} movie={editing.id ? editing : null} genres={genres.data?.data ?? []} onClose={() => setEditing(null)} onSaved={setNotice} />}
    <div className="flex flex-wrap gap-3 rounded-xl border bg-card p-4">
      <form role="search" onSubmit={(event) => { event.preventDefault(); setSearch(queryText.trim()); setPage(1); }} className="flex min-w-0 flex-1 gap-2"><label htmlFor="admin-movie-search" className="sr-only">Tìm phim theo tên</label><input id="admin-movie-search" type="search" value={queryText} onChange={(event) => setQueryText(event.target.value)} maxLength={100} placeholder="Tìm tên phim…" className={`${selectClass} min-w-36 flex-1`} /><Button type="submit" variant="outline">Tìm</Button></form>
      <label className="flex items-center gap-2 text-sm">Trạng thái<select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className={selectClass}><option value="">Tất cả</option>{Object.entries(movieStatuses).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
      <label className="flex items-center gap-2 text-sm">Sắp xếp<select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }} className={selectClass}><option value="release_date">Ngày khởi chiếu</option><option value="title">Tên phim</option><option value="created_at">Mới tạo</option></select></label>
    </div>
    {movies.isPending ? <div role="status" aria-label="Đang tải danh sách phim" className="flex flex-col gap-3">{[0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-16" />)}</div>
      : movies.isError ? <p role="alert" className="rounded-xl border bg-card p-5">Chưa tải được danh sách phim. <Button variant="link" onClick={() => movies.refetch()}>Thử lại</Button></p>
        : movies.data.data.length ? <>
          <p role="status" className="text-sm text-muted-foreground">Có {movies.data.pagination.total} phim.</p>
          <div className="overflow-x-auto rounded-xl border bg-card"><table className="w-full min-w-[40rem] text-left text-sm"><caption className="sr-only">Danh sách phim trong hệ thống</caption><thead className="bg-muted text-muted-foreground"><tr><th scope="col" className="p-3">Phim</th><th scope="col" className="p-3">Trạng thái</th><th scope="col" className="p-3">Thể loại</th><th scope="col" className="p-3">Khởi chiếu</th><th scope="col" className="p-3">Thao tác</th></tr></thead><tbody className="divide-y">{movies.data.data.map((movie) => <tr key={movie.id}><th scope="row" className="p-3 font-medium"><div className="flex items-center gap-3">{movie.poster_url ? <img src={movie.poster_url} alt="" loading="lazy" className="h-14 w-10 rounded object-cover" /> : <Film aria-hidden="true" className="size-8 text-muted-foreground" />}<div className="min-w-0"><Link to={`/movies/${movie.slug}`} className="hover:underline">{movie.title}</Link><p className="text-xs font-normal text-muted-foreground">{movie.age_rating} · {movie.duration_minutes} phút</p></div></div></th><td className="p-3">{movieStatuses[movie.status] ?? movie.status}</td><td className="p-3">{movie.genres.map((genre) => genre.name).join(", ")}</td><td className="p-3 tabular-nums">{movie.release_date ? movie.release_date.split("-").reverse().join("/") : "Chưa có"}</td><td className="p-3"><Button variant="outline" onClick={() => { setEditing(movie); setNotice(""); }} disabled={genres.isPending || genres.isError} aria-label={`Sửa phim ${movie.title}`}>Sửa</Button></td></tr>)}</tbody></table></div>
          <nav aria-label="Phân trang quản lý phim" className="flex items-center justify-center gap-3"><Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</Button><span className="text-sm tabular-nums">Trang {page} / {movies.data.pagination.totalPages}</span><Button variant="outline" disabled={page >= movies.data.pagination.totalPages} onClick={() => setPage(page + 1)}>Trang sau</Button></nav>
        </> : <Empty className="min-h-64 border bg-card"><EmptyHeader><EmptyMedia variant="icon"><Film aria-hidden="true" /></EmptyMedia><EmptyTitle>Chưa có phim phù hợp</EmptyTitle><EmptyDescription>Thử bỏ bộ lọc hoặc thêm phim mới.</EmptyDescription></EmptyHeader></Empty>}
  </section>;
}
