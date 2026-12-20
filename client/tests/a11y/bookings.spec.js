import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openAdmin } from "./admin-login";

test("manager sees the booking integration state without business API calls or new admin permissions", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const businessRequests = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && !pathname.startsWith("/api/auth/")) {
      businessRequests.push(`${request.method()} ${pathname}`);
    }
  });
  await openAdmin(page, "/admin/bookings", "manager");
  await expect(page.getByText("Chưa kết nối dữ liệu đặt chỗ")).toBeVisible();
  await expect(page.getByRole("button", { name: "Áp dụng bộ lọc" })).toBeDisabled();
  await expect(page.getByLabel("Cụm rạp", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations).toEqual([]);
  await page.getByRole("button", { name: "Mở menu quản trị" }).click();
  await expect(page.getByRole("link", { name: "Cụm rạp", exact: true })).toHaveCount(0);
  expect(businessRequests).toEqual([]);
});

for (const role of ["staff", "customer"]) {
  test(role + " cannot open booking management", async ({ page }) => {
    await openAdmin(page, "/admin/bookings", role);
    await expect(page.getByRole("heading", { name: "Bạn không có quyền truy cập trang này" })).toBeVisible();
  });
}
