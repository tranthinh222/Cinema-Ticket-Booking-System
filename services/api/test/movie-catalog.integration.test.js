import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import knex from "knex";
import { createApp } from "../src/app.js";
import { up as createMovieCatalog } from "../src/db/migrations/20261203000300_create_movie_catalog.js";

const connection = process.env.MOVIE_CATALOG_TEST_DATABASE_URL || process.env.DATABASE_URL;
const db = connection ? knex({ client: "pg", connection, pool: { min: 0, max: 2 } }) : null;
after(async () => {
	if (db) await db.destroy();
});

test(
	"movie catalog reads, guarded writes, validation, and soft deletion",
	{ skip: !connection && "Set MOVIE_CATALOG_TEST_DATABASE_URL to a local test database" },
	async (t) => {
		assert.match(new URL(connection).hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, "Only run against a local test database");
		const trx = await db.transaction();
		t.after(async () => {
			if (!trx.isCompleted()) await trx.rollback();
		});
		const schema = `movie_catalog_${randomUUID().replaceAll("-", "")}`;
		await trx.raw("CREATE SCHEMA ??", [schema]);
		await trx.raw("SET LOCAL search_path TO ??, public", [schema]);
		await createMovieCatalog(trx);
		const token = `catalog-test-${Date.now()}`;
		const app = createApp({
			database: trx,
			movieWriteAccess: {
				authenticate: (req, res, next) =>
					req.headers.authorization === "Bearer test"
						? next()
						: res.status(401).json({ error: "Cần đăng nhập." }),
				authorize: (req, res, next) =>
					req.headers["x-test-role"] === "admin"
						? next()
						: res.status(403).json({ error: "Không có quyền." }),
			},
		});
		const server = app.listen(0, "127.0.0.1");
		await new Promise((resolve) => server.once("listening", resolve));
		const base = `http://127.0.0.1:${server.address().port}/api`;
		const request = async (path, method = "GET", body, admin = true) => {
			const response = await fetch(`${base}${path}`, {
				method,
				headers: {
					...(body && { "content-type": "application/json" }),
					...(admin && {
						authorization: "Bearer test",
						"x-test-role": "admin",
					}),
				},
				...(body && { body: JSON.stringify(body) }),
			});
			return {
				status: response.status,
				cacheControl: response.headers.get("cache-control"),
				data: response.status === 204 ? null : await response.json(),
			};
		};

		try {
			assert.equal(
				(await request("/movies?sort=deleted_at")).status,
				400,
			);
			assert.equal(
				(await request("/movies/autocomplete?q=a")).status,
				400,
			);
			const unauthorizedWrite = await request("/movies", "POST", {}, false);
			assert.equal(unauthorizedWrite.status, 401);
			assert.equal(unauthorizedWrite.cacheControl, "no-store");
			const unusedGenre = (
				await request("/genres", "POST", { name: "Test", slug: token })
			).data;
			assert.equal(
				(await request(`/genres/${unusedGenre.id}`, "DELETE")).status,
				204,
			);
			const genre = (
				await request("/genres", "POST", {
					name: `Thể loại ${token}`,
					slug: `${token}-genre`,
				})
			).data;
			const genres = await request(
				`/genres?q=${encodeURIComponent(token)}&limit=1`,
			);
			assert.equal(genres.data.pagination.total, 1);
			assert.equal(genres.data.data[0].id, genre.id);
			const sortPrefix = `Sort ${token}`;
			const alphaGenre = (await request("/genres", "POST", {
				name: `${sortPrefix} Alpha`, slug: `${token}-sort-alpha`,
			})).data;
			const zuluGenre = (await request("/genres", "POST", {
				name: `${sortPrefix} Zulu`, slug: `${token}-sort-zulu`,
			})).data;
			for (const [name, slug] of [["Hoạt hình", "hoat-hinh"], ["Hài", "hai"], ["Hành động", "hanh-dong"], ["Hình sự", "hinh-su"]]) {
				await request("/genres", "POST", { name: `${sortPrefix} ${name}`, slug: `${token}-${slug}` });
			}
			const sortQuery = `q=${encodeURIComponent(sortPrefix)}&limit=1`;
			assert.equal((await request(`/genres?${sortQuery}&order=asc`)).data.data[0].id, alphaGenre.id);
			const descending = await request(`/genres?${sortQuery}&order=desc`);
			assert.equal(descending.data.data[0].id, zuluGenre.id);
			assert.equal(descending.data.pagination.totalPages, 6);
			const vietnameseOrder = (await request(`/genres?q=${encodeURIComponent(sortPrefix)}&limit=10`)).data.data.map(({ name }) => name.slice(sortPrefix.length + 1));
			assert.deepEqual(vietnameseOrder, ["Alpha", "Hài", "Hành động", "Hình sự", "Hoạt hình", "Zulu"]);
			assert.equal((await request(`/genres?q=${encodeURIComponent(`${sortPrefix} hanh dong`)}`)).data.pagination.total, 1);
			assert.equal((await request("/genres?order=invalid")).status, 400);
			const movieInput = {
				title: `Phim ${token}`,
				slug: token,
				duration_minutes: 95,
				age_rating: "T13",
				status: "now_showing",
				release_date: "2026-12-10",
				genre_ids: [genre.id],
			};
			assert.equal(
				(
					await request("/movies", "POST", {
						...movieInput,
						extra: "invalid",
					})
				).status,
				400,
			);
			assert.equal(
				(
					await request("/movies", "POST", {
						...movieInput,
						genre_ids: [2147483647],
					})
				).status,
				400,
			);
			const created = await request("/movies", "POST", movieInput);
			assert.equal(created.status, 201);
			assert.equal(created.data.genres[0].id, genre.id);
			assert.equal((await request(`/genres?q=${encodeURIComponent(token)}&limit=100`)).data.data.find((row) => row.id === genre.id).movie_count, 1);
			assert.equal(created.data.release_date, "2026-12-10");

			const list = await request(
				`/movies?genre=${genre.slug}&status=now_showing&q=${encodeURIComponent(token)}&sort=title&order=asc&limit=1`,
			);
			assert.equal(list.status, 200);
			assert.equal(list.data.pagination.total, 1);
			assert.equal(list.data.data[0].slug, token);
			assert.equal((await request(`/movies?genre=${genre.slug}&genre=${genre.slug}&q=${encodeURIComponent(token)}`)).data.pagination.total, 1);
			assert.equal((await request(`/movies?genre=${genre.slug}&genre=${alphaGenre.slug}&q=${encodeURIComponent(token)}`)).data.pagination.total, 0);
			assert.equal(
				(await request("/movies?q=%25")).data.pagination.total,
				0,
			);
			assert.equal(
				(await request(`/movies?q=${encodeURIComponent("' OR 1=1 --")}`)).data.pagination.total,
				0,
			);
			assert.equal(
				(
					await request(
						`/movies/autocomplete?q=${encodeURIComponent(token)}`,
					)
				).data.data[0].slug,
				token,
			);
			assert.equal(
				(await request(`/movies/${token}`)).data.id,
				created.data.id,
			);
			assert.equal(Object.hasOwn(created.data, "deleted_at"), false);
			const share = await fetch(`${base}/movies/${token}/share`);
			assert.equal(share.status, 200);
			assert.match(share.headers.get("content-type"), /text\/html/);
			assert.match(share.headers.get("content-security-policy"), /default-src 'none'/);
			assert.equal(share.headers.get("x-content-type-options"), "nosniff");
			assert.equal(share.headers.get("cache-control"), "public, max-age=300");
			assert.match(await share.text(), /<meta property="og:title"/);
			assert.equal((await fetch(`${base}/movies/%3Cscript%3E/share`)).status, 400);
			assert.equal(
				(await request(`/genres/${genre.slug}`)).data.id,
				genre.id,
			);

			const updated = await request(
				`/movies/${created.data.id}`,
				"PATCH",
				{ title: `Đã sửa ${token}`, genre_ids: [genre.id] },
			);
			assert.equal(updated.status, 200);
			assert.equal(updated.data.title, `Đã sửa ${token}`);
			assert.equal(
				(
					await request(`/genres/${genre.id}`, "PATCH", {
						name: "Thể loại đã sửa",
					})
				).status,
				200,
			);
			assert.equal(
				(await request(`/movies/${created.data.id}`, "DELETE")).status,
				204,
			);
			assert.equal((await request(`/movies/${token}`)).status, 404);
			assert.equal((await fetch(`${base}/movies/${token}/share`)).status, 404);
			assert.equal(
				(
					await request(
						`/movies?genre=${genre.slug}&q=${encodeURIComponent(token)}`,
					)
				).data.pagination.total,
				0,
			);
			assert.equal(
				(await request(`/genres/${genre.id}`, "DELETE")).status,
				409,
			);
		} finally {
			await new Promise((resolve) => server.close(resolve));
			await trx.rollback();
		}
	},
);

test(
	"write routes are absent until admin middleware is supplied",
	{ skip: !connection && "Set MOVIE_CATALOG_TEST_DATABASE_URL to a local test database" },
	async () => {
		const app = createApp({ database: db });
		const server = app.listen(0, "127.0.0.1");
		await new Promise((resolve) => server.once("listening", resolve));
		try {
			const response = await fetch(
				`http://127.0.0.1:${server.address().port}/api/movies`,
				{ method: "POST" },
			);
			assert.equal(response.status, 404);
		} finally {
			await new Promise((resolve) => server.close(resolve));
		}
	},
);
