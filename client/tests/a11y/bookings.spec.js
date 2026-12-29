import { selectChoice } from "../select-choice";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openAdmin } from "./admin-login";

const booking = {
  id: 16, code: "DEMOBK01", status: "confirmed", created_at: "2026-12-15T12:30:00Z",
  total_amount: 195000, cinema: { id: 1, name: "Rạp mẫu Sao Mai" },
};

function bookingPage(data, totalPages = 1) {
  return { data, pagination: { totalPages } };
}

test("booking statuses have distinct badges with readable labels", async ({ page }) => {
  const cases = [
    { status: "pending", label: "Đang chờ" },
    { status: "confirmed", label: "Đã xác nhận" },
    { status: "cancelled", label: "Đã hủy" },
    { status: "expired", label: "Hết hạn" },
  ];
  await page.route("**/api/cinemas?*", route => route.fulfill({ json: { data: [] } }));
  await page.route("**/api/admin/bookings?*", route => route.fulfill({
    json: bookingPage(cases.map(({ status }, index) => ({ ...booking, id: index + 1, code: `BOOKING${index}`, status }))),
  }));
  await openAdmin(page, "/admin/bookings");

  const backgrounds = [];
  for (const [index, { label }] of cases.entries()) {
    const cell = page.getByRole("rowheader", { name: `BOOKING${index}` }).locator("..").getByRole("cell", { name: label });
    await expect(cell).toBeVisible();
    const badge = cell.locator("span");
    await expect(badge.locator("svg")).toBeVisible();
    backgrounds.push(await badge.evaluate(element => getComputedStyle(element).backgroundColor));
  }
  expect(new Set(backgrounds).size).toBe(cases.length);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations).toEqual([]);
});

