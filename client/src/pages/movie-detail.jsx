import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, Clock3, ExternalLink, Film, Share2 } from "lucide-react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { movieSharePath, movieStatusClasses, movieStatuses, safeMovieImageUrl } from "@/lib/movie-catalog";

function releaseDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? "")
    ? value.split("-").reverse().join("/")
    : "Chưa cập nhật";
}

function trailerEmbed(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    if (!["youtube.com", "www.youtube.com", "www.youtube-nocookie.com"].includes(url.hostname)) return null;
    return /^\/embed\/[A-Za-z0-9_-]{11}$/.test(url.pathname)
      ? `${url.origin}${url.pathname}`
      : null;
  } catch {
    return null;
  }
}

function MovieDetails({ movie }) {
  const [shareStatus, setShareStatus] = useState("");
  const showtimes = useQuery({
    queryKey: ["movies", "showtimes", movie.id],
    queryFn: ({ signal }) => api(`/showtimes?${new URLSearchParams({ movie_id: movie.id, status: "on_sale", from: new Date().toISOString() })}`, { signal }),
    enabled: movie.status !== "ended",
  });
  const sharePath = movieSharePath(movie.slug);
  const poster = safeMovieImageUrl(movie.poster_url);
  const embed = trailerEmbed(movie.trailer_url);
  const nextShowtime = showtimes.data?.data?.reduce((first, item) => !first || item.starts_at < first.starts_at ? item : first, null);
  const showtimeDate = nextShowtime && new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(nextShowtime.starts_at));

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(sharePath, window.location.href).href);
      setShareStatus("Đã sao chép liên kết chia sẻ.");
    } catch {
      setShareStatus("Chưa sao chép được liên kết. Bạn có thể mở trang chia sẻ bên dưới.");
    }
  }

  return (
    <article className="flex flex-col gap-8">
      <div className="grid gap-6 md:grid-cols-[minmax(220px,320px)_1fr] md:gap-10">
        <div className="aspect-[2/3] w-full max-w-80 overflow-hidden rounded-2xl bg-muted shadow-sm">
          {poster ? (
            <img src={poster} alt={`Áp phích phim ${movie.title}`} width="320" height="480" fetchPriority="high" decoding="async" className="size-full object-cover" />
          ) : (
            <div className="flex size-full items-center justify-center">
              <Film aria-hidden="true" className="size-16 text-muted-foreground" />
            </div>
          )}
        </div>
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap gap-2 text-sm font-medium">
            <span className={`rounded-full px-3 py-1 ${movieStatusClasses[movie.status] ?? movieStatusClasses.ended}`}>{movieStatuses[movie.status] ?? movie.status}</span>
            {movie.age_rating && <span className="rounded-full border px-3 py-1">{movie.age_rating}</span>}
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{movie.title}</h1>
          {movie.genres?.length > 0 && <p className="text-muted-foreground">{movie.genres.map((genre) => genre.name).join(" · ")}</p>}
          <dl className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-medium">Thời lượng</dt>
              <dd className="mt-1 flex items-center gap-2 text-muted-foreground"><Clock3 aria-hidden="true" className="size-4" />{movie.duration_minutes} phút</dd>
            </div>
            <div>
              <dt className="font-medium">Khởi chiếu</dt>
              <dd className="mt-1 flex items-center gap-2 text-muted-foreground"><CalendarDays aria-hidden="true" className="size-4" />{releaseDate(movie.release_date)}</dd>
            </div>
            {movie.director && <div><dt className="font-medium">Đạo diễn</dt><dd className="mt-1 text-muted-foreground">{movie.director}</dd></div>}
            {movie.language && <div><dt className="font-medium">Ngôn ngữ</dt><dd className="mt-1 text-muted-foreground">{movie.language}</dd></div>}
          </dl>
          {movie.cast_members && <div><h2 className="font-semibold">Diễn viên</h2><p className="mt-1 text-sm text-muted-foreground">{movie.cast_members}</p></div>}
          {movie.description && <div><h2 className="font-semibold">Nội dung phim</h2><p className="mt-2 whitespace-pre-line text-sm leading-7 text-muted-foreground">{movie.description}</p></div>}
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {nextShowtime ? <Button asChild><Link to={`/showtimes?movie_id=${movie.id}&date=${showtimeDate}`}><CalendarDays aria-hidden="true" /> Xem lịch chiếu</Link></Button>
              : <Button disabled><CalendarDays aria-hidden="true" />{movie.status === "ended" ? "Phim đã kết thúc chiếu" : showtimes.isPending ? "Đang kiểm tra lịch chiếu…" : "Chưa mở bán vé"}</Button>}
            <Button type="button" variant="outline" onClick={copyLink}><Share2 aria-hidden="true" /> Sao chép liên kết</Button>
            <Button asChild variant="outline"><a href={sharePath} target="_blank" rel="noopener noreferrer">Trang chia sẻ <ExternalLink aria-hidden="true" /></a></Button>
          </div>
          {showtimes.isError && <p role="alert" className="text-sm text-destructive">Chưa kiểm tra được lịch chiếu. <Button variant="link" onClick={() => showtimes.refetch()}>Thử lại</Button></p>}
          {!showtimes.isPending && !showtimes.isError && !nextShowtime && movie.status !== "ended" && <p className="text-sm text-muted-foreground">Phim chưa có suất mở bán. Vui lòng quay lại sau.</p>}
          {shareStatus && <p role="status" className="text-sm text-muted-foreground">{shareStatus}</p>}
        </div>
      </div>
      {embed && (
        <section aria-labelledby="trailer-heading" className="flex flex-col gap-3">
          <h2 id="trailer-heading" className="text-2xl font-semibold">Trailer</h2>
          <div className="aspect-video overflow-hidden rounded-xl bg-muted">
            <iframe title={`Trailer phim ${movie.title}`} src={embed} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen className="size-full" />
          </div>
        </section>
      )}
    </article>
  );
}

