import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DatePickerField } from "@/components/admin/date-picker-field";
import { Button } from "@/components/ui/button";
import { adminRequest } from "@/lib/session";
import { adminToast } from "@/components/ui/admin-toast";
import { ageRatings, movieErrorMessage, movieStatuses, safeMovieImageUrl } from "@/lib/movie-catalog";
import { displayDay, parseDisplayDay, vietnamToday } from "@/lib/report-utils";
import { slugify } from "@/lib/slugify";
import { SelectField } from "@/components/ui/select-field";

const inputClass = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring";
const labelClass = "flex min-w-0 flex-col gap-1 text-sm font-medium";
const sectionClass = "rounded-xl border bg-card p-4 sm:p-5";
const collator = new Intl.Collator("vi", { sensitivity: "base" });

function initialDraft(movie) {
  return {
    title: movie?.title ?? "", slug: movie?.slug ?? "",
    duration_minutes: String(movie?.duration_minutes ?? ""), age_rating: movie?.age_rating ?? "",
    status: movie?.status ?? "coming_soon", release_date: movie?.release_date ? displayDay(movie.release_date) : "",
    description: movie?.description ?? "", poster_url: movie?.poster_url ?? "", trailer_url: movie?.trailer_url ?? "",
    director: movie?.director ?? "", cast_members: movie?.cast_members ?? "", language: movie?.language ?? "",
    genre_ids: movie?.genres?.map(({ id }) => id) ?? [],
  };
}

function youtubeId(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase();
    const id = host === "youtu.be" ? url.pathname.slice(1)
      : ["youtube.com", "www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com"].includes(host)
        ? url.searchParams.get("v") ?? url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{11})/)?.[1]
        : null;
    return /^[\w-]{11}$/.test(id ?? "") ? id : null;
  } catch { return null; }
}

function validateDraft(draft) {
  const errors = {};
  const duration = Number(draft.duration_minutes);
  if (!draft.title.trim()) errors.title = "Hãy nhập tên phim.";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug)) errors.slug = "Mã phim chỉ dùng chữ thường không dấu, số và dấu gạch nối.";
  if (!Number.isInteger(duration) || duration <= 0) errors.duration_minutes = "Nhập thời lượng lớn hơn 0 phút.";
  if (!ageRatings.includes(draft.age_rating)) errors.age_rating = "Hãy chọn độ tuổi phù hợp.";
  if (!draft.genre_ids.length) errors.genre_ids = "Hãy chọn ít nhất một thể loại.";
  const releaseDate = draft.release_date ? parseDisplayDay(draft.release_date) : null;
  if (draft.release_date && !releaseDate) errors.release_date = "Nhập ngày hợp lệ theo định dạng dd/mm/yyyy.";
  for (const key of ["poster_url", "trailer_url"]) {
    if (draft[key] && !safeMovieImageUrl(draft[key])) errors[key] = "URL phải bắt đầu bằng HTTP hoặc HTTPS.";
  }
  const trailerId = youtubeId(draft.trailer_url);
  if (draft.trailer_url && /(?:youtube\.com|youtu\.be)/i.test(draft.trailer_url) && !trailerId) errors.trailer_url = "Liên kết YouTube không có mã video hợp lệ.";
  const nullable = (value) => value.trim() || null;
  return { errors, body: {
    title: draft.title.trim(), slug: draft.slug.trim(), duration_minutes: duration,
    age_rating: draft.age_rating, status: draft.status, release_date: releaseDate,
    description: nullable(draft.description), poster_url: nullable(draft.poster_url),
    trailer_url: trailerId ? `https://www.youtube.com/embed/${trailerId}` : nullable(draft.trailer_url),
    director: nullable(draft.director), cast_members: nullable(draft.cast_members), language: nullable(draft.language),
    genre_ids: draft.genre_ids,
  } };
}

