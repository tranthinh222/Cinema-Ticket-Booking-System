import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openAdmin } from "./admin-login";

test("manager sees the booking integration state without network calls or new admin permissions", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const requests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url());
  });
  await openAdmin(page, "/admin/bookings", "manager");
  await expect(page.getByText("Chưa kết nối dữ liệu đặt chỗ")).toBeVisible();
  await expect(page.getByRole("button", { name: "Áp dụng bộ lọc" })).toBeDisabled();
  await expect(page.getByLabel("Cụm rạp", { exact: true })).toHaveCount(0);
  expect(requests.map(url => new URL(url).pathname)).toEqual(["/api/auth/login", "/api/auth/me"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations).toEqual([]);
  await page.getByRole("button", { name: "Mở menu quản trị" }).click();
  await expect(page.getByRole("link", { name: "Cụm rạp", exact: true })).toHaveCount(0);
});

for (const role of ["staff", "customer"]) {
  test(role + " cannot open booking management", async ({ page }) => {
    await openAdmin(page, "/admin/bookings", role);
    await expect(page.getByRole("heading", { name: "Bạn không có quyền truy cập trang này" })).toBeVisible();
  });
}