function MovieUnavailable({ missing, retry }) {
  if (!missing) {
    return (
      <div role="alert" className="rounded-xl border bg-card p-6">
        <h1 className="text-2xl font-semibold">Chưa tải được thông tin phim</h1>
        <Button variant="link" onClick={retry}>Thử lại</Button>
      </div>
    );
  }
  return (
    <>
      <h1 className="sr-only">Không tìm thấy phim</h1>
      <Empty className="min-h-80 border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Film aria-hidden="true" /></EmptyMedia>
          <EmptyTitle>Không tìm thấy phim</EmptyTitle>
          <EmptyDescription>Phim có thể đã được gỡ hoặc địa chỉ không chính xác.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent><Button asChild variant="outline"><Link to="/movies">Danh sách phim</Link></Button></EmptyContent>
      </Empty>
    </>
  );
}

export function Component() {
  const { slug } = useParams();
  const movie = useQuery({
    queryKey: ["movies", "detail", slug],
    queryFn: ({ signal }) => api(`/movies/${encodeURIComponent(slug)}`, { signal }),
  });

  let content;
  if (movie.isPending) {
    content = <><h1 className="sr-only">Thông tin phim</h1><div role="status" aria-label="Đang tải thông tin phim" className="grid gap-6 md:grid-cols-[minmax(220px,320px)_1fr]"><Skeleton className="aspect-[2/3] w-full max-w-80" /><div className="space-y-4"><Skeleton className="h-10 w-3/4" /><Skeleton className="h-5 w-1/2" /><Skeleton className="h-24 w-full" /></div></div></>;
  } else if (movie.isError) {
    content = <MovieUnavailable missing={movie.error?.status === 404} retry={() => movie.refetch()} />;
  } else {
    content = <MovieDetails movie={movie.data} />;
  }

  return (
    <section className="flex flex-col gap-8">
      <title>{`${movie.data?.title ?? "Thông tin phim"} | StarReel`}</title>
      <Button asChild variant="link" className="w-fit px-0"><Link to="/movies"><ArrowLeft aria-hidden="true" /> Danh sách phim</Link></Button>
      {content}
    </section>
  );
}
