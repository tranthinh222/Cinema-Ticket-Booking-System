const movieColumns = [
	"id",
	"title",
	"slug",
	"description",
	"duration_minutes",
	"age_rating",
	"release_date",
	"status",
	"poster_url",
	"trailer_url",
	"director",
	"cast_members",
	"language",
	"created_at",
	"updated_at",
];

function escapeLike(value) {
	return value.replace(/[\\%_]/g, "\\$&");
}

function normalizeMovie(movie, genres = []) {
	return { ...movie, genres };
}

function selectMovie(query, db) {
	return query
		.select(
			movieColumns
				.filter((column) => column !== "release_date")
				.map((column) => `movies.${column}`),
		)
		.select(
			db.raw(
				"to_char(movies.release_date, 'YYYY-MM-DD') as release_date",
			),
		);
}

async function attachGenres(db, movies) {
	if (!movies.length) return [];
	const links = await db("movie_genres as mg")
		.join("genres as g", "g.id", "mg.genre_id")
		.whereIn(
			"mg.movie_id",
			movies.map(({ id }) => id),
		)
		.select("mg.movie_id", "g.id", "g.name", "g.slug")
		.orderBy("g.name");
	const byMovie = new Map();
	for (const { movie_id, ...genre } of links) {
		if (!byMovie.has(movie_id)) byMovie.set(movie_id, []);
		byMovie.get(movie_id).push(genre);
	}
	return movies.map((movie) =>
		normalizeMovie(movie, byMovie.get(movie.id) ?? []),
	);
}

function movieFilter(db, { status, genre, age_rating, q }) {
	const query = db("movies").whereNull("movies.deleted_at");
	if (status) query.where("movies.status", status);
	if (age_rating) query.where("movies.age_rating", age_rating);
	if (q) query.whereILike("movies.title", `%${escapeLike(q)}%`);
	if (genre) {
		for (const selected of new Set(Array.isArray(genre) ? genre : [genre])) {
			query.whereExists(function () {
				this.select(db.raw("1"))
					.from("movie_genres as mg")
					.join("genres as g", "g.id", "mg.genre_id")
					.whereRaw("mg.movie_id = movies.id")
					.where("g.slug", selected);
			});
		}
	}
	return query;
}

async function replaceGenres(trx, movieId, genreIds) {
	const rows = await trx("genres").whereIn("id", genreIds).select("id");
	if (rows.length !== genreIds.length) {
		const error = new Error("Thể loại không tồn tại.");
		error.status = 400;
		throw error;
	}
	await trx("movie_genres").where("movie_id", movieId).del();
	await trx("movie_genres").insert(
		genreIds.map((genre_id) => ({ movie_id: movieId, genre_id })),
	);
}

export function createMovieCatalogStore(db) {
	return {
		async listMovies({ page, limit, sort, order, ...filters }) {
			const query = movieFilter(db, filters);
			const { total } = await query
				.clone()
				.count({ total: "movies.id" })
				.first();
			const rows = await selectMovie(query.clone(), db)
				.orderByRaw(
					`${sort === "title" ? "lower(??)" : "??"} ${order} NULLS LAST`,
					[`movies.${sort}`],
				)
				.orderBy("movies.id")
				.limit(limit)
				.offset((page - 1) * limit);
			return {
				data: await attachGenres(db, rows),
				pagination: {
					page,
					limit,
					total: Number(total),
					totalPages: Math.ceil(Number(total) / limit),
				},
			};
		},

		async autocomplete({ q, limit }) {
			return db("movies")
				.whereNull("deleted_at")
				.whereILike("title", `%${escapeLike(q)}%`)
				.select("id", "title", "slug", "poster_url", "status")
				.orderByRaw(
					"CASE WHEN lower(title) LIKE lower(?) THEN 0 ELSE 1 END",
					[`${escapeLike(q)}%`],
				)
				.orderBy("title")
				.limit(limit);
		},

		async getMovie(slug) {
			const row = await selectMovie(
				db("movies").where({ slug }).whereNull("deleted_at"),
				db,
			).first();
			return row ? (await attachGenres(db, [row]))[0] : null;
		},

		async createMovie(input) {
			const { genre_ids, ...movie } = input;
			const [row] = await db.transaction(async (trx) => {
				const [created] = await trx("movies")
					.insert(movie)
					.returning("id");
				await replaceGenres(trx, created.id, genre_ids);
				return [created];
			});
			const created = await selectMovie(
				db("movies").where("id", row.id),
				db,
			).first();
			return (await attachGenres(db, [created]))[0];
		},

		async updateMovie(id, input) {
			const { genre_ids, ...movie } = input;
			const updated = await db.transaction(async (trx) => {
				const exists = await trx("movies")
					.where({ id })
					.whereNull("deleted_at")
					.first("id");
				if (!exists) return false;
				await trx("movies")
					.where({ id })
					.update({ ...movie, updated_at: trx.fn.now() });
				if (genre_ids) await replaceGenres(trx, id, genre_ids);
				return true;
			});
			if (!updated) return null;
			const row = await selectMovie(
				db("movies").where({ id }),
				db,
			).first();
			return (await attachGenres(db, [row]))[0];
		},

		async deleteMovie(id) {
			return db("movies")
				.where({ id })
				.whereNull("deleted_at")
				.update({ deleted_at: db.fn.now(), updated_at: db.fn.now() });
		},

		async listGenres({ page, limit, q, order = "asc" }) {
			const normalize = (value) => value.toLowerCase().normalize("NFD")
				.replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
			const collator = new Intl.Collator("vi", { sensitivity: "base" });
			const all = await db("genres as g")
				.leftJoin("movie_genres as mg", "mg.genre_id", "g.id")
				.select("g.id", "g.name", "g.slug")
				.count({ movie_count: "mg.movie_id" })
				.groupBy("g.id");
			const filtered = all.filter((row) => !q || normalize(row.name).includes(normalize(q)));
			filtered.sort((a, b) => (collator.compare(a.name, b.name) || a.id - b.id) * (order === "desc" ? -1 : 1));
			const rows = filtered.slice((page - 1) * limit, page * limit)
				.map((row) => ({ ...row, movie_count: Number(row.movie_count) }));
			return {
				data: rows,
				pagination: {
					page,
					limit,
					total: filtered.length,
					totalPages: Math.ceil(filtered.length / limit),
				},
			};
		},

		getGenre(slug) {
			return db("genres").where({ slug }).first("id", "name", "slug");
		},

		async createGenre(input) {
			const [row] = await db("genres")
				.insert(input)
				.returning(["id", "name", "slug"]);
			return row;
		},

		async updateGenre(id, input) {
			const [row] = await db("genres")
				.where({ id })
				.update(input)
				.returning(["id", "name", "slug"]);
			return row ?? null;
		},

		deleteGenre(id) {
			return db("genres").where({ id }).del();
		},
	};
}
