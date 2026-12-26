import { useId } from "react";
import { Film, Ticket } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { movieBookingPath, movieMeta, movieStatusClasses, movieStatuses, safeMovieImageUrl } from "@/lib/movie-catalog";

export function MovieCard({ movie }) {
  const titleId = useId();
  const poster = safeMovieImageUrl(movie.poster_url);
  const bookable = movie.status === "now_showing";
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition-[box-shadow,translate] duration-200 hover:-translate-y-0.5 hover:shadow-lg">
      <Link to={`/movies/${movie.slug}`} className="flex flex-1 flex-col focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring">
        <div className="relative aspect-[2/3] overflow-hidden bg-muted">
          {/* Stays visible until the lazy poster paints over it, and when there is no poster. */}
          <div className="absolute inset-0 flex items-center justify-center text-muted-foreground/60"><Film aria-hidden="true" className="size-12" /></div>
          {poster && <img src={poster} alt="" loading="lazy" decoding="async" className="relative size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />}
        </div>
        <div className="flex flex-1 flex-col gap-2 p-3 sm:p-4">
          <div className="flex flex-wrap gap-1.5"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${movieStatusClasses[movie.status] ?? movieStatusClasses.ended}`}>{movieStatuses[movie.status] ?? movie.status}</span>{movie.age_rating && <span className="rounded-full border px-2.5 py-1 text-xs font-semibold">{movie.age_rating}</span>}</div>
          <h3 id={titleId} className="line-clamp-2 text-base font-semibold leading-snug group-hover:text-primary">{movie.title}</h3>
          <p className="mt-auto line-clamp-1 text-sm text-muted-foreground">{movieMeta(movie)}</p>
        </div>
      </Link>
      <div className="px-3 pb-3 sm:px-4 sm:pb-4">
        {bookable ? (
          <Button asChild className="w-full"><Link to={movieBookingPath(movie)} aria-describedby={titleId}><Ticket aria-hidden="true" data-icon="inline-start" /> Đặt vé</Link></Button>
        ) : (
          <Button asChild variant="outline" className="w-full"><Link to={`/movies/${movie.slug}`} aria-describedby={titleId}>Xem chi tiết</Link></Button>
        )}
      </div>
    </article>
  );
}
