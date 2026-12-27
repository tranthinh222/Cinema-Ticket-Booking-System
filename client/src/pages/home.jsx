import { useQuery } from "@tanstack/react-query";
import { Armchair, ArrowRight, CalendarClock, CalendarDays, Clapperboard, Flame, Info, Popcorn, QrCode, ShieldCheck, Sparkles, Ticket } from "lucide-react";
import { Link } from "react-router";
import { api } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MovieCard } from "@/components/movies/movie-card";
import { MovieSearch } from "@/components/movies/movie-search";
import { movieBookingPath, movieMeta, safeMovieImageUrl } from "@/lib/movie-catalog";

// Two full rows of what is on sale; one row of upcoming titles, which are fewer.
const SHOWING_LIMIT = 8;
const UPCOMING_LIMIT = 4;

const perks = [
  [Armchair, "Chọn ghế trực quan", "from-[#ff6b9d]/25 text-[#ff8fb3]"],
  [Popcorn, "Combo bắp nước", "from-[#ff9f5a]/25 text-[#ffb27a]"],
  [ShieldCheck, "Thanh toán an toàn", "from-[#2ec4b6]/25 text-[#5fe0d3]"],
  [QrCode, "Vé QR qua email", "from-[#3a86ff]/25 text-[#7fb0ff]"],
];
const formats = ["2D", "3D", "IMAX"];

// Phones swipe through a single row; wider screens show a grid.
const shelfLayout = "-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-5 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4";
const shelfItem = "w-[46%] shrink-0 snap-start sm:w-auto";

function MovieShelf({ title, description, status, query, icon: Icon, tone }) {
  return <section aria-label={title} className="flex flex-col gap-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className={`grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br to-transparent ring-1 ring-white/10 ${tone}`}><Icon className="size-5" /></span>
        <div><h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>
      </div>
      <Button variant="link" asChild><Link to={`/movies?status=${status}`}>Xem tất cả <ArrowRight aria-hidden="true" data-icon="inline-end" /></Link></Button>
    </div>
    {query.isPending ? <div role="status" aria-label={`Đang tải ${title.toLowerCase()}`} className={shelfLayout}>{[0, 1, 2, 3].map((n) => <Skeleton key={n} className={`aspect-[2/3] ${shelfItem}`} />)}</div>
      : query.isError ? <div role="alert" className="rounded-xl border bg-card p-5">Chưa tải được phim. <Button variant="link" onClick={() => query.refetch()}>Thử lại</Button></div>
        : query.data.data.length ? <ul className={shelfLayout}>{query.data.data.map((movie) => <li key={movie.id} className={shelfItem}><MovieCard movie={movie} /></li>)}</ul>
          : <p className="rounded-xl border bg-card p-5 text-muted-foreground">Chưa có phim trong mục này. Hãy xem các phim khác.</p>}
  </section>;
}

// The newest movie on sale, shown beside the search on wide screens.
function FeaturedMovie({ movie }) {
  const poster = safeMovieImageUrl(movie.poster_url);
  return <aside aria-label="Phim nổi bật" className="relative z-10 hidden w-72 shrink-0 flex-col gap-4 lg:flex">
    <div className="relative">
      <div aria-hidden="true" className="absolute -inset-1.5 rounded-[1.4rem] opacity-70 blur-md [background-image:var(--brand-gradient)]" />
      <div className="relative aspect-[2/3] overflow-hidden rounded-2xl bg-[#1d1640] shadow-2xl shadow-black/60 ring-1 ring-white/20">
        {poster && <img src={poster} alt="" width="288" height="432" decoding="async" className="size-full object-cover" />}
        {movie.age_rating && <span className="absolute top-3 left-3 rounded-md bg-black/70 px-2 py-1 text-xs font-bold text-white ring-1 ring-white/25 backdrop-blur">{movie.age_rating}</span>}
      </div>
    </div>
    <div className="flex flex-col gap-1">
      <p className="flex w-fit items-center gap-1.5 rounded-full bg-[#ff9f5a]/15 px-2.5 py-1 text-xs font-semibold uppercase tracking-widest text-[#ffb27a] ring-1 ring-[#ff9f5a]/30"><Sparkles aria-hidden="true" className="size-3.5" /> Nổi bật tuần này</p>
      <p className="line-clamp-2 text-xl font-bold leading-snug">{movie.title}</p>
      <p className="text-sm text-white/75">{[movie.age_rating, movieMeta(movie)].filter(Boolean).join(" · ")}</p>
    </div>
    <div className="flex gap-2">
      <Button asChild className="flex-1"><Link to={movieBookingPath(movie)}><Ticket aria-hidden="true" data-icon="inline-start" /> Đặt vé</Link></Button>
      <Button variant="outline" asChild className="flex-1 border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white"><Link to={`/movies/${movie.slug}`}><Info aria-hidden="true" data-icon="inline-start" /> Chi tiết phim</Link></Button>
    </div>
  </aside>;
}

