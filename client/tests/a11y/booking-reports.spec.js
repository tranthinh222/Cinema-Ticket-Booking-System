import { selectChoice } from "../select-choice";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { openAdmin } from "./admin-login";

const startsAt = new Date(Date.now() + 48 * 3_600_000).toISOString();
const booking = { code: "GUEST123", status: "confirmed", movieTitle: "Phim thử nghiệm", cinemaName: "Rạp Sao Mai", roomName: "Phòng 1", startsAt, seats: [{ label: "A1", type: "standard" }], totalAmount: 120000,
  cancellation: { eligible: true, refundAmount: 120000, refundPercent: 100,
    fullRefundDeadline: new Date(new Date(startsAt).getTime() - 24 * 3_600_000).toISOString(),
    deadline: new Date(new Date(startsAt).getTime() - 3 * 3_600_000).toISOString() } };

test("guest booking lookup and cancellation are keyboard accessible", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  let sentPhone;
  await page.route("**/api/guest-bookings/GUEST123", route => route.fulfill({ json: booking }));
  await page.route("**/api/guest-bookings/GUEST123/cancel", route => {
    sentPhone = route.request().postDataJSON().phone;
    return route.fulfill({ json: { ...booking, status: "cancelled", refundAmount: 120000, refundPercent: 100, refundedAt: null,
      cancellation: { ...booking.cancellation, eligible: false } } });
  });
  await page.goto("/guest-bookings");
  await page.getByRole("textbox", { name: "Mã đặt vé" }).fill("GUEST123");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Tra cứu", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Phim thử nghiệm" })).toBeVisible();
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 360, height: 800 });
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations).toEqual([]);
  await page.getByRole("textbox", { name: "Số điện thoại đã đặt vé" }).fill("0900000001");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Hủy vé" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Xác nhận hủy cả đơn vé?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Giữ vé" })).toBeFocused();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();
  expect(sentPhone).toBe("0900000001");
  await expect(page.getByRole("status").filter({ hasText: "Đã hủy vé · Khoản hoàn" })).toContainText("đang chờ rạp xử lý thủ công");
});

test("signed-in customer cancels an owned booking directly from lookup", async ({ page }) => {
  const owned = { ...booking, code: "ACCOUNT1", accountBooking: true };
  await page.route("**/api/auth/login", (route) => route.fulfill({ json: {
    access_token: "fixture-session", expires_in: 900,
    user: { id: 1, role: "customer", email: "test@example.invalid", full_name: "Khách hàng thử nghiệm" },
  } }));
  await page.route("**/api/guest-bookings/ACCOUNT1", (route) => {
    expect(route.request().headers().authorization).toBe("Bearer fixture-session");
    return route.fulfill({ json: owned });
  });
  let cancelled = false;
  await page.route("**/api/bookings/mine/ACCOUNT1/cancel", (route) => {
    expect(route.request().headers().authorization).toBe("Bearer fixture-session");
    cancelled = true;
    return route.fulfill({ json: { ...owned, status: "cancelled", refundAmount: 120000, refundPercent: 100, refundedAt: null,
      cancellation: { ...owned.cancellation, eligible: false } } });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/login");
  await page.getByLabel("Email").fill("test@example.invalid");
  await page.getByLabel("Mật khẩu").fill("fixture-input");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.getByRole("link", { name: "Tra cứu vé" }).click();
  await page.getByRole("textbox", { name: "Mã đặt vé" }).fill("ACCOUNT1");
  await page.getByRole("button", { name: "Tra cứu", exact: true }).click();
  await expect(page.getByRole("heading", { name: owned.movieTitle })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Số điện thoại đã đặt vé" })).toHaveCount(0);
  const cancelButton = page.getByRole("button", { name: "Hủy vé" });
  await cancelButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Xác nhận hủy cả đơn vé?" })).toBeVisible();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã hủy vé · Khoản hoàn" })).toContainText("đang chờ rạp xử lý thủ công");
  expect(cancelled).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations).toEqual([]);
});

test("invalid guest code clears a previous lookup error without calling the API", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/guest-bookings/*", (route) => {
    requests += 1;
    return route.fulfill({ status: 404, json: { code: "BOOKING_NOT_FOUND" } });
  });
  await page.goto("/guest-bookings");
  const input = page.getByRole("textbox", { name: "Mã đặt vé" });
  await input.fill("UNKNOWN1");
  await page.getByRole("button", { name: "Tra cứu", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Không tìm thấy vé với mã này");
  await input.fill("DEMO");
  await page.getByRole("button", { name: "Tra cứu", exact: true }).click();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Mã vé gồm 6–32 ký tự chữ, số hoặc dấu gạch nối.")).toBeVisible();
  await expect(page.locator(`#${await input.getAttribute("aria-describedby")}`)).toContainText("Mã vé gồm 6–32 ký tự");
  await expect(page.getByText("Không tìm thấy vé với mã này")).toHaveCount(0);
  expect(requests).toBe(1);
});

test("guest ticket deep link normalizes the code and loads its result", async ({ page }) => {
  await page.route("**/api/guest-bookings/GUEST123", (route) => route.fulfill({ json: booking }));
  await page.goto("/tra-cuu-ve?ma=%20guest123%20");
  await expect(page.getByRole("textbox", { name: "Mã đặt vé" })).toHaveValue("GUEST123");
  await expect(page.getByRole("heading", { name: "Phim thử nghiệm" })).toBeVisible();
});

