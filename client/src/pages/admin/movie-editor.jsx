import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { adminRequest } from "@/lib/session";
import { ageRatings, movieErrorMessage, movieStatuses } from "@/lib/movie-catalog";

const inputClass = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm";
const labelClass = "flex min-w-0 flex-col gap-1 text-sm font-medium";

function readMovie(form) {
  const data = new FormData(form);
  const genre_ids = data.getAll("genre_ids").map(Number);
  if (!genre_ids.length) throw new Error("Hãy chọn ít nhất một thể loại.");
  const nullable = (name) => data.get(name).trim() || null;
  for (const name of ["poster_url", "trailer_url"]) {
    const value = nullable(name);
    if (value && !/^https?:\/\//i.test(value)) throw new Error("URL poster và trailer phải bắt đầu bằng HTTP hoặc HTTPS.");
  }
  return {
    title: data.get("title").trim(),
    slug: data.get("slug").trim(),
    description: nullable("description"),
    duration_minutes: Number(data.get("duration_minutes")),
    age_rating: data.get("age_rating"),
    release_date: nullable("release_date"),
    status: data.get("status"),
    poster_url: nullable("poster_url"),
    trailer_url: nullable("trailer_url"),
    director: nullable("director"),
    cast_members: nullable("cast_members"),
    language: nullable("language"),
    genre_ids,
  };
}

export function MovieEditor({ movie, genres, onClose, onSaved }) {
  const titleRef = useRef(null);
  const [validation, setValidation] = useState("");
  const queryClient = useQueryClient();
  useEffect(() => { titleRef.current?.focus(); }, []);
  const mutation = useMutation({
    mutationFn: (body) => adminRequest(movie ? `/movies/${movie.id}` : "/movies", { method: movie ? "PATCH" : "POST", body }),
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["movies"] }),
        queryClient.invalidateQueries({ queryKey: ["movie"] }),
        queryClient.invalidateQueries({ queryKey: ["movie-autocomplete"] }),
      ]);
      onSaved(movie ? `Đã cập nhật phim “${saved.title}”.` : `Đã thêm phim “${saved.title}”.`);
      onClose();
    },
  });

  function submit(event) {
    event.preventDefault();
    setValidation("");
    try { mutation.mutate(readMovie(event.currentTarget)); }
    catch (error) { setValidation(error.message); }
  }

  return <form aria-labelledby="movie-editor-title" onSubmit={submit} className="flex flex-col gap-5 rounded-xl border bg-card p-4 sm:p-6">
    <h2 id="movie-editor-title" ref={titleRef} tabIndex={-1} className="text-xl font-semibold">{movie ? `Sửa phim: ${movie.title}` : "Thêm phim"}</h2>
    <fieldset disabled={mutation.isPending} className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>Tên phim *<input name="title" required maxLength={255} defaultValue={movie?.title ?? ""} className={inputClass} /></label>
      <label className={labelClass}>Mã phim (slug) *<input name="slug" required maxLength={160} pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Dùng chữ thường không dấu, số và dấu gạch nối." defaultValue={movie?.slug ?? ""} className={inputClass} /><span className="text-xs font-normal text-muted-foreground">Chữ thường không dấu, số và dấu gạch nối.</span></label>
      <label className={labelClass}>Thời lượng (phút) *<input name="duration_minutes" type="number" min="1" step="1" required defaultValue={movie?.duration_minutes ?? ""} className={inputClass} /></label>
      <label className={labelClass}>Phân loại độ tuổi *<select name="age_rating" defaultValue={movie?.age_rating ?? "P"} className={inputClass}>{ageRatings.map((rating) => <option key={rating} value={rating}>{rating}</option>)}</select></label>
      <label className={labelClass}>Trạng thái chiếu<select name="status" defaultValue={movie?.status ?? "coming_soon"} className={inputClass}>{Object.entries(movieStatuses).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
      <label className={labelClass}>Ngày khởi chiếu<input name="release_date" type="date" defaultValue={movie?.release_date ?? ""} className={inputClass} /></label>
      <fieldset className="rounded-lg border p-3 sm:col-span-2"><legend className="px-1 text-sm font-medium">Thể loại *</legend><div className="grid gap-2 sm:grid-cols-3">{genres.map((genre) => <label key={genre.id} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="genre_ids" value={genre.id} defaultChecked={movie?.genres?.some((item) => item.id === genre.id)} className="size-4 accent-primary" />{genre.name}</label>)}</div></fieldset>
      <label className={`${labelClass} sm:col-span-2`}>Mô tả<textarea name="description" rows={4} defaultValue={movie?.description ?? ""} className={inputClass} /></label>
      <label className={labelClass}>URL poster<input name="poster_url" type="url" defaultValue={movie?.poster_url ?? ""} placeholder="https://…" className={inputClass} /></label>
      <label className={labelClass}>URL trailer<input name="trailer_url" type="url" defaultValue={movie?.trailer_url ?? ""} placeholder="https://…" className={inputClass} /></label>
      <label className={labelClass}>Đạo diễn<input name="director" defaultValue={movie?.director ?? ""} className={inputClass} /></label>
      <label className={labelClass}>Ngôn ngữ<input name="language" defaultValue={movie?.language ?? ""} className={inputClass} /></label>
      <label className={`${labelClass} sm:col-span-2`}>Diễn viên<textarea name="cast_members" rows={2} defaultValue={movie?.cast_members ?? ""} className={inputClass} /></label>
    </fieldset>
    {(validation || mutation.isError) && <p role="alert" className="text-sm text-destructive">{validation || movieErrorMessage(mutation.error)}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={mutation.isPending || !genres.length}>{mutation.isPending ? "Đang lưu…" : movie ? "Lưu thay đổi" : "Thêm phim"}</Button><Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>Hủy</Button></div>
  </form>;
}
