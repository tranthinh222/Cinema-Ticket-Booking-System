import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openAdmin } from "./admin-login";

test("admin chọn ngày và giờ suất chiếu bằng lịch thống nhất", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/**", route => route.fulfill({ json: { data: [], pagination: { totalPages: 0 } } }));
  await openAdmin(page, "/admin/showtimes");

  await page.getByRole("button", { name: "Thêm suất chiếu", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  const input = page.getByRole("textbox", { name: "Giờ bắt đầu" });
  await page.getByRole("button", { name: "Mở lịch chọn giờ bắt đầu" }).click();
  const today = await page.evaluate(() => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date()));
  const displayed = `05/${today.slice(5, 7)}/${today.slice(0, 4)}`;
  await page.getByRole("button", { name: `Chọn ngày ${displayed}` }).click();
  await expect(input).toHaveValue(`${displayed} 09:00`);
  await page.getByLabel("Giờ chiếu").fill("14:25");
  await expect(input).toHaveValue(`${displayed} 14:25`);
  await page.getByRole("button", { name: "Xong" }).click();
  await expect(page.getByRole("button", { name: `Chọn ngày ${displayed}` })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations).toEqual([]);
});