for (const width of [360, 768, 1280]) test(`refund badges have matching height and spacing at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await page.route("**/api/cinemas?*", route => route.fulfill({ json: { data: [] } }));
  await page.route("**/api/admin/bookings?*", route => route.fulfill({
    json: bookingPage([{ ...booking, status: "cancelled", refund_pending: true }]),
  }));
  await openAdmin(page, "/admin/bookings");

  const badges = page.getByRole("row", { name: /DEMOBK01/ }).getByText("Chờ hoàn tiền").locator("..").locator("span");
  await expect(badges).toHaveCount(2);
  const [status, refund] = await badges.evaluateAll(elements => elements.map(element => {
    const { x, y, width: badgeWidth, height } = element.getBoundingClientRect();
    return { x, y, width: badgeWidth, height };
  }));
  expect(Math.abs(status.height - refund.height)).toBeLessThan(1);
  expect(refund.y >= status.y + status.height || refund.x >= status.x + status.width + 4).toBe(true);
});

for (const width of [360, 768, 1280]) test(`manager can open and close booking detail at ${width}px without gaining other admin permissions`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await page.route("**/api/cinemas?*", route => route.fulfill({ json: { data: [] } }));
  await page.route("**/api/admin/bookings?*", route => route.fulfill({ json: bookingPage([booking]) }));
  await page.route("**/api/admin/bookings/16", route => route.fulfill({ json: {
    ...booking,
    showtime: { movie_title: "Phim thử", room_name: "Phòng số 1", starts_at: booking.created_at, format: "2D" },
    seats_amount: 130000,
    combos_amount: 65000,
    seats: [{ row_label: "A", column_number: 1, span: 2, seat_type: "couple", unit_price: 130000 }],
    combos: [{ name: "Combo Sao Mai", quantity: 1, unit_price: 65000 }],
    confirmed_at: booking.created_at,
    cancelled_at: null,
  } }));
  const adminRequests = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/admin/")) {
      adminRequests.push(request);
    }
  });
  await openAdmin(page, "/admin/bookings", "manager");
  await expect(page.getByText(booking.code, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Áp dụng bộ lọc" })).toBeEnabled();
  await expect(page.getByLabel("Cụm rạp", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(result.violations).toEqual([]);

  const trigger = page.getByRole("button", { name: "Xem chi tiết DEMOBK01" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Chi tiết đặt chỗ DEMOBK01" });
  await expect(dialog.getByText("Phim thử")).toBeVisible();
  await expect(dialog.getByText("Đã xác nhận", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Ghế đôi · 2 vị trí/)).toBeVisible();
  await expect(dialog.getByText(/195\.000\s*₫/)).toBeVisible();
  await expect(dialog.getByText("Hoàn tiền", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const detailResult = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(detailResult.violations).toEqual([]);
  const close = dialog.getByRole("button", { name: "Đóng" });
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  const menu = page.getByRole("button", { name: "Mở menu quản trị" });
  if (await menu.isVisible()) await menu.click();
  await expect(page.getByRole("link", { name: "Cụm rạp", exact: true })).toHaveCount(0);
  const paths = new Set(adminRequests.map(request => `${request.method()} ${new URL(request.url()).pathname}`));
  expect(paths).toEqual(new Set(["GET /api/admin/bookings", "GET /api/admin/bookings/16"]));
  for (const request of adminRequests) {
    expect(new URL(request.url()).searchParams.has("cinema_id")).toBe(false);
    expect(request.headers().authorization).toBe("Bearer test-session");
  }
});

for (const width of [360, 768, 1280]) {
  test(`admin filters bookings with the keyboard at ${width}px and gets an empty-result announcement`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route("**/api/cinemas?*", route => route.fulfill({ json: bookingPage([booking.cinema]) }));
    await page.route("**/api/admin/bookings?*", route => {
      const code = new URL(route.request().url()).searchParams.get("code");
      return route.fulfill({ json: bookingPage(code ? [] : [booking]) });
    });
    await openAdmin(page, "/admin/bookings");
    await expect(page.getByRole("heading", { name: "Quản lý đặt chỗ", level: 1 })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Trạng thái" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Đã xác nhận" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const region = page.getByRole("region", { name: "Bảng đặt chỗ, có thể cuộn ngang" });
    const reset = page.getByRole("button", { name: "Xóa bộ lọc" });
    const apply = page.getByRole("button", { name: "Áp dụng bộ lọc" });
    await reset.focus();
    await page.keyboard.press("Tab");
    await expect(region).toBeFocused();
    await expect(region).toHaveCSS("outline-width", "2px");
    if (width === 360) {
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => region.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    }
    await page.getByRole("searchbox", { name: "Mã đặt chỗ" }).fill("MISSING");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Trạng thái")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Hoàn tiền")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Cụm rạp", { exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(apply).toBeFocused();
    await page.keyboard.press("Space");
    await expect(page.getByRole("heading", { name: "Không có đặt chỗ phù hợp", level: 2 })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Số kết quả đặt chỗ: 0." })).toHaveCount(1);
    await expect(apply).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations).toEqual([]);
  });
}

test("admin uses server filters and pagination and can close a missing detail", async ({ page }) => {
  const queries = [];
  await page.route("**/api/cinemas?*", route => route.fulfill({ json: bookingPage([booking.cinema]) }));
  await page.route("**/api/admin/bookings?*", route => {
    const params = new URL(route.request().url()).searchParams;
    queries.push(Object.fromEntries(params));
    if (params.has("code")) return route.fulfill({ json: bookingPage([booking]) });
    return route.fulfill({ json: bookingPage([
      params.get("page") === "1" ? booking : { ...booking, id: 17, code: "DEMOBK02" },
    ], 2) });
  });
  await page.route("**/api/admin/bookings/16", route => route.fulfill({ status: 404, json: { code: "NOT_FOUND" } }));
  await openAdmin(page, "/admin/bookings");
  await expect(page.getByRole("rowheader", { name: booking.code })).toBeVisible();
  await page.getByLabel("Trạng thái").click();
  const statuses = page.getByRole("option");
  expect(await statuses.evaluateAll(options => options.map(option => option.dataset.value))).toEqual([
    "", "pending", "confirmed", "cancelled", "expired",
  ]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Trang sau" }).click();
  await expect(page.getByRole("rowheader", { name: "DEMOBK02" })).toBeVisible();
  expect(queries.at(-1)).toEqual({ page: "2", limit: "20" });

  await page.getByLabel("Mã đặt chỗ").fill(" DEMOBK01 ");
  await selectChoice(page.getByLabel("Trạng thái"), "confirmed");
  await selectChoice(page.getByLabel("Cụm rạp", { exact: true }), "1");
  await page.getByRole("button", { name: "Áp dụng bộ lọc" }).click();
  await expect(page.getByRole("rowheader", { name: booking.code })).toBeVisible();
  expect(queries.at(-1)).toEqual({
    page: "1", limit: "20", code: "DEMOBK01", status: "confirmed", cinema_id: "1",
  });
  await page.getByRole("button", { name: "Xem chi tiết DEMOBK01" }).click();
  await expect(page.getByRole("alert")).toHaveText("Đặt chỗ không tồn tại hoặc nằm ngoài phạm vi truy cập.");
  await page.getByRole("button", { name: "Đóng" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Mã đặt chỗ")).toHaveValue(" DEMOBK01 ");
  await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
  await expect(page.getByLabel("Mã đặt chỗ")).toHaveValue("");
  await expect(page.getByLabel("Trạng thái")).toContainText("Tất cả");
  await expect(page.getByLabel("Cụm rạp", { exact: true })).toContainText("Tất cả");
});

test("booking pagination keeps keyboard focus through loading, error and page boundaries", async ({ page }) => {
  let failPage;
  const pendingFailure = new Promise(resolve => { failPage = resolve; });
  let pageTwoRequests = 0;
  await page.route("**/api/admin/bookings?*", async route => {
    const pageNumber = new URL(route.request().url()).searchParams.get("page");
    if (pageNumber === "1") return route.fulfill({ json: bookingPage([booking], 2) });
    pageTwoRequests++;
    if (pageTwoRequests === 1) {
      await pendingFailure;
      return route.fulfill({ status: 500, json: { error: "Fixture failure" } });
    }
    return route.fulfill({ json: bookingPage([{ ...booking, id: 17, code: "DEMOBK02" }], 2) });
  });

  await openAdmin(page, "/admin/bookings", "manager");
  const pager = page.getByRole("navigation", { name: "Phân trang đặt chỗ" });
  const previous = pager.getByRole("button", { name: "Trang trước" });
  const next = pager.getByRole("button", { name: "Trang sau" });
  await expect(previous).toBeDisabled();
  await next.focus();
  await page.keyboard.press("Enter");
  try {
    await expect(page.getByText("Đang tải danh sách đặt chỗ…")).toBeVisible();
    await expect(pager).toBeFocused();
    await expect(next).toBeDisabled();
    await expect.poll(() => pageTwoRequests).toBe(1);
    await page.keyboard.press("Enter");
  } finally {
    failPage();
  }
  await expect(page.getByRole("alert")).toHaveText("Không thể tải danh sách đặt chỗ.");
  await expect(pager).toBeFocused();
  await expect(previous).toBeEnabled();

  const retry = page.getByRole("button", { name: "Thử lại" });
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("rowheader", { name: "DEMOBK02" })).toBeVisible();
  await expect(pager.getByText("Trang 2 / 2")).toBeVisible();
  await expect(pager).toBeFocused();
  await expect(next).toBeDisabled();
  await page.keyboard.press("Tab");
  await expect(previous).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pager.getByText("Trang 1 / 2")).toBeVisible();
  await expect(pager).toBeFocused();
  await expect(previous).toBeDisabled();
  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  expect(pageTwoRequests).toBe(2);
});

test("a 401 from the booking API uses the existing expired session flow", async ({ page }) => {
  let expire;
  const responseReady = new Promise(resolve => { expire = resolve; });
  await page.route("**/api/admin/bookings?*", async route => {
    await responseReady;
    await route.fulfill({ status: 401, json: { code: "TOKEN_EXPIRED" } });
  });
  await openAdmin(page, "/admin/bookings", "manager");
  expire();
  await expect(page.getByText("Phiên đã hết hạn. Vui lòng đăng nhập lại.")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

for (const role of ["staff", "customer"]) {
  test(role + " cannot open booking management", async ({ page }) => {
    await openAdmin(page, "/admin/bookings", role);
    await expect(page.getByRole("heading", { name: "Bạn không có quyền truy cập trang này" })).toBeVisible();
  });
}
