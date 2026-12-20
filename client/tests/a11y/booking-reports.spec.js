import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { openAdmin } from "./admin-login";

const booking = { code: "GUEST123", status: "confirmed", movieTitle: "Phim thử nghiệm", cinemaName: "Rạp Sao Mai", roomName: "Phòng 1", startsAt: "2026-12-25T12:00:00Z", seats: [{ label: "A1", type: "standard" }], totalAmount: 120000, cancellation: { eligible: true } };

test("guest booking lookup and cancellation are keyboard accessible", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  let sentPhone;
  await page.route("**/api/guest-bookings/GUEST123", route => route.fulfill({ json: booking }));
  await page.route("**/api/guest-bookings/GUEST123/cancel", route => {
    sentPhone = route.request().postDataJSON().phone;
    return route.fulfill({ json: { ...booking, status: "cancelled", cancellation: { eligible: false } } });
  });
  page.on("dialog", dialog => dialog.accept());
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
  expect(sentPhone).toBe("0900000001");
  await expect(page.getByRole("status").filter({ hasText: "Đã hủy vé" })).toBeVisible();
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
  await expect(page.getByText("120.000", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("textbox", { name: /Từ ngày/ })).toHaveValue(/\d{2}\/\d{2}\/\d{4}/);
  await page.getByRole("textbox", { name: /Từ ngày/ }).fill("20/12/2026");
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
  await page.getByRole("combobox", { name: "Gộp biểu đồ theo" }).selectOption("month");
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
