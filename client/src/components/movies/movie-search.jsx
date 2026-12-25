import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { api } from "@/lib/api-client";
import { movieListPath } from "@/lib/movie-catalog";
import { Button } from "@/components/ui/button";

export function MovieSearch({ initialValue = "", onSearch }) {
  const [value, setValue] = useState(initialValue);
  const [debounced, setDebounced] = useState(initialValue.trim());
  const [open, setOpen] = useState(false);
  const listId = useId();
  const formRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value.trim()), 250);
    return () => clearTimeout(timer);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event) => {
      if (!formRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  const suggestions = useQuery({
    queryKey: ["movie-autocomplete", debounced],
    queryFn: ({ signal }) => api(`/movies/autocomplete?${new URLSearchParams({ q: debounced, limit: 6 })}`, { signal }),
    enabled: debounced.length >= 2 && debounced.length <= 100,
  });
  const visible = open && value.trim().length >= 2 && value.trim() === debounced;

  function submit(event) {
    event.preventDefault();
    setOpen(false);
    if (onSearch) onSearch(value.trim());
    else navigate(movieListPath({ q: value.trim() }));
  }

  return (
    <form ref={formRef} role="search" onSubmit={submit} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} className="relative w-full max-w-xl">
      <label htmlFor={listId} className="mb-2 block text-sm font-medium">Tìm phim theo tên</label>
      <div className="flex gap-2">
        <input id={listId} name="q" type="search" value={value} maxLength={100} autoComplete="off" placeholder="Nhập tên phim…"
          onChange={(event) => { setValue(event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)} onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
          className="min-w-0 flex-1 rounded-lg border border-input bg-card px-4 text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring" />
        <Button type="submit"><Search aria-hidden="true" data-icon="inline-start" />Tìm</Button>
      </div>
      {visible && (
        <div id={`${listId}-results`} className="absolute z-20 mt-2 w-full rounded-lg border bg-popover p-2 shadow-lg">
          {suggestions.isPending ? <p role="status" className="p-2 text-sm text-muted-foreground">Đang tìm gợi ý…</p>
            : suggestions.isError ? <p role="alert" className="p-2 text-sm">Chưa tải được gợi ý. Bạn vẫn có thể nhấn Tìm.</p>
              : suggestions.data?.data.length ? (
                <ul aria-label="Gợi ý phim" className="max-h-72 overflow-y-auto">
                  {suggestions.data.data.map((movie) => <li key={movie.id}>
                    <Link to={`/movies/${movie.slug}`} onClick={() => setOpen(false)} className="flex min-h-11 items-center gap-3 rounded-md p-2 hover:bg-muted focus-visible:bg-muted">
                      {movie.poster_url ? <img src={movie.poster_url} alt="" loading="lazy" className="size-10 rounded object-cover" /> : <span className="flex size-10 items-center justify-center rounded bg-muted"><Search aria-hidden="true" className="size-4" /></span>}
                      <span className="min-w-0 truncate">{movie.title}</span>
                    </Link>
                  </li>)}
                </ul>
              ) : <p role="status" className="p-2 text-sm text-muted-foreground">Không có gợi ý phù hợp. Thử tên phim khác.</p>}
        </div>
      )}
    </form>
  );
}
