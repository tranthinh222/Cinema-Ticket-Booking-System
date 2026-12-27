import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const booking = {
  status: "confirmed",
  created_at: "2026-12-15T10:00:00.000Z",
  total_amount: 195000,
  showtime: {
    cinema_name: "Rạp Sao Mai", room_name: "Phòng" + "A".repeat(50), movie_title: "Phim lịch sử đặt vé",
    starts_at: "2026-12-20T12:30:00.000Z", format: "2D",
  },
  seats: [{ label: "A1", seat_type: "vip" }],
};

test("booking history distinguishes each status badge", async ({ page }) => {
  await page.route("**/api/auth/login", (route) => route.fulfill({ json: {
    access_token: "fixture-session", expires_in: 900,
    user: { id: 1, role: "customer", email: "test@example.invalid", full_name: "Khách hàng thử nghiệm" },
  } }));
  await page.route("**/api/bookings/mine?*", (route) => route.fulfill({ json: {
    data: ["pending", "confirmed", "cancelled", "expired"].map((status) => ({ ...booking, code: `HISTORY-${status}`, status })),
    pagination: { page: 1, limit: 10, offset: 0, total: 4, totalPages: 1 },
  } }));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/booking-history");
  await page.getByLabel("Email").fill("test@example.invalid");
  await page.getByLabel("Mật khẩu").fill("fixture-input");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  const labels = ["Chờ thanh toán", "Đã xác nhận", "Đã hủy", "Hết hạn"];
  const colors = [];
  for (const label of labels) {
    const badge = page.getByRole("article").getByText(label, { exact: true });
    await expect(badge).toBeVisible();
    colors.push(await badge.evaluate((element) => getComputedStyle(element).backgroundColor));
  }
  expect(new Set(colors).size).toBe(labels.length);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations).toEqual([]);
});

test("customer history is responsive and keeps keyboard focus across pages", async ({ page }) => {
  const requestedPages = [];
  await page.route("**/api/auth/login", (route) => route.fulfill({ json: {
    access_token: "fixture-session", expires_in: 900,
    user: { id: 1, role: "customer", email: "test@example.invalid", full_name: "Khách hàng thử nghiệm" },
  } }));
  await page.route("**/api/bookings/mine?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const current = Number(params.get("page"));
    expect(route.request().headers().authorization).toBe("Bearer fixture-session");
    requestedPages.push(current);
    return route.fulfill({ json: {
      data: [{ ...booking, code: "HISTORY-PAGE-" + current }],
      pagination: { page: current, limit: 10, offset: (current - 1) * 10, total: 11, totalPages: 2 },
    } });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/booking-history");
  await page.getByLabel("Email").fill("test@example.invalid");
  await page.getByLabel("Mật khẩu").fill("fixture-input");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("heading", { name: "Lịch sử đặt vé", level: 1, exact: true })).toBeVisible();
  await expect(page.getByText("HISTORY-PAGE-1")).toBeVisible();
  await page.getByLabel("Tài khoản của Khách hàng thử nghiệm", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Lịch sử đặt vé" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Tài khoản của Khách hàng thử nghiệm", { exact: true })).toBeFocused();
  const next = page.getByRole("button", { name: "Trang sau" });
  const previous = page.getByRole("button", { name: "Trang trước" });
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByRole("article").getByRole("heading", { level: 2, name: booking.showtime.movie_title })).toBeVisible();
    await expect(page.getByRole("article").getByText("Đã xác nhận", { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("img")).toHaveCount(0);
    await expect(previous).toBeDisabled();
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("HISTORY-PAGE-2")).toBeVisible();
    await expect(next).toBeFocused();
    await expect(next).not.toHaveCSS("box-shadow", "none");
    await expect(next).toBeDisabled();
    await page.keyboard.press("Shift+Tab");
    await expect(previous).toBeFocused();
    await expect(previous).toBeEnabled();
    await page.keyboard.press("Enter");
    await expect(page.getByText("HISTORY-PAGE-1")).toBeVisible();
    await expect(previous).toBeFocused();
    await expect(next).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations).toEqual([]);
  }
  expect(requestedPages).toContain(2);
});
