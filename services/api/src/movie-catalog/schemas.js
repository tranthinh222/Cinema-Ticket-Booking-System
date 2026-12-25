import { z } from "zod";

const id = z.coerce.number().int().positive();
const slug = z
	.string()
	.trim()
	.min(1)
	.max(160)
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const status = z.enum(["coming_soon", "now_showing", "ended"]);
const ageRating = z.enum(["P", "K", "T13", "T16", "T18"]);
const url = z.url().refine((value) => /^https?:\/\//.test(value));

export const movieListQuery = z.strictObject({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	status: status.optional(),
	genre: z.union([slug, z.array(slug).min(1).max(10)]).optional(),
	age_rating: ageRating.optional(),
	q: z.string().trim().min(1).max(100).optional(),
	sort: z
		.enum(["title", "release_date", "created_at", "duration_minutes"])
		.default("release_date"),
	order: z.enum(["asc", "desc"]).default("desc"),
});

export const autocompleteQuery = z.strictObject({
	q: z.string().trim().min(2).max(100),
	limit: z.coerce.number().int().min(1).max(20).default(10),
});

const movieFields = {
	title: z.string().trim().min(1).max(255),
	slug,
	description: z.string().trim().nullable(),
	duration_minutes: z.number().int().positive(),
	age_rating: ageRating,
	release_date: z.iso.date().nullable(),
	status,
	poster_url: url.nullable(),
	trailer_url: url.nullable(),
	director: z.string().trim().nullable(),
	cast_members: z.string().trim().nullable(),
	language: z.string().trim().nullable(),
	genre_ids: z
		.array(id)
		.min(1)
		.refine((ids) => new Set(ids).size === ids.length),
};

export const movieCreate = z.strictObject({
	...movieFields,
	description: movieFields.description.optional(),
	release_date: movieFields.release_date.optional(),
	status: movieFields.status.optional(),
	poster_url: movieFields.poster_url.optional(),
	trailer_url: movieFields.trailer_url.optional(),
	director: movieFields.director.optional(),
	cast_members: movieFields.cast_members.optional(),
	language: movieFields.language.optional(),
});
export const moviePatch = movieCreate
	.partial()
	.refine((value) => Object.keys(value).length > 0);

export const genreCreate = z.strictObject({
	name: z.string().trim().min(1).max(100),
	slug,
});
export const genrePatch = genreCreate
	.partial()
	.refine((value) => Object.keys(value).length > 0);
export const genreListQuery = z.strictObject({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	q: z.string().trim().min(1).max(100).optional(),
	order: z.enum(["asc", "desc"]).default("asc"),
});
export const idParam = id;
export const slugParam = slug;
