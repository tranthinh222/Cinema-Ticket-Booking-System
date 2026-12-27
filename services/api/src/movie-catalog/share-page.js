import { createHash } from "node:crypto";

const styles = "body{margin:0;background:#f6f7fc;color:#20243d;font:16px/1.6 system-ui,sans-serif}main{box-sizing:border-box;max-width:900px;margin:0 auto;padding:32px 20px 64px}.breadcrumbs{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.brand{font-weight:700;text-decoration:none}.card{display:grid;gap:32px;align-items:start;margin-top:24px}.poster{display:block;width:min(100%,320px);aspect-ratio:2/3;object-fit:cover;border-radius:16px;background:#eceef6}.eyebrow{color:#5940b5;font-weight:700}.meta{display:flex;flex-wrap:wrap;gap:8px}.badge{border-radius:999px;background:#e9e4fa;padding:4px 12px;font-weight:600}h1{font-size:clamp(2rem,5vw,3.5rem);line-height:1.1}.actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}.button{display:inline-flex;min-height:44px;box-sizing:border-box;align-items:center;justify-content:center;border:1px solid #5940b5;border-radius:8px;padding:8px 16px;font-weight:700;text-decoration:none}.primary{background:#5940b5;color:white}.secondary{background:white;color:#5940b5}a{color:#5940b5}a:focus-visible{outline:3px solid #5940b5;outline-offset:4px}@media(min-width:700px){.card{grid-template-columns:320px 1fr}}";

export const sharePageCsp = `default-src 'none'; img-src https:; style-src 'sha256-${createHash("sha256").update(styles).digest("base64")}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

function escapeHtml(value) {
	return String(value ?? "").replace(/[&<>"']/g, (character) => ({
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		'"': "&quot;",
		"'": "&#39;",
	})[character]);
}

function safePosterUrl(value) {
	try {
		const url = new URL(value);
		return url.protocol === "https:" ? url.href : null;
	} catch {
		return null;
	}
}

export function renderMovieSharePage(movie, clientOrigin) {
	const origin = new URL(clientOrigin);
	if (!["http:", "https:"].includes(origin.protocol)) throw new TypeError("Invalid client origin");
	const detailUrl = new URL(`/movies/${encodeURIComponent(movie.slug)}`, origin).href;
	const homeUrl = new URL("/", origin).href;
	const moviesUrl = new URL("/movies", origin).href;
	const showtimesUrl = new URL(`/showtimes?movie_id=${encodeURIComponent(movie.id)}`, origin).href;
	const title = escapeHtml(movie.title);
	const description = escapeHtml(movie.description || `Xem thông tin phim ${movie.title} tại StarReel.`);
	const poster = safePosterUrl(movie.poster_url);
	const image = poster ? `<meta property="og:image" content="${escapeHtml(poster)}"><meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">';
	const posterMarkup = poster ? `<img class="poster" src="${escapeHtml(poster)}" alt="Áp phích phim ${title}" width="320" height="480">` : "";
	const status = { now_showing: "Đang chiếu", coming_soon: "Sắp chiếu", ended: "Đã kết thúc" }[movie.status];
	const releaseDate = /^\d{4}-\d{2}-\d{2}$/.test(movie.release_date ?? "") ? movie.release_date.split("-").reverse().join("/") : null;
	const metadata = [status, movie.age_rating, releaseDate && `Khởi chiếu ${releaseDate}`]
		.filter(Boolean).map((item) => `<span class="badge">${escapeHtml(item)}</span>`).join("");

	return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | StarReel</title><meta name="description" content="${description}"><meta property="og:type" content="website"><meta property="og:title" content="${title} | StarReel"><meta property="og:description" content="${description}">${image}<style>${styles}</style></head><body><main><nav class="breadcrumbs" aria-label="Đường dẫn"><a class="brand" href="${escapeHtml(homeUrl)}">StarReel</a><span aria-hidden="true">›</span><a href="${escapeHtml(moviesUrl)}">Danh sách phim</a></nav><article class="card">${posterMarkup}<div><p class="eyebrow">Thông tin phim</p><div class="meta">${metadata}</div><h1>${title}</h1><p>${description}</p><div class="actions"><a class="button primary" href="${escapeHtml(showtimesUrl)}">Xem lịch chiếu</a><a class="button secondary" href="${escapeHtml(detailUrl)}">Xem chi tiết phim</a></div></div></article></main></body></html>`;
}
