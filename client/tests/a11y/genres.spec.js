import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openAdmin } from "./admin-login";

test("admin manages genres through the API with confirmation and responsive access", async ({ page }) => {
  const rows = [
    { id: 1, name: "Hành động", slug: "hanh-dong", movie_count: 12 },
    { id: 3, name: "Hoạt hình", slug: "hoat-hinh", movie_count: 0 },
    { id: 4, name: "Hài", slug: "hai", movie_count: 0 },
    { id: 5, name: "Hình sự", slug: "hinh-su", movie_count: 0 },
  ];
  const writes = [];
  let canDelete = false;
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/genres?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const normalize = (value) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
    const matches = rows.filter((row) => normalize(row.name).includes(normalize(query.get("q") ?? "")))
      .sort((a, b) => a.name.localeCompare(b.name, "vi") * (query.get("order") === "desc" ? -1 : 1));
    const currentPage = Number(query.get("page") ?? 1);
    const limit = Number(query.get("limit") ?? 10);
    return route.fulfill({ json: { data: matches.slice((currentPage - 1) * limit, currentPage * limit), pagination: { page: currentPage, limit, total: matches.length, totalPages: Math.ceil(matches.length / limit) } } });
  });
  await page.route("**/api/genres", (route) => {
    const body = route.request().postDataJSON();
    writes.push({ method: "POST", body, authorization: route.request().headers().authorization });
    const saved = { id: 2, movie_count: 0, ...body };
    rows.push(saved);
    return route.fulfill({ status: 201, json: saved });
  });
  await page.route("**/api/genres/*", (route) => {
    const id = Number(new URL(route.request().url()).pathname.split("/").at(-1));
    const method = route.request().method();
    writes.push({ method, id, authorization: route.request().headers().authorization });
    if (method === "DELETE") {
      if (!canDelete) return route.fulfill({ status: 409, json: { error: "Dữ liệu đang được tham chiếu." } });
      rows.splice(rows.findIndex((row) => row.id === id), 1);
      return route.fulfill({ status: 204, body: "" });
    }
    const body = route.request().postDataJSON();
    const updated = rows.find((row) => row.id === id);
    Object.assign(updated, body);
    return route.fulfill({ json: updated });
  });

  await openAdmin(page, "/admin/genres");
  await expect(page.getByRole("heading", { name: "Quản lý thể loại" })).toBeVisible();
  const list = page.getByRole("table", { name: "Danh sách thể loại" });
  await expect(list.getByRole("row").nth(1)).toContainText("Hài");
  await expect(list.getByRole("row").nth(2)).toContainText("Hành động");
  await expect(list.getByRole("row").nth(3)).toContainText("Hình sự");
  await expect(list.getByRole("row").nth(4)).toContainText("Hoạt hình");

  await page.getByRole("button", { name: "Thêm thể loại" }).click();
  await expect(page.getByRole("dialog", { name: "Thêm thể loại" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Tên thể loại" })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const dialogAudit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(dialogAudit.violations).toEqual([]);
  await page.getByRole("textbox", { name: "Tên thể loại" }).fill("Hành động");
  await page.getByRole("textbox", { name: "Mã thể loại (slug)" }).focus();
  await expect(page.getByText("Tên thể loại đã tồn tại.")).toBeVisible();
  await page.getByRole("textbox", { name: "Tên thể loại" }).fill("Gia đình");
  await expect(page.getByRole("textbox", { name: "Mã thể loại (slug)" })).toHaveValue("gia-dinh");
  await page.getByRole("textbox", { name: "Mã thể loại (slug)" }).fill("hanh-dong");
  await page.getByRole("textbox", { name: "Tên thể loại" }).focus();
  await expect(page.getByText("Mã thể loại đã tồn tại.")).toBeVisible();
  await page.getByRole("textbox", { name: "Mã thể loại (slug)" }).fill("gia-dinh");
  await page.getByRole("textbox", { name: "Tên thể loại" }).fill("Gia đình tạm");
  await expect(page.getByRole("textbox", { name: "Mã thể loại (slug)" })).toHaveValue("gia-dinh");
  await page.getByRole("textbox", { name: "Tên thể loại" }).fill("Gia đình");
  await page.getByRole("textbox", { name: "Mã thể loại (slug)" }).focus();
  await page.keyboard.press("Enter");
  await expect(list).toContainText("Gia đình");
  await expect(list.getByRole("row", { name: /Gia đình gia-dinh/ })).toHaveClass(/bg-primary/);
  await expect(page.getByRole("status").filter({ hasText: "Đã thêm thể loại" })).toBeVisible();

  await page.getByRole("button", { name: "Tên thể loại ↑" }).click();
  await expect(list.getByRole("row").nth(1)).toContainText("Hoạt hình");
  await page.getByRole("button", { name: "Tên thể loại ↓" }).click();
  await expect(list.getByRole("row").nth(1)).toContainText("Gia đình");

  await page.getByRole("button", { name: "Sửa thể loại Gia đình" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Sửa thể loại “Gia đình”" })).toBeVisible();
  await page.getByRole("textbox", { name: "Tên thể loại" }).fill("Gia đình mới");
  await expect(page.getByRole("textbox", { name: "Mã thể loại (slug)" })).toHaveValue("gia-dinh");
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(list).toContainText("Gia đình mới");

  await page.getByRole("button", { name: "Xóa thể loại Hành động" }).click();
  await expect(page.getByRole("dialog", { name: "Xóa thể loại “Hành động”?" })).toContainText("Đang dùng cho 12 phim");
  await expect(page.getByRole("button", { name: "Xác nhận xóa" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(list).toContainText("Hành động");

  await page.getByRole("button", { name: "Xóa thể loại Gia đình mới" }).click();
  await page.getByRole("button", { name: "Xác nhận xóa" }).click();
  await expect(page.getByRole("alert")).toContainText("đang được phim sử dụng");
  canDelete = true;
  await page.getByRole("button", { name: "Xác nhận xóa" }).click();
  await expect(list).not.toContainText("Gia đình mới");

  await page.getByRole("searchbox", { name: "Tìm thể loại" }).fill("hanh dong");
  await expect(list.getByRole("row")).toHaveCount(2);
  await expect(list).toContainText("Hành động");
  await page.getByRole("searchbox", { name: "Tìm thể loại" }).fill("không có");
  await expect(page.getByText("Không tìm thấy kết quả cho “không có”")).toBeVisible();
  await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
  await expect(list).toContainText("Hành động");

  expect(writes).toEqual([
    { method: "POST", body: { name: "Gia đình", slug: "gia-dinh" }, authorization: "Bearer test-session" },
    { method: "PATCH", id: 2, authorization: "Bearer test-session" },
    { method: "DELETE", id: 2, authorization: "Bearer test-session" },
    { method: "DELETE", id: 2, authorization: "Bearer test-session" },
  ]);
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(audit.violations).toEqual([]);
  }
});
