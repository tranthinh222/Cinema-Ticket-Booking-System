import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openAdmin } from "./admin-login";

const movie = { id: 1, title: "Chuyến tàu bình minh", slug: "chuyen-tau-binh-minh", status: "now_showing", age_rating: "T13", duration_minutes: 108, release_date: "2026-12-01", poster_url: null, genres: [{ id: 2, name: "Hành động", slug: "hanh-dong" }] };
const pagination = (data) => ({ data, pagination: { page: 1, limit: 12, total: data.length, totalPages: data.length ? 1 : 0 } });

test("khách xem phim từ API, tìm autocomplete và lọc trên mobile", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/genres?*", (route) => route.fulfill({ json: pagination([{ id: 2, name: "Hành động", slug: "hanh-dong" }]) }));
  await page.route("**/api/movies?*", (route) => {
    const status = new URL(route.request().url()).searchParams.get("status");
    return route.fulfill({ json: pagination(status === "coming_soon" ? [] : [movie]) });
  });
  await page.route("**/api/movies/autocomplete?*", (route) => route.fulfill({ json: { data: [movie] } }));
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Chuyến tàu bình minh/ })).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Tìm phim theo tên" }).fill("Chuyến");
  await expect(page.getByRole("list", { name: "Gợi ý phim" }).getByRole("link", { name: movie.title })).toBeVisible();
  await page.getByRole("button", { name: "Tìm", exact: true }).click();
  await expect(page).toHaveURL(/\/movies\?q=Chuy/);
  await expect(page.getByRole("heading", { name: "Khám phá phim" })).toBeVisible();
  await page.getByRole("combobox", { name: "Trạng thái" }).selectOption("now_showing");
  await expect(page).toHaveURL(/status=now_showing/);
  await expect(page.getByText("Có 1 phim phù hợp.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(audit.violations).toEqual([]);
});

test("admin thêm phim qua API và bảng cập nhật", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const rows = [movie];
  const writes = [];
  await page.route("**/api/genres?*", (route) => route.fulfill({ json: pagination([{ id: 2, name: "Hành động", slug: "hanh-dong" }]) }));
  await page.route("**/api/movies?*", (route) => route.fulfill({ json: pagination(rows) }));
  await page.route("**/api/movies", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const body = route.request().postDataJSON();
    writes.push({ body, authorization: route.request().headers().authorization });
    const added = { ...body, id: 3, genres: [{ id: 2, name: "Hành động", slug: "hanh-dong" }] };
    rows.push(added);
    return route.fulfill({ status: 201, json: added });
  });
  await openAdmin(page, "/admin/movies");
  await expect(page.getByRole("heading", { name: "Quản lý phim" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Danh sách phim trong hệ thống" })).toContainText(movie.title);
  await page.getByRole("button", { name: "Thêm phim" }).click();
  await page.getByLabel("Tên phim *").fill("Phim mới");
  await page.getByLabel(/Mã phim/).fill("phim-moi");
  await page.getByLabel("Thời lượng (phút) *").fill("105");
  await page.getByLabel("Hành động").check();
  await page.getByRole("button", { name: "Thêm phim" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "Đã thêm phim" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Phim mới");
  expect(writes).toEqual([{ body: expect.objectContaining({ title: "Phim mới", slug: "phim-moi", duration_minutes: 105, genre_ids: [2] }), authorization: "Bearer test-session" }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(audit.violations).toEqual([]);
});
