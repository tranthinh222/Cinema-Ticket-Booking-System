import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { Pencil, Plus, Tags, Trash2 } from "lucide-react";
import { api } from "@/lib/api-client";
import { slugify } from "@/lib/slugify";
import { adminRequest } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";

const inputClass = "min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm";
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function errorMessage(error, action) {
  if (error?.status === 401 || error?.status === 403) return "Phiên đăng nhập hoặc quyền quản trị không còn hiệu lực.";
  if (error?.status === 404) return "Thể loại này không còn tồn tại. Hãy tải lại danh sách.";
  if (error?.status === 409) return action === "delete"
    ? "Không thể xóa thể loại đang được phim sử dụng."
    : "Tên hoặc mã thể loại đã tồn tại.";
  if (error?.status === 400) return "Dữ liệu chưa hợp lệ. Hãy kiểm tra tên và mã thể loại.";
  return "Chưa thể thực hiện thao tác. Vui lòng thử lại.";
}

function GenreEditor({ selection, allGenres, onClose, onSaved }) {
  const { action, genre } = selection;
  const [name, setName] = useState(genre?.name ?? "");
  const [slug, setSlug] = useState(genre?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(Boolean(genre));
  const [errors, setErrors] = useState({});
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (body) => adminRequest(genre ? `/genres/${genre.id}` : "/genres", {
      method: action === "delete" ? "DELETE" : genre ? "PATCH" : "POST",
      ...(action === "delete" ? {} : { body }),
    }),
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["genres"] }),
        queryClient.invalidateQueries({ queryKey: ["movies"] }),
      ]);
      onSaved(action === "delete" ? `Đã xóa thể loại “${genre.name}”.`
        : genre ? `Đã cập nhật thể loại “${saved.name}”.` : `Đã thêm thể loại “${saved.name}”.`, saved?.id);
      onClose();
    },
    onError: (error) => {
      if (error.data?.field) setErrors((current) => ({ ...current, [error.data.field]: errorMessage(error, action) }));
    },
  });

  function validate(field, value) {
    let message = "";
    if (!value.trim()) message = field === "name" ? "Hãy nhập tên thể loại." : "Hãy nhập mã thể loại.";
    else if (field === "slug" && !slugPattern.test(value)) message = "Chỉ dùng chữ thường không dấu, số và dấu gạch nối.";
    else if (allGenres.some((item) => item.id !== genre?.id && (field === "name"
      ? item.name.localeCompare(value.trim(), "vi", { sensitivity: "base" }) === 0
      : item.slug === value.trim()))) message = field === "name" ? "Tên thể loại đã tồn tại." : "Mã thể loại đã tồn tại.";
    setErrors((current) => ({ ...current, [field]: message }));
    return !message;
  }

  function submit(event) {
    event.preventDefault();
    if (mutation.isPending) return;
    if (action === "delete") {
      if (!genre.movie_count) mutation.mutate();
      return;
    }
    const validName = validate("name", name);
    const validSlug = validate("slug", slug);
    if (validName && validSlug) mutation.mutate({ name: name.trim(), slug: slug.trim() });
  }

  const title = action === "delete" ? `Xóa thể loại “${genre.name}”?`
    : genre ? `Sửa thể loại “${genre.name}”` : "Thêm thể loại";
  return <Dialog.Root open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
      <Dialog.Content aria-describedby="genre-editor-description" className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-card p-5 shadow-xl sm:p-6">
        <Dialog.Title className="text-xl font-semibold">{title}</Dialog.Title>
        <Dialog.Description id="genre-editor-description" className="mt-1 text-sm text-muted-foreground">
          {action === "delete" ? genre.movie_count
            ? `Đang dùng cho ${genre.movie_count} phim. Hãy gỡ thể loại khỏi các phim trước khi xóa.`
            : "Thao tác này không thể hoàn tác." : "Tên và mã thể loại đều bắt buộc."}
        </Dialog.Description>
        <form aria-label={title} onSubmit={submit} noValidate className="mt-5 space-y-4">
          {action !== "delete" && <fieldset disabled={mutation.isPending} className="grid gap-4">
            <div><label htmlFor="genre-name" className="mb-1 block text-sm font-medium">Tên thể loại</label>
              <input id="genre-name" autoFocus required maxLength={100} value={name} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "genre-name-error" : undefined} onChange={(event) => { const next = event.target.value; setName(next); if (!slugEdited) setSlug(slugify(next)); setErrors((current) => ({ ...current, name: "", ...(!slugEdited && { slug: "" }) })); }} onBlur={() => validate("name", name)} className={inputClass} />
              {errors.name && <p id="genre-name-error" className="mt-1 text-sm text-destructive">{errors.name}</p>}
            </div>
            <div><label htmlFor="genre-slug" className="mb-1 block text-sm font-medium">Mã thể loại (slug)</label>
              <input id="genre-slug" required maxLength={160} value={slug} aria-invalid={Boolean(errors.slug)} aria-describedby={errors.slug ? "genre-slug-error" : "genre-slug-hint"} onChange={(event) => { setSlug(event.target.value); setSlugEdited(true); setErrors((current) => ({ ...current, slug: "" })); }} onBlur={() => validate("slug", slug)} className={inputClass} />
              {errors.slug ? <p id="genre-slug-error" className="mt-1 text-sm text-destructive">{errors.slug}</p>
                : <p id="genre-slug-hint" className="mt-1 text-sm text-muted-foreground">Xem trước: <code>/the-loai/{slug || "..."}</code>{genre ? ". Đổi mã có thể làm thay đổi URL hoặc bộ lọc đang dùng." : ""}</p>}
            </div>
          </fieldset>}
          {mutation.isError && !mutation.error.data?.field && <p role="alert" className="text-sm text-destructive">{errorMessage(mutation.error, action)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant={action === "delete" ? "destructive" : "default"} disabled={mutation.isPending || (action === "delete" && Boolean(genre.movie_count))}>
              {mutation.isPending ? "Đang xử lý…" : action === "delete" ? "Xác nhận xóa" : genre ? "Lưu thay đổi" : "Lưu thể loại"}
            </Button>
            <Dialog.Close asChild><Button type="button" variant="outline" disabled={mutation.isPending}>Hủy</Button></Dialog.Close>
          </div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function Component() {
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState("asc");
  const [selection, setSelection] = useState(null);
  const [notice, setNotice] = useState("");
  const [highlightId, setHighlightId] = useState(null);
  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => setHighlightId(null), 5000);
    return () => clearTimeout(timer);
  }, [highlightId]);
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(searchText.trim()); setPage(1); }, 250);
    return () => clearTimeout(timer);
  }, [searchText]);
  const params = new URLSearchParams({ page, limit: 10, order: sortOrder });
  if (search) params.set("q", search);
  const genres = useQuery({ queryKey: ["genres", "admin", params.toString()], queryFn: ({ signal }) => api(`/genres?${params}`, { signal }) });
  const allGenres = useQuery({ queryKey: ["genres", "admin", "all"], queryFn: async ({ signal }) => {
    const first = await api("/genres?limit=100", { signal });
    const rows = [...first.data];
    for (let currentPage = 2; currentPage <= first.pagination.totalPages; currentPage++) {
      const next = await api(`/genres?limit=100&page=${currentPage}`, { signal });
      rows.push(...next.data);
    }
    return rows;
  } });

  function open(action, genre = null) {
    setNotice("");
    setSelection({ action, genre });
  }

  return <section className="mt-4 flex flex-col gap-5">
    <title>Thể loại | StarReel Quản trị</title>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-3xl font-bold tracking-tight">Quản lý thể loại</h1><p className="mt-1 text-sm text-muted-foreground">Tổ chức thể loại dùng trong danh mục phim.</p></div>
      <Button onClick={() => open("create")} disabled={Boolean(selection)}><Plus aria-hidden="true" data-icon="inline-start" />Thêm thể loại</Button>
    </header>
    {notice && <p role="status" className="fixed bottom-4 right-4 z-40 max-w-[calc(100vw-2rem)] rounded-lg border bg-card p-3 text-sm shadow-lg">{notice}</p>}
    {selection && <GenreEditor key={`${selection.action}-${selection.genre?.id ?? "new"}`} selection={selection} allGenres={allGenres.data ?? []} onClose={() => setSelection(null)} onSaved={(message, id) => {
      setNotice(message);
      setHighlightId(id ?? null);
      if (selection.action === "delete" && genres.data?.data.length === 1 && page > 1) setPage(page - 1);
    }} />}
    <div className="flex flex-wrap items-end justify-between gap-3">
      <label className="w-full max-w-sm text-sm font-medium">Tìm thể loại
        <input type="search" maxLength={100} value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Ví dụ: hanh dong" className={`${inputClass} mt-1`} />
      </label>
      {genres.data && <span className="text-sm text-muted-foreground">{genres.data.pagination.total} thể loại{search ? " phù hợp" : ""}</span>}
    </div>
    {genres.isPending ? <div role="status" aria-label="Đang tải thể loại" className="space-y-2">{[0, 1, 2].map((n) => <Skeleton key={n} className="h-12" />)}</div>
      : genres.isError ? <p role="alert" className="rounded-xl border bg-card p-5">Không tải được danh sách thể loại. <Button variant="link" onClick={() => genres.refetch()}>Thử lại</Button></p>
        : genres.data.data.length ? <>
          <div role="region" aria-label="Danh sách thể loại" tabIndex={0} className="overflow-x-auto rounded-xl border bg-card focus-visible:outline-2 focus-visible:outline-ring">
            <table className="w-full min-w-[38rem] text-sm"><caption className="sr-only">Danh sách thể loại</caption>
              <thead className="bg-muted text-muted-foreground"><tr>
                <th scope="col" aria-sort={sortOrder === "asc" ? "ascending" : "descending"} className="px-4 py-2 text-left"><button type="button" onClick={() => { setSortOrder(sortOrder === "asc" ? "desc" : "asc"); setPage(1); }} className="min-h-8 rounded-sm text-inherit focus-visible:outline-2 focus-visible:outline-ring">Tên thể loại {sortOrder === "asc" ? "↑" : "↓"}</button></th>
                <th scope="col" className="px-4 py-2 text-left">Slug</th><th scope="col" className="px-4 py-2 text-right">Số phim</th><th scope="col" className="px-4 py-2 text-right">Thao tác</th>
              </tr></thead>
              <tbody className="divide-y">{genres.data.data.map((genre) => <tr key={genre.id} className={highlightId === genre.id ? "bg-primary/10" : undefined}>
                <th scope="row" className="px-4 py-2 text-left font-medium">{genre.name}</th>
                <td className="px-4 py-2 text-muted-foreground"><code>{genre.slug}</code></td>
                <td className="px-4 py-2 text-right tabular-nums">{genre.movie_count ?? 0}</td>
                <td className="px-4 py-1 text-right whitespace-nowrap"><Button type="button" variant="ghost" size="icon" title={`Sửa thể loại ${genre.name}`} aria-label={`Sửa thể loại ${genre.name}`} onClick={() => open("edit", genre)}><Pencil aria-hidden="true" /></Button><Button type="button" variant="ghost" size="icon" title={`Xóa thể loại ${genre.name}`} aria-label={`Xóa thể loại ${genre.name}`} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => open("delete", genre)}><Trash2 aria-hidden="true" /></Button></td>
              </tr>)}</tbody>
            </table>
          </div>
          {genres.data.pagination.totalPages > 1 && <nav aria-label="Phân trang thể loại" className="flex flex-wrap items-center justify-center gap-3">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</Button>
            <span role="status" className="text-sm tabular-nums">Trang {page} / {genres.data.pagination.totalPages}</span>
            <Button variant="outline" disabled={page >= genres.data.pagination.totalPages} onClick={() => setPage(page + 1)}>Trang sau</Button>
          </nav>}
        </> : <Empty className="min-h-56 border bg-card"><EmptyHeader><EmptyMedia variant="icon"><Tags aria-hidden="true" /></EmptyMedia><EmptyTitle>{search ? `Không tìm thấy kết quả cho “${search}”` : "Chưa có thể loại nào"}</EmptyTitle><EmptyDescription>{search ? "Thử tên khác hoặc xóa bộ lọc." : "Thêm thể loại để gắn vào phim."}</EmptyDescription>{search && <Button type="button" variant="outline" onClick={() => setSearchText("")}>Xóa bộ lọc</Button>}</EmptyHeader></Empty>}
  </section>;
}
