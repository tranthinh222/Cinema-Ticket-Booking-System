import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Clapperboard } from "lucide-react";
import { Link } from "react-router";
import { api } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MovieCard } from "@/components/movies/movie-card";
import { MovieSearch } from "@/components/movies/movie-search";
import { safeMovieImageUrl } from "@/lib/movie-catalog";

function MovieShelf({ title, status, query }) {
  return <section aria-label={title} className="flex flex-col gap-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2><p className="mt-1 text-sm text-muted-foreground">Khám phá các phim trong danh mục.</p></div>
      <Button variant="link" asChild><Link to={`/movies?status=${status}`}>Xem tất cả <ArrowRight aria-hidden="true" data-icon="inline-end" /></Link></Button>
    </div>
    {query.isPending ? <div role="status" aria-label={`Đang tải ${title.toLowerCase()}`} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{[0, 1, 2, 3].map((n) => <Skeleton key={n} className="aspect-[2/3]" />)}</div>
      : query.isError ? <div role="alert" className="rounded-xl border bg-card p-5">Chưa tải được phim. <Button variant="link" onClick={() => query.refetch()}>Thử lại</Button></div>
        : query.data.data.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">{query.data.data.map((movie) => <MovieCard key={movie.id} movie={movie} />)}</div>
          : <p className="rounded-xl border bg-card p-5 text-muted-foreground">Chưa có phim trong mục này. Hãy xem các phim khác.</p>}
  </section>;
}

export function Component() {
  const showing = useQuery({ queryKey: ["movies", "home", "now_showing"], queryFn: ({ signal }) => api("/movies?status=now_showing&sort=release_date&order=desc&limit=4", { signal }) });
  const upcoming = useQuery({ queryKey: ["movies", "home", "coming_soon"], queryFn: ({ signal }) => api("/movies?status=coming_soon&sort=release_date&order=asc&limit=4", { signal }) });
  const featuredPoster = safeMovieImageUrl(showing.data?.data?.[0]?.poster_url);

  return <div className="flex flex-col gap-12 sm:gap-16">
    <title>Cinema — Trang chủ</title>
    <section className="relative overflow-hidden rounded-3xl bg-primary px-6 py-10 text-primary-foreground sm:px-10 sm:py-14 lg:px-14">
      {featuredPoster && <img src={featuredPoster} alt="" width="320" height="480" fetchPriority="high" decoding="async" className="pointer-events-none absolute inset-0 size-full object-cover opacity-25" />}
      <div className="relative z-10 flex max-w-2xl flex-col items-start gap-5">
        <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest"><Clapperboard aria-hidden="true" className="size-5" /> Khám phá điện ảnh</p>
        <h1 className="text-4xl leading-tight font-bold tracking-tight sm:text-5xl lg:text-6xl">Hẹn bạn tại rạp chiếu phim.</h1>
        <p className="max-w-lg text-lg leading-8 text-primary-foreground/90">Tìm bộ phim phù hợp cho buổi hẹn điện ảnh tiếp theo của bạn.</p>
        <div className="w-full rounded-xl bg-card p-4 text-card-foreground shadow-lg"><MovieSearch /></div>
        <Button variant="secondary" size="lg" asChild><Link to="/showtimes">Xem lịch chiếu <ArrowRight aria-hidden="true" data-icon="inline-end" /></Link></Button>
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 -bottom-28 size-80 rounded-full border-[3rem] border-primary-foreground/10 sm:size-[30rem]" />
    </section>
    <MovieShelf title="Phim đang chiếu" status="now_showing" query={showing} />
    <MovieShelf title="Phim sắp chiếu" status="coming_soon" query={upcoming} />
  </div>;
}
