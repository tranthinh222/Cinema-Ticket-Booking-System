import { test } from "node:test";
import assert from "node:assert/strict";
import {
	autocompleteQuery,
	genreCreate,
	movieCreate,
	movieListQuery,
	moviePatch,
} from "../src/movie-catalog/schemas.js";
import { createMovieCatalogRouter } from "../src/movie-catalog/router.js";
import { renderMovieSharePage, sharePageCsp } from "../src/movie-catalog/share-page.js";

test("list query accepts only documented filters and sort columns", () => {
	assert.deepEqual(movieListQuery.parse({ genre: ["hanh-dong", "khoa-hoc-vien-tuong"] }).genre, ["hanh-dong", "khoa-hoc-vien-tuong"]);
	assert.equal(movieListQuery.safeParse({ genre: Array(11).fill("hanh-dong") }).success, false);
	assert.deepEqual(movieListQuery.parse({}), {
		page: 1,
		limit: 20,
		sort: "release_date",
		order: "desc",
	});
	assert.equal(
		movieListQuery.safeParse({ sort: "deleted_at" }).success,
		false,
	);
	assert.equal(movieListQuery.safeParse({ limit: "101" }).success, false);
	assert.equal(movieListQuery.safeParse({ q: "   " }).success, false);
	assert.equal(
		movieListQuery.safeParse({ unexpected: "value" }).success,
		false,
	);
	assert.equal(autocompleteQuery.safeParse({ q: "a" }).success, false);
	assert.equal(autocompleteQuery.safeParse({ q: "phim" }).success, true);
});

test("movie writes reject unknown fields, unsafe URLs, invalid dates and duplicate genres", () => {
	const valid = {
		title: "Phim mẫu",
		slug: "phim-mau",
		duration_minutes: 90,
		age_rating: "P",
		genre_ids: [1],
		release_date: "2026-12-10",
	};
	assert.equal(movieCreate.safeParse(valid).success, true);
	assert.equal(
		movieCreate.safeParse({ ...valid, genre_ids: [1, 1] }).success,
		false,
	);
	assert.equal(
		movieCreate.safeParse({ ...valid, release_date: "2026-02-30" }).success,
		false,
	);
	assert.equal(
		movieCreate.safeParse({ ...valid, poster_url: "javascript:alert(1)" })
			.success,
		false,
	);
	assert.equal(
		movieCreate.safeParse({ ...valid, deleted_at: "2026-12-10" }).success,
		false,
	);
	assert.equal(moviePatch.safeParse({}).success, false);
	assert.equal(
		genreCreate.safeParse({ name: "Hành động", slug: "hanh-dong" }).success,
		true,
	);
});

test("write routes require both authentication and authorization middleware", () => {
	const store = {};
	assert.throws(
		() =>
			createMovieCatalogRouter({
				store,
				writeAccess: { authenticate() {} },
			}),
		TypeError,
	);
	assert.doesNotThrow(() => createMovieCatalogRouter({ store }));
});

test("share page escapes movie text and never emits unsafe poster URLs", () => {
	const html = renderMovieSharePage({
		id: 123,
		slug: "test-movie",
		status: "coming_soon",
		age_rating: "T13",
		release_date: "2027-01-01",
		title: '<img src=x onerror="alert(1)">',
		description: '</meta><script>alert(1)</script>',
		poster_url: 'javascript:alert(1)',
	}, "https://cinema.example");
	assert.ok(html.includes("&lt;script&gt;"));
	assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
	assert.ok(!html.includes("<script>"));
	assert.ok(!html.includes("javascript:"));
	assert.ok(html.includes('href="https://cinema.example/movies/test-movie"'));
	assert.ok(html.includes('href="https://cinema.example/showtimes?movie_id=123"'));
	assert.ok(html.includes("Sắp chiếu"));
	assert.match(sharePageCsp, /default-src 'none'/);
	assert.match(sharePageCsp, /style-src 'sha256-/);
});
