import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const booking = {
  status: "confirmed",
  created_at: "2026-12-15T10:00:00.000Z",
  total_amount: 195000,
  showtime: {
    cinema_name: "Rạp Sao Mai", room_name: "Phòng 1", movie_title: "Phim lịch sử đặt vé",
    starts_at: "2026-12-20T12:30:00.000Z", format: "2D",
  },
  seats: [{ label: "A1", seat_type: "vip" }],
};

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
  const next = page.getByRole("button", { name: "Trang sau" });
  const previous = page.getByRole("button", { name: "Trang trước" });
  await expect(previous).toBeDisabled();
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("HISTORY-PAGE-2")).toBeVisible();
  await expect(next).toBeFocused();
  await expect(next).toBeDisabled();
  await page.keyboard.press("Shift+Tab");
  await expect(previous).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("HISTORY-PAGE-1")).toBeVisible();
  await expect(previous).toBeFocused();
  expect(requestedPages).toContain(2);
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(violations).toEqual([]);
  }
});
