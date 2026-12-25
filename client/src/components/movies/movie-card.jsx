import { Film } from "lucide-react";
import { Link } from "react-router";
import { movieStatusClasses, movieStatuses, safeMovieImageUrl } from "@/lib/movie-catalog";

export function MovieCard({ movie }) {
  const poster = safeMovieImageUrl(movie.poster_url);
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow hover:shadow-md">
      <Link to={`/movies/${movie.slug}`} className="flex h-full flex-col focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring">
        <div className="aspect-[2/3] overflow-hidden bg-muted">
          {poster ? (
            <img src={poster} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
          ) : (
            <div className="flex size-full items-center justify-center text-muted-foreground"><Film aria-hidden="true" className="size-12" /></div>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-2 p-3 sm:p-4">
          <div className="flex flex-wrap gap-1.5"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${movieStatusClasses[movie.status] ?? movieStatusClasses.ended}`}>{movieStatuses[movie.status] ?? movie.status}</span>{movie.age_rating && <span className="rounded-full border px-2.5 py-1 text-xs font-semibold">{movie.age_rating}</span>}</div>
          <h3 className="line-clamp-2 text-base font-semibold leading-snug group-hover:text-primary">{movie.title}</h3>
          <p className="mt-auto text-sm text-muted-foreground">{movie.duration_minutes} phút</p>
        </div>
      </Link>
    </article>
  );
}
