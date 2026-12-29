import { selectChoice } from "../select-choice";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openAdmin } from "./admin-login";

const movie = { id: 1, title: "Chuyến tàu bình minh", slug: "chuyen-tau-binh-minh", status: "now_showing", age_rating: "T13", duration_minutes: 108, release_date: "2026-12-01", poster_url: null, genres: [{ id: 2, name: "Hành động", slug: "hanh-dong" }] };
const pagination = (data) => ({ data, pagination: { page: 1, limit: 12, total: data.length, totalPages: data.length ? 1 : 0 } });

for (const width of [360, 768, 1280]) {
  test(`menu thể loại không bị danh sách phim che khuất ở ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route("**/api/genres?*", (route) => route.fulfill({ json: pagination([
      { id: 1, name: "Bí ẩn", slug: "bi-an" },
      { id: 2, name: "Chính kịch", slug: "chinh-kich" },
      { id: 3, name: "Hài", slug: "hai" },
      { id: 4, name: "Hành động", slug: "hanh-dong" },
      { id: 5, name: "Hình sự", slug: "hinh-su" },
      { id: 6, name: "Hoạt hình", slug: "hoat-hinh" },
    ]) }));
    await page.route("**/api/movies?*", (route) => route.fulfill({ json: pagination([movie, { ...movie, id: 2, slug: "phim-thu-hai" }]) }));
    await page.goto("/movies");
    await expect(page.getByRole("link", { name: /Chuyến tàu bình minh/ }).first()).toBeVisible();
    await page.getByRole("button", { name: "Thể loại: Tất cả thể loại" }).focus();
    await page.keyboard.press("Enter");
    const option = page.getByRole("checkbox", { name: "Hành động" }).locator("..");
    await expect(option).toBeVisible();
    await option.scrollIntoViewIfNeeded();
    expect(await option.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const above = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return node.contains(above);
    })).toBe(true);
    await option.click();
    await expect(page).toHaveURL(/genre=hanh-dong/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const width of [360, 768, 1280]) {
  test(`khách mở lịch chiếu từ chi tiết phim bằng bàn phím ở ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const queries = [];
    await page.route("**/api/**", (route) => route.abort());
    await page.route("**/api/movies/chuyen-tau-binh-minh", (route) => route.fulfill({ json: movie }));
    await page.route("**/api/cinemas?*", (route) => route.fulfill({ json: { data: [] } }));
    await page.route("**/api/showtimes?*", (route) => {
      queries.push(new URL(route.request().url()).searchParams.get("movie_id"));
      return route.fulfill({ json: { data: [{ id: 11, movie_id: 1, starts_at: "2030-12-28T03:00:00.000Z", status: "on_sale", cinema_id: 1, cinema_name: "Rạp Sao Mai" }] } });
    });
    await page.goto(`/movies/${movie.slug}`);
    const link = page.getByRole("link", { name: "Xem lịch chiếu", exact: true });
    await expect(link).toHaveAttribute("href", `/showtimes?movie_id=${movie.id}&date=2030-12-28`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/showtimes\?movie_id=1&date=2030-12-28$/);
    await expect.poll(() => queries).toContain("1");
    const date = page.getByLabel("Ngày chiếu");
    await date.fill("2026-12-28");
    await expect(page).toHaveURL(/movie_id=1/);
    await expect.poll(() => queries.length).toBeGreaterThan(1);
    expect(queries.every((id) => id === "1")).toBe(true);
    const navigation = page.getByRole("navigation", { name: "Điều hướng chính" });
    const allShowtimes = navigation.getByRole("link", { name: "Lịch chiếu", exact: true });
    await expect(allShowtimes).toHaveAttribute("aria-current", "page");
    await allShowtimes.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/showtimes$/);
    await expect.poll(() => queries.at(-1)).toBeNull();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("lọc nhiều thể loại giữ URL và vô hiệu hóa đặt vé khi chưa mở bán", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const requests = [];
  await page.route("**/api/**", (route) => route.abort());
  await page.route("**/api/genres?*", (route) => route.fulfill({ json: pagination([
    { id: 2, name: "Hoạt hình", slug: "hoat-hinh" },
    { id: 3, name: "Hành động", slug: "hanh-dong" },
  ]) }));
  await page.route("**/api/movies?*", (route) => {
    requests.push(new URL(route.request().url()).searchParams.getAll("genre"));
    return route.fulfill({ json: pagination([movie]) });
  });
  await page.route("**/api/movies/chuyen-tau-binh-minh", (route) => route.fulfill({ json: { ...movie, status: "coming_soon" } }));
  await page.route("**/api/showtimes?*", (route) => route.fulfill({ json: { data: [] } }));
  await page.goto("/movies");
  await page.getByText("Tất cả thể loại").click();
  await page.getByRole("checkbox", { name: "Hành động" }).click();
  await expect(page).toHaveURL(/genre=hanh-dong/);
  await page.getByRole("checkbox", { name: "Hoạt hình" }).click();
  await expect(page).toHaveURL(/genre=hanh-dong&genre=hoat-hinh/);
  await expect(page.getByRole("checkbox", { name: "Hành động" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Hoạt hình" })).toBeChecked();
  await expect.poll(() => requests.at(-1)).toEqual(["hanh-dong", "hoat-hinh"]);
  await page.getByRole("button", { name: /Hành động/ }).click();
  await expect(page).toHaveURL(/genre=hoat-hinh/);
  await page.goto(`/movies/${movie.slug}`);
  await expect(page.getByRole("button", { name: "Chưa mở bán vé" })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(audit.violations).toEqual([]);
});

test("liên kết chia sẻ mở các suất sắp tới của đúng phim", async ({ page }) => {
  let requested;
  await page.route("**/api/cinemas?*", (route) => route.fulfill({ json: { data: [] } }));
  await page.route("**/api/showtimes?*", (route) => {
    requested = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: { data: [{ id: 11, movie_id: 1, movie_title: movie.title, movie_slug: movie.slug, duration_minutes: movie.duration_minutes, age_rating: movie.age_rating, cinema_id: 1, cinema_name: "Rạp Sao Mai", starts_at: "2030-12-28T03:00:00.000Z", format: "2D", room_name: "Phòng 1" }] } });
  });
  await page.goto("/showtimes?movie_id=1");
  await expect(page.getByLabel("Ngày chiếu")).toHaveValue("");
  await expect(page.getByRole("heading", { name: movie.title })).toBeVisible();
  expect(requested.get("movie_id")).toBe("1");
  expect(requested.has("from")).toBe(true);
  expect(requested.has("to")).toBe(false);
});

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
  await selectChoice(page.getByRole("combobox", { name: "Trạng thái" }), "now_showing");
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
  const editorHeader = editor.locator("header");
  const headerLayout = await editor.evaluate((form) => {
    const header = form.querySelector("header");
    const formBox = form.getBoundingClientRect();
    const headerBox = header.getBoundingClientRect();
    return { left: headerBox.left - formBox.left, right: formBox.right - headerBox.right,
      radius: parseFloat(getComputedStyle(header).borderTopLeftRadius) };
  });
  expect(headerLayout.left).toBeGreaterThanOrEqual(-1);
  expect(headerLayout.right).toBeGreaterThanOrEqual(-1);
  expect(headerLayout.radius).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect.poll(() => editorHeader.evaluate((header) => header.getBoundingClientRect().top)).toBeGreaterThan(64);
  await page.evaluate(() => window.scrollTo(0, 0));
  await editor.getByLabel("Tên phim", { exact: true }).fill("Phim mới");
  await expect(editor.getByLabel(/Mã phim/)).toHaveValue("phim-moi");
  await editor.getByLabel("Thời lượng (phút)").fill("105");
  await selectChoice(editor.getByLabel("Phân loại độ tuổi"), "T13");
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
  await selectChoice(page.getByLabel("Trạng thái"), "coming_soon");
  await expect(page.getByText(/Ngày khởi chiếu đã qua/)).toBeVisible();
  await expect.poll(() => page.title()).toBe("Sửa phim | StarReel Quản trị");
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

test("admin movie pagination uses the shared toolbar on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/movies?*", route => {
    const current = Number(new URL(route.request().url()).searchParams.get("page") ?? 1);
    return route.fulfill({ json: {
      data: [{ ...movie, id: current, title: `Phim trang ${current}`, slug: `phim-trang-${current}` }],
      pagination: { page: current, limit: 10, total: 11, totalPages: 2 },
    } });
  });
  await openAdmin(page, "/admin/movies");
  const pager = page.getByRole("navigation", { name: "Phân trang quản lý phim" });
  const table = page.getByRole("table", { name: "Danh sách phim trong hệ thống" });
  await expect(pager.getByRole("button", { name: "Trang trước" })).toBeDisabled();
  await pager.getByRole("button", { name: "Trang sau" }).click();
  await expect(table).toContainText("Phim trang 2");
  await expect(page).toHaveURL(/page=2/);
  await expect(pager).toContainText("Trang 2 / 2 · 11 mục");
  expect(await pager.evaluate((element, tableElement) => Boolean(element.compareDocumentPosition(tableElement) & Node.DOCUMENT_POSITION_FOLLOWING), await table.elementHandle())).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
