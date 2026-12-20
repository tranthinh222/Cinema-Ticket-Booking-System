import { createHash } from "node:crypto";

const styles = "body{margin:0;background:#f6f7fc;color:#20243d;font:16px/1.6 system-ui,sans-serif}main{box-sizing:border-box;max-width:900px;margin:0 auto;padding:32px 20px 64px}.card{display:grid;gap:32px;align-items:start;margin-top:24px}.poster{display:block;width:min(100%,320px);aspect-ratio:2/3;object-fit:cover;border-radius:16px;background:#eceef6}h1{font-size:clamp(2rem,5vw,3.5rem);line-height:1.1}a{color:#5940b5}a:focus-visible{outline:3px solid #5940b5;outline-offset:4px}@media(min-width:700px){.card{grid-template-columns:320px 1fr}}";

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
	const title = escapeHtml(movie.title);
	const description = escapeHtml(movie.description || `Xem thông tin phim ${movie.title} tại Cinema.`);
	const poster = safePosterUrl(movie.poster_url);
	const image = poster ? `<meta property="og:image" content="${escapeHtml(poster)}"><meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">';
	const posterMarkup = poster ? `<img class="poster" src="${escapeHtml(poster)}" alt="Áp phích phim ${title}" width="320" height="480">` : "";

	return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Cinema</title><meta name="description" content="${description}"><meta property="og:type" content="website"><meta property="og:title" content="${title} | Cinema"><meta property="og:description" content="${description}">${image}<style>${styles}</style></head><body><main><a href="${escapeHtml(detailUrl)}">Cinema · Danh sách phim</a><article class="card">${posterMarkup}<div><h1>${title}</h1><p>${description}</p><p><a href="${escapeHtml(detailUrl)}">Xem chi tiết phim</a></p></div></article></main></body></html>`;
}
