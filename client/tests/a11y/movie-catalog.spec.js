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
  await page.getByRole("link", { name: "Thêm phim" }).click();
  await expect(page).toHaveURL(/\/admin\/movies\/new/);
  const editor = page.getByRole("form", { name: "Thêm phim" });
  await expect(editor).toBeVisible();
  await editor.getByLabel("Tên phim", { exact: true }).fill("Phim mới");
  await expect(editor.getByLabel(/Mã phim/)).toHaveValue("phim-moi");
  await editor.getByLabel("Thời lượng (phút)").fill("105");
  await editor.getByLabel("Phân loại độ tuổi").selectOption("T13");
  await editor.getByLabel("Hành động").check();
  await editor.getByLabel(/Ngày khởi chiếu/).fill("20/12/2026");
  await editor.getByRole("button", { name: "Chọn ngày khởi chiếu trên lịch" }).click();
  await page.getByRole("button", { name: "Chọn ngày 21/12/2026" }).click();
  await editor.getByLabel("Liên kết video").fill("https://youtu.be/12345678901");
  await editor.getByRole("button", { name: "Thêm phim" }).click();
  await expect(page).toHaveURL(/\/admin\/movies$/);
  await expect(page.getByRole("status").filter({ hasText: "Đã thêm phim" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Phim mới");
  expect(writes).toEqual([{ body: expect.objectContaining({ title: "Phim mới", slug: "phim-moi", duration_minutes: 105, age_rating: "T13", release_date: "2026-12-21", trailer_url: "https://www.youtube.com/embed/12345678901", genre_ids: [2] }), authorization: "Bearer test-session" }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(audit.violations).toEqual([]);
});

test("admin sửa phim trên trang riêng và giữ bộ lọc khi quay lại", async ({ page }) => {
  const updated = { ...movie };
  let patch;
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/genres?*", (route) => route.fulfill({ json: pagination([{ id: 2, name: "Hành động", slug: "hanh-dong" }]) }));
  await page.route("**/api/movies?*", (route) => route.fulfill({ json: pagination([updated]) }));
  await page.route("**/api/movies/chuyen-tau-binh-minh", (route) => route.fulfill({ json: updated }));
  await page.route("**/api/movies/1", (route) => {
    patch = route.request().postDataJSON();
    Object.assign(updated, patch);
    return route.fulfill({ json: updated });
  });
  await openAdmin(page, "/admin/movies?status=now_showing&q=Chuyen");
  await page.getByRole("link", { name: `Sửa phim ${movie.title}` }).click();
  await expect(page).toHaveURL(/\/admin\/movies\/chuyen-tau-binh-minh\/edit\?status=now_showing&q=Chuyen/);
  await expect(page.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
  await page.getByLabel("Tên phim").fill("Chuyến tàu bình minh mới");
  await expect(page.getByLabel(/Mã phim/)).toHaveValue(movie.slug);
  await page.getByLabel("Trạng thái").selectOption("coming_soon");
  await expect(page.getByText(/Ngày khởi chiếu đã qua/)).toBeVisible();
  await expect.poll(() => page.title()).toBe("Sửa phim | Quản trị Cinema");
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(audit.violations).toEqual([]);
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Hủy" }).click();
  await expect(page.getByRole("heading", { name: /Sửa phim:/ })).toBeVisible();
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page).toHaveURL(/\/admin\/movies\?status=now_showing&q=Chuyen/);
  expect(patch).toMatchObject({ title: "Chuyến tàu bình minh mới", slug: movie.slug, status: "coming_soon" });
  await expect(page.getByRole("status").filter({ hasText: "Đã cập nhật phim" })).toBeVisible();
});
