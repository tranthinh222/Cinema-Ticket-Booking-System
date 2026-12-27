import { Router } from "express";
import helmet from "helmet";
import { createMovieCatalogStore } from "./store.js";
import { renderMovieSharePage, sharePageCsp } from "./share-page.js";
import {
	autocompleteQuery,
	genreCreate,
	genreListQuery,
	genrePatch,
	idParam,
	movieCreate,
	movieListQuery,
	moviePatch,
	slugParam,
} from "./schemas.js";

function parse(schema, value, res) {
	const result = schema.safeParse(value);
	if (result.success) return result.data;
	res.status(400).json({
		error: "Dữ liệu không hợp lệ.",
		details: result.error.issues.map(({ path, message }) => ({
			field: path.join("."),
			message,
		})),
	});
	return null;
}

function respond(handler) {
	return async (req, res) => {
		try {
			await handler(req, res);
		} catch (error) {
			if (error.code === "23505") {
				const field = error.constraint === "genres_name_key" ? "name"
					: error.constraint === "genres_slug_key" ? "slug" : null;
				return res
					.status(409)
					.json({ error: "Tên hoặc slug đã tồn tại.", ...(field && { field }) });
			}
			if (error.code === "23503") {
				return res
					.status(409)
					.json({ error: "Dữ liệu đang được tham chiếu." });
			}
			if (error.status === 400)
				return res.status(400).json({ error: error.message });
			console.error(error);
			return res.status(500).json({ error: "Lỗi máy chủ." });
		}
	};
}

function missing(res) {
	return res.status(404).json({ error: "Không tìm thấy dữ liệu." });
}

export function createMovieCatalogRouter({
	database,
	writeAccess,
	store = createMovieCatalogStore(database),
}) {
	if (
		writeAccess &&
		(typeof writeAccess.authenticate !== "function" ||
			typeof writeAccess.authorize !== "function")
	) {
		throw new TypeError(
			"Movie catalog writes require authenticate and authorize middleware",
		);
	}

	const router = Router();
	router.use(helmet({ contentSecurityPolicy: false }));
	router.use((req, res, next) => {
		if (req.method !== "GET") res.set("Cache-Control", "no-store");
		next();
	});
	router.get(
		"/movies",
		respond(async (req, res) => {
			const query = parse(movieListQuery, req.query, res);
			if (query) res.json(await store.listMovies(query));
		}),
	);
	router.get(
		"/movies/autocomplete",
		respond(async (req, res) => {
			const query = parse(autocompleteQuery, req.query, res);
			if (query) res.json({ data: await store.autocomplete(query) });
		}),
	);
	router.get(
		"/movies/:slug/share",
		respond(async (req, res) => {
			const slug = parse(slugParam, req.params.slug, res);
			if (!slug) return;
			const movie = await store.getMovie(slug);
			if (!movie) return missing(res);
			res
				.set("Cache-Control", "public, max-age=300")
				.set("Content-Security-Policy", sharePageCsp)
				.set("X-Content-Type-Options", "nosniff")
				.set("Referrer-Policy", "no-referrer")
				.type("html")
				.send(renderMovieSharePage(movie, process.env.CLIENT_ORIGIN || "http://localhost:5173"));
		}),
	);
	router.get(
		"/movies/:slug",
		respond(async (req, res) => {
			const slug = parse(slugParam, req.params.slug, res);
			if (!slug) return;
			const movie = await store.getMovie(slug);
			if (!movie) return missing(res);
			res.json(movie);
		}),
	);
	router.get(
		"/genres",
		respond(async (req, res) => {
			const query = parse(genreListQuery, req.query, res);
			if (query) res.json(await store.listGenres(query));
		}),
	);
	router.get(
		"/genres/:slug",
		respond(async (req, res) => {
			const slug = parse(slugParam, req.params.slug, res);
			if (!slug) return;
			const genre = await store.getGenre(slug);
			if (!genre) return missing(res);
			res.json(genre);
		}),
	);

	if (writeAccess) {
		const guards = [writeAccess.authenticate, writeAccess.authorize];
		router.post(
			"/movies",
			...guards,
			respond(async (req, res) => {
				const input = parse(movieCreate, req.body, res);
				if (input) res.status(201).json(await store.createMovie(input));
			}),
		);
		router.patch(
			"/movies/:id",
			...guards,
			respond(async (req, res) => {
				const id = parse(idParam, req.params.id, res);
				if (!id) return;
				const input = parse(moviePatch, req.body, res);
				if (!input) return;
				const movie = await store.updateMovie(id, input);
				if (!movie) return missing(res);
				res.json(movie);
			}),
		);
		router.delete(
			"/movies/:id",
			...guards,
			respond(async (req, res) => {
				const id = parse(idParam, req.params.id, res);
				if (!id) return;
				if (!(await store.deleteMovie(id))) return missing(res);
				res.status(204).end();
			}),
		);
		router.post(
			"/genres",
			...guards,
			respond(async (req, res) => {
				const input = parse(genreCreate, req.body, res);
				if (input) res.status(201).json(await store.createGenre(input));
			}),
		);
		router.patch(
			"/genres/:id",
			...guards,
			respond(async (req, res) => {
				const id = parse(idParam, req.params.id, res);
				if (!id) return;
				const input = parse(genrePatch, req.body, res);
				if (!input) return;
				const genre = await store.updateGenre(id, input);
				if (!genre) return missing(res);
				res.json(genre);
			}),
		);
		router.delete(
			"/genres/:id",
			...guards,
			respond(async (req, res) => {
				const id = parse(idParam, req.params.id, res);
				if (!id) return;
				if (!(await store.deleteGenre(id))) return missing(res);
				res.status(204).end();
			}),
		);
	}
	return router;
}