export function MovieEditor({ movie, genres, onClose, onSaved, onDirtyChange }) {
  const [initial] = useState(() => initialDraft(movie));
  const [draft, setDraft] = useState(initial);
  const [slugEdited, setSlugEdited] = useState(Boolean(movie));
  const [errors, setErrors] = useState({});
  const [posterFailed, setPosterFailed] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const queryClient = useQueryClient();
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const mutation = useMutation({
    mutationFn: (body) => adminRequest(movie ? `/movies/${movie.id}` : "/movies", { method: movie ? "PATCH" : "POST", body }),
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["movies"] }),
        queryClient.invalidateQueries({ queryKey: ["movie"] }),
        queryClient.invalidateQueries({ queryKey: ["movie-autocomplete"] }),
      ]);
      onSaved(movie ? `Đã cập nhật phim “${saved.title}”.` : `Đã thêm phim “${saved.title}”.`);
    },
    onError: (error) => adminToast.error(movieErrorMessage(error)),
  });

  function change(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: "" }));
  }

  function submit(event) {
    event.preventDefault();
    if (mutation.isPending) return;
    const result = validateDraft(draft);
    setErrors(result.errors);
    const first = Object.keys(result.errors)[0];
    if (first) {
      document.getElementById(`movie-${first}`)?.focus();
      return;
    }
    mutation.mutate(result.body);
  }

  const poster = !posterFailed && safeMovieImageUrl(draft.poster_url);
  const trailer = youtubeId(draft.trailer_url);
  const releaseDate = parseDisplayDay(draft.release_date);
  const statusWarning = draft.status === "coming_soon" && releaseDate && releaseDate < vietnamToday();
  const sortedGenres = [...genres].sort((a, b) => collator.compare(a.name, b.name));
  const duration = Number(draft.duration_minutes);

  return <form aria-label={movie ? `Sửa phim ${movie.title}` : "Thêm phim"} onSubmit={submit} noValidate className="mt-4">
    <header className="sticky top-18 z-20 mb-5 flex flex-col gap-3 rounded-xl border bg-card/95 px-4 py-3 shadow-sm backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="min-w-0"><h1 className="line-clamp-2 text-2xl font-bold tracking-tight sm:text-3xl">{movie ? `Sửa phim: ${movie.title}` : "Thêm phim"}</h1><p className="text-sm text-muted-foreground">Điền thông tin để hiển thị phim trong danh mục.</p></div>
      <div className="flex shrink-0 justify-end gap-2"><Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>Hủy</Button><Button type="submit" disabled={mutation.isPending || !genres.length || (Boolean(movie) && !dirty)}>{mutation.isPending ? "Đang lưu…" : movie ? "Lưu thay đổi" : "Thêm phim"}</Button></div>
    </header>
    <fieldset disabled={mutation.isPending} className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 space-y-5">
        <section className={sectionClass}><h2 className="mb-4 text-lg font-semibold">Thông tin cơ bản</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="movie-title" className={labelClass}>Tên phim<input id="movie-title" autoFocus required maxLength={255} value={draft.title} onChange={(event) => { const title = event.target.value; change("title", title); if (!slugEdited) change("slug", slugify(title)); }} className={inputClass} /></label>{errors.title && <p role="alert" className="mt-1 text-sm text-destructive">{errors.title}</p>}</div>
            <div><label htmlFor="movie-slug" className={labelClass}>Mã phim (slug)<input id="movie-slug" required maxLength={160} value={draft.slug} onChange={(event) => { setSlugEdited(true); change("slug", event.target.value); }} className={inputClass} /></label>{errors.slug ? <p role="alert" className="mt-1 text-sm text-destructive">{errors.slug}</p> : <p className="mt-1 text-sm text-muted-foreground">/movies/{draft.slug || "..."}{movie ? " · Đổi mã sẽ làm thay đổi URL trang phim." : ""}</p>}</div>
            <div><label htmlFor="movie-duration_minutes" className={labelClass}>Thời lượng (phút)<input id="movie-duration_minutes" type="number" min="1" step="1" placeholder="Ví dụ: 150" value={draft.duration_minutes} onChange={(event) => change("duration_minutes", event.target.value)} className={inputClass} /></label>{errors.duration_minutes ? <p role="alert" className="mt-1 text-sm text-destructive">{errors.duration_minutes}</p> : Number.isInteger(duration) && duration > 0 && <p className="mt-1 text-sm text-muted-foreground">≈ {Math.floor(duration / 60)} giờ {duration % 60} phút</p>}</div>
            <div><label htmlFor="movie-age_rating" className={labelClass}>Phân loại độ tuổi<SelectField id="movie-age_rating" value={draft.age_rating} onChange={(event) => change("age_rating", event.target.value)} className={inputClass}><option value="">Chọn độ tuổi</option>{ageRatings.map((rating) => <option key={rating} value={rating}>{rating}</option>)}</SelectField></label>{errors.age_rating && <p role="alert" className="mt-1 text-sm text-destructive">{errors.age_rating}</p>}</div>
          </div>
        </section>
        <section className={sectionClass}><h2 className="mb-3 text-lg font-semibold">Thể loại và nội dung</h2>
          <fieldset id="movie-genre_ids" tabIndex={-1} className="rounded-lg border p-3"><legend className="px-1 text-sm font-medium">Thể loại · Đã chọn {draft.genre_ids.length}</legend><div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">{sortedGenres.map((genre) => <label key={genre.id} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.genre_ids.includes(genre.id)} onChange={(event) => change("genre_ids", event.target.checked ? [...draft.genre_ids, genre.id] : draft.genre_ids.filter((id) => id !== genre.id))} className="size-4 accent-primary" />{genre.name}</label>)}</div></fieldset>
          {errors.genre_ids && <p role="alert" className="mt-1 text-sm text-destructive">{errors.genre_ids}</p>}
          <label htmlFor="movie-description" className={`${labelClass} mt-4`}>Mô tả<textarea id="movie-description" rows={5} value={draft.description} onChange={(event) => change("description", event.target.value)} className={`${inputClass} resize-y`} /></label><p className="mt-1 text-right text-xs text-muted-foreground">{draft.description.length} ký tự</p>
        </section>
        <section className={sectionClass}><h2 className="mb-4 text-lg font-semibold">Trailer</h2>
          <label htmlFor="movie-trailer_url" className={labelClass}>Liên kết video<input id="movie-trailer_url" type="url" value={draft.trailer_url} onChange={(event) => change("trailer_url", event.target.value)} placeholder="YouTube watch, youtu.be hoặc embed" className={inputClass} /></label>
          {errors.trailer_url && <p role="alert" className="mt-1 text-sm text-destructive">{errors.trailer_url}</p>}
          {trailer && <a href={`https://www.youtube.com/watch?v=${trailer}`} target="_blank" rel="noopener noreferrer" className="mt-3 block w-fit rounded-lg border p-2 text-sm hover:bg-muted"><img src={`https://img.youtube.com/vi/${trailer}/hqdefault.jpg`} alt="Ảnh xem trước trailer" loading="lazy" className="aspect-video w-48 rounded object-cover" />Xem trailer trên YouTube</a>}
        </section>
        <section className={sectionClass}><h2 className="mb-4 text-lg font-semibold">Nhân sự và ngôn ngữ</h2><div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor="movie-director" className={labelClass}>Đạo diễn<input id="movie-director" value={draft.director} onChange={(event) => change("director", event.target.value)} className={inputClass} /></label>
          <label htmlFor="movie-language" className={labelClass}>Ngôn ngữ<input id="movie-language" list="movie-languages" value={draft.language} onChange={(event) => change("language", event.target.value)} className={inputClass} /><datalist id="movie-languages">{["Tiếng Việt", "Tiếng Anh", "Tiếng Hàn", "Tiếng Nhật", "Tiếng Thái", "Tiếng Trung"].map((language) => <option key={language} value={language} />)}</datalist></label>
          <label htmlFor="movie-cast_members" className={`${labelClass} sm:col-span-2`}>Diễn viên<textarea id="movie-cast_members" rows={3} value={draft.cast_members} onChange={(event) => change("cast_members", event.target.value)} placeholder="Phân tách bằng dấu phẩy" className={inputClass} /></label>
        </div></section>
      </div>
      <div className="min-w-0 space-y-5 lg:sticky lg:top-36">
        <section className={sectionClass}><h2 className="mb-3 text-lg font-semibold">Poster</h2>
          <div className="mx-auto aspect-[2/3] w-full max-w-52 overflow-hidden rounded-lg bg-muted">{poster ? <img src={poster} alt="Xem trước poster phim" onError={() => setPosterFailed(true)} className="size-full object-cover" /> : <div className="flex size-full items-center justify-center p-4 text-center text-sm text-muted-foreground">{draft.poster_url && posterFailed ? "Không tải được ảnh poster" : "Chưa có poster"}</div>}</div>
          <label htmlFor="movie-poster_url" className={`${labelClass} mt-4`}>URL poster<input id="movie-poster_url" type="url" value={draft.poster_url} onChange={(event) => { setPosterFailed(false); change("poster_url", event.target.value); }} placeholder="https://…" className={inputClass} /></label>{errors.poster_url && <p role="alert" className="mt-1 text-sm text-destructive">{errors.poster_url}</p>}
          <p className="mt-2 text-sm text-muted-foreground">Ảnh dọc tỉ lệ 2:3. Dán URL sau khi tải ảnh lên Cloudinary.</p>
        </section>
        <section className={sectionClass}><h2 className="mb-4 text-lg font-semibold">Trạng thái và ngày khởi chiếu</h2>
          <label htmlFor="movie-status" className={labelClass}>Trạng thái<SelectField id="movie-status" value={draft.status} onChange={(event) => change("status", event.target.value)} className={inputClass}>{Object.entries(movieStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField></label>
          <div className="mt-4"><DatePickerField id="movie-release_date" label="Ngày khởi chiếu" value={draft.release_date} invalid={Boolean(errors.release_date)} onChange={(value) => change("release_date", value)} /></div>
          {errors.release_date && <p role="alert" className="mt-1 text-sm text-destructive">{errors.release_date}</p>}
          {statusWarning && <p role="status" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Ngày khởi chiếu đã qua nhưng trạng thái vẫn là “Sắp chiếu”. Hãy kiểm tra trước khi lưu.</p>}
        </section>
      </div>
    </fieldset>
  </form>;
}