export function Component() {
  const showing = useQuery({ queryKey: ["movies", "home", "now_showing"], queryFn: ({ signal }) => api(`/movies?status=now_showing&sort=release_date&order=desc&limit=${SHOWING_LIMIT}`, { signal }) });
  const upcoming = useQuery({ queryKey: ["movies", "home", "coming_soon"], queryFn: ({ signal }) => api(`/movies?status=coming_soon&sort=release_date&order=asc&limit=${UPCOMING_LIMIT}`, { signal }) });
  const featured = showing.data?.data?.[0];
  const featuredPoster = safeMovieImageUrl(featured?.poster_url);

  return <div className="flex flex-col gap-12 sm:gap-16">
    <title>StarReel — Trang chủ</title>
    <section className="relative overflow-hidden rounded-3xl bg-[#1d1640] px-6 py-10 text-white shadow-2xl shadow-black/50 ring-1 ring-white/10 sm:px-10 sm:py-14 lg:px-14">
      {featuredPoster && <img src={featuredPoster} alt="" width="320" height="480" fetchPriority="high" decoding="async" className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-45 blur-lg" />}
      {/* Keeps the text readable whatever the poster behind it looks like. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#1d1640] via-[#1d1640]/90 to-[#1d1640]/40" />
      <div aria-hidden="true" className="pointer-events-none absolute -top-24 -left-24 size-80 rounded-full bg-violet-600/30 blur-3xl" />
      <div className="relative z-10 flex items-center justify-between gap-12">
        <div className="flex min-w-0 max-w-2xl flex-1 flex-col items-start gap-5">
          <p className="flex items-center gap-2 rounded-full bg-white/10 py-1 pr-3.5 pl-1 text-xs font-semibold uppercase tracking-widest text-white/90 ring-1 ring-white/15 backdrop-blur sm:text-sm"><span aria-hidden="true" className="grid size-7 place-items-center rounded-full text-[#2a0a1c] [background-image:var(--brand-gradient)]"><Clapperboard className="size-4" /></span> Khám phá điện ảnh</p>
          <h1 className="text-4xl leading-tight font-bold tracking-tight sm:text-5xl lg:text-6xl">Hẹn bạn tại rạp <span className="text-brand-gradient">chiếu phim.</span></h1>
          <p className="max-w-lg text-lg leading-8 text-white/80">Chọn phim, chọn suất, chọn ghế và nhận vé điện tử qua email chỉ trong vài phút.</p>
          <div className="w-full rounded-xl bg-white/[0.06] p-4 shadow-lg ring-1 ring-white/10 backdrop-blur"><MovieSearch /></div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="lg" asChild><Link to="/showtimes"><CalendarDays aria-hidden="true" data-icon="inline-start" /> Xem lịch chiếu <ArrowRight aria-hidden="true" data-icon="inline-end" /></Link></Button>
            <Button size="lg" variant="outline" asChild className="border-white/25 bg-white/5 text-white hover:bg-white/10 hover:text-white"><Link to="/movies"><Clapperboard aria-hidden="true" data-icon="inline-start" /> Khám phá phim</Link></Button>
          </div>
          <nav aria-label="Lọc nhanh theo định dạng" className="flex flex-wrap items-center gap-2 text-sm text-white/75">
            <span>Định dạng:</span>
            {formats.map((format) => <Link key={format} to={`/showtimes?format=${format}`} className="inline-flex min-h-11 items-center rounded-full px-1 font-semibold text-white"><span className="rounded-full bg-white/10 px-3 py-1 ring-1 ring-white/20 transition hover:bg-white/20">{format}</span></Link>)}
          </nav>
          <ul aria-label="Tiện ích khi đặt vé" className="grid w-full grid-cols-2 gap-2">
            {perks.map(([Icon, label, tone]) => <li key={label} className={`flex items-center gap-2 rounded-xl bg-gradient-to-br to-white/[0.03] px-3 py-2.5 text-sm font-medium text-white ring-1 ring-white/10 ${tone.split(" ")[0]}`}><Icon aria-hidden="true" className={`size-4 shrink-0 ${tone.split(" ")[1]}`} />{label}</li>)}
          </ul>
        </div>
        {featured && <FeaturedMovie movie={featured} />}
      </div>
    </section>
    <MovieShelf title="Phim đang chiếu" description="Đang mở bán vé: chọn phim rồi đặt suất chiếu phù hợp." status="now_showing" query={showing} icon={Flame} tone="from-[#ff6b9d]/30 text-[#ff8fb3]" />
    <MovieShelf title="Phim sắp chiếu" description="Xem trước những bộ phim sắp ra mắt và lịch khởi chiếu." status="coming_soon" query={upcoming} icon={CalendarClock} tone="from-[#3a86ff]/30 text-[#7fb0ff]" />
  </div>;
}