test("signed-in admin sees account actions in one keyboard-accessible menu on the guest page", async ({ page }) => {
  await page.route("**/api/auth/login", (route) => route.fulfill({ json: {
    access_token: "test-session", expires_in: 900,
    user: { id: 1, email: "admin@example.invalid", full_name: "Quản trị viên mẫu", role: "admin" },
  } }));
  await page.goto("/login");
  await page.getByLabel("Email").fill("admin@example.invalid");
  await page.getByLabel("Mật khẩu").fill("test-password");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.getByRole("link", { name: "Trang khách" }).click();
  await page.getByRole("link", { name: "Tra cứu vé" }).click();
  await expect(page.getByRole("heading", { name: "Tra cứu vé" })).toBeVisible();
  const account = page.getByLabel("Tài khoản của Quản trị viên mẫu");
  await account.focus();
  await expect(account).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Tùy chọn tài khoản" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Hồ sơ cá nhân" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Quản trị" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Đăng xuất" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(account).toBeFocused();
});

test("manager report shows payment-based revenue and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/reports/sales?*", route => {
    const query = new URL(route.request().url()).searchParams;
    const day = query.get("to");
    return route.fulfill({ json: { period: { from: query.get("from"), to: day }, summary: { revenue: 120000, tickets: 1, soldTickets: 2, capacity: 10, occupancyPercent: 10 }, byDay: [{ day, revenue: 120000, tickets: 1, soldTickets: 2, capacity: 10, occupancyPercent: 10 }], byMovie: [{ id: 1, name: "Phim A", revenue: 80000, tickets: 1, soldTickets: 1, capacity: 5, occupancyPercent: 20 }, { id: 2, name: "Phim B", revenue: 40000, tickets: 0, soldTickets: 1, capacity: 5, occupancyPercent: 0 }], byCinema: [{ id: 2, name: "Rạp Sao Mai", revenue: 120000, tickets: 1, soldTickets: 2, capacity: 10, occupancyPercent: 10 }] } });
  });
  await openAdmin(page, "/admin/reports", "manager");
  await expect(page.getByRole("heading", { name: "Báo cáo", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "30 ngày" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "7 ngày" }).click();
  await expect(page.getByRole("button", { name: "7 ngày" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "30 ngày" }).click();
  await expect(page.getByText("120.000", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("textbox", { name: /Từ ngày/ })).toHaveValue(/\d{2}\/\d{2}\/\d{4}/);
  await page.getByRole("textbox", { name: /Từ ngày/ }).fill("20/12/2026");
  await expect(page.getByRole("button", { name: "30 ngày" })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Chọn từ ngày trên lịch" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Lịch: tháng trước" }).click();
  await page.getByRole("button", { name: "Chọn ngày 15/11/2026" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: /Từ ngày/ })).toHaveValue("15/11/2026");
  await page.getByRole("button", { name: "Chọn đến ngày trên lịch" }).click();
  await expect(page.getByRole("button", { name: /Chọn ngày \d{2}\/\d{2}\/\d{4}/ }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("progressbar", { name: "Tỉ lệ lấp đầy" })).toHaveAttribute("aria-valuenow", "10");
  await expect(page.getByRole("columnheader", { name: /Vé bán/ })).toBeVisible();
  await page.getByRole("button", { name: "Theo phim" }).click();
  const movieTable = page.getByRole("table", { name: "Báo cáo doanh thu theo phim" });
  await expect(movieTable.getByRole("row").nth(1)).toContainText("Phim A");
  await page.getByRole("button", { name: /Sắp xếp theo Doanh thu/ }).click();
  await expect(movieTable.getByRole("row").nth(1)).toContainText("Phim B");
  await page.getByRole("textbox", { name: /Từ ngày/ }).fill("31/02/2026");
  await page.getByRole("button", { name: "Xem báo cáo" }).click();
  await expect(page.getByRole("alert")).toContainText("dd/mm/yyyy");
  await page.getByRole("textbox", { name: /Từ ngày/ }).fill("20/12/2026");
  await page.getByRole("textbox", { name: /Đến ngày/ }).fill("21/12/2026");
  const request = page.waitForRequest((incoming) => incoming.url().includes("/api/reports/sales?") && new URL(incoming.url()).searchParams.get("from") === "2026-12-20");
  await page.getByRole("button", { name: "Xem báo cáo" }).click();
  await request;
  await selectChoice(page.getByRole("combobox", { name: "Gộp biểu đồ theo" }), "month");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Xuất CSV" }).click();
  const csvDownload = await download;
  expect(csvDownload.suggestedFilename()).toBe("bao-cao-2026-12-20-2026-12-21.csv");
  expect(await readFile(await csvDownload.path(), "utf8")).toContain('"Vé bán","2"');
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 360, height: 800 });
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations).toEqual([]);
});
