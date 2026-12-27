import { selectChoice } from "../select-choice";
import { openAdmin } from "./admin-login";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const sidebarName = "Điều hướng quản trị";
const openMenu = "Mở menu quản trị";

for (const width of [360, 768, 1280]) {
	test(`admin navigation, reflow and accessibility at ${width}px`, async ({ page }) => {
		const mobile = width < 768;
		await page.setViewportSize({ width, height: 800 });
		await page.route("**/api/cinemas?*", (route) =>
			route.fulfill({ json: { data: [], pagination: { totalPages: 0 } } }),
		);
		await openAdmin(page, "/admin");

		const main = page.getByRole("main");
		const sidebar = page.getByRole("navigation", { name: sidebarName });
		const overview = sidebar.getByRole("link", { name: "Tổng quan" });
		const toggle = page.getByRole("button", { name: openMenu });
		await expect(main.getByRole("heading", { level: 1 })).toHaveText("Tổng quan quản trị");

		await page.keyboard.press("Tab");
		await expect(page.getByRole("link", { name: "Đến nội dung chính" })).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(main).toBeFocused();

		if (mobile) {
			await expect(sidebar).toBeHidden();
			await toggle.click();
			await expect(page.getByRole("button", { name: "Đóng menu quản trị" })).toHaveAttribute("aria-expanded", "true");
		} else {
			await page.getByRole("button", { name: "Thu gọn thanh bên" }).click();
			await expect(sidebar).toBeVisible();
			await expect(page.getByRole("button", { name: "Mở rộng thanh bên" })).toHaveAttribute("aria-expanded", "false");
		}
		await expect(overview).toHaveAttribute("aria-current", "page");
		await checkAccessibilityAndReflow(page);

		const rooms = sidebar.getByRole("link", { name: "Phòng chiếu" });
		await rooms.click();
		await expect(page).toHaveURL(/\/admin\/rooms$/);
		await expect(main.getByRole("heading", { level: 1 })).toHaveText("Phòng chiếu");
		await expect(main.getByText("Chưa có cụm rạp.")).toBeVisible();
		await expect(main).toBeFocused();
		await expect(page.getByRole("navigation", { name: "Đường dẫn trang" }).locator('[aria-current="page"]')).toHaveText("Phòng chiếu");

		if (mobile) {
			await expect(sidebar).toBeHidden();
			await toggle.click();
		}
		await expect(rooms).toHaveAttribute("aria-current", "page");
		await expect(overview).not.toHaveAttribute("aria-current", "page");

		if (mobile) {
			await rooms.focus();
			await page.keyboard.press("Escape");
			await expect(sidebar).toBeHidden();
			await expect(toggle).toBeFocused();
		} else {
			await page.getByRole("button", { name: "Mở rộng thanh bên" }).click();
			await expect(page.getByRole("button", { name: "Thu gọn thanh bên" })).toHaveAttribute("aria-expanded", "true");
		}
		await checkAccessibilityAndReflow(page);

		await page.getByRole("link", { name: "Quản trị", exact: true }).click();
		await expect(page).toHaveURL(/\/admin$/);
		await expect(main.getByRole("heading", { level: 1 })).toHaveText("Tổng quan quản trị");
	});
}

async function checkAccessibilityAndReflow(page) {
	await page.evaluate(() => document.fonts.ready);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const results = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
		.analyze();
	expect(results.violations).toEqual([]);
}

test("opens admin routes directly and keeps the admin shell for unknown pages", async ({ page }) => {
	await page.route("**/api/admin/bookings?*", route => route.fulfill({ json: { data: [], pagination: { totalPages: 0 } } }));
	await page.route("**/api/cinemas?*", route => route.fulfill({ json: { data: [], pagination: { totalPages: 0 } } }));
	await openAdmin(page, "/admin/bookings");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quản lý đặt chỗ");
	const sidebar = page.getByRole("navigation", { name: sidebarName });
	await expect(sidebar.getByRole("link", { name: "Quản lý đặt chỗ" })).toHaveAttribute("aria-current", "page");

	await openAdmin(page, "/admin/unknown");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Không tìm thấy trang quản trị");
	await expect(sidebar).toBeVisible();
	await page.getByRole("link", { name: "Về tổng quan" }).click();
	await expect(page).toHaveURL(/\/admin$/);
	await page.getByRole("link", { name: "Trang khách" }).click();
	await expect(page.getByRole("navigation", { name: "Điều hướng chính" })).toBeVisible();
});

test("room updates use concise toasts and keep consecutive messages in a short stack", async ({ page }) => {
	const cinema = { id: 21, name: "Rạp Bình Minh", city: "Hà Nội", address: "16 Lê Duẩn", is_active: true };
	const room = { id: 42, name: "Phòng 1", screen_type: "standard", supports_3d: false, total_rows: 2, total_columns: 5, is_active: true };
	await page.setViewportSize({ width: 360, height: 800 });
	await page.route("**/api/cinemas**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/api/cinemas") return route.fulfill({ json: { data: [cinema], pagination: { totalPages: 1 } } });
		if (path === "/api/cinemas/21/rooms" && route.request().method() === "GET") {
			return route.fulfill({ json: { data: [room], pagination: { totalPages: 1 } } });
		}
		if (path === "/api/cinemas/21/rooms/42" && route.request().method() === "PATCH") {
			Object.assign(room, route.request().postDataJSON());
			return route.fulfill({ json: room });
		}
		return route.fulfill({ status: 404 });
	});
	await openAdmin(page, "/admin/rooms");
	for (const [before, after] of [["Phòng 1", "Phòng 2"], ["Phòng 2", "Phòng 3"]]) {
		await page.getByRole("button", { name: `Sửa ${before}` }).click();
		await page.getByRole("textbox", { name: "Tên phòng" }).fill(after);
		await page.getByRole("button", { name: "Lưu", exact: true }).click();
		await expect(page.getByRole("status").filter({ hasText: `Đã cập nhật “${after}”.` })).toBeVisible();
		await expect(page.getByRole("button", { name: `Sửa ${after}` })).toBeVisible();
	}
	const visibleToasts = page.locator('[data-sonner-toast][data-visible="true"]');
	await expect(visibleToasts).toHaveCount(2);
	await expect(visibleToasts.nth(0)).toContainText("Đã cập nhật “Phòng 3”.");
	await expect(visibleToasts.nth(1)).toContainText("Đã cập nhật “Phòng 2”.");
	const newerBox = await visibleToasts.nth(0).boundingBox();
	const olderBox = await visibleToasts.nth(1).boundingBox();
	expect(newerBox.y).toBeLessThan(olderBox.y);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("loads cinema, room and paginated seats and edits a draft without sending writes", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	const requests = [];
	const cinema = { id: 21, name: "Rạp Bình Minh", city: "Hà Nội", address: "16 Lê Duẩn", is_active: true };
	const room = { id: 42, name: "Phòng IMAX", screen_type: "imax", supports_3d: true, total_rows: 2, total_columns: 5, is_active: true };
	const seats = [
		{ id: 1, row_label: "A", column_number: 1, seat_type: "standard", span: 1, is_active: true },
		{ id: 2, row_label: "A", column_number: 2, seat_type: "vip", span: 1, is_active: false },
		{ id: 3, row_label: "B", column_number: 4, seat_type: "couple", span: 2, is_active: true },
	];
	const layoutPath = "/api/cinemas/21/rooms/42/seats";
	await page.route("**/api/cinemas**", async (route) => {
		const url = new URL(route.request().url());
		const method = route.request().method();
		requests.push({ method, path: url.pathname, page: url.searchParams.get("page") });
		const data = {
			"/api/cinemas": [cinema],
			"/api/cinemas/21/rooms": [room, { ...room, id: 43, name: "Phòng 02" }],
			"/api/cinemas/21/rooms/43/seats": [],
			[layoutPath]: url.searchParams.get("page") === "1" ? seats.slice(0, 2) : seats.slice(2),
		}[url.pathname];
		if (method !== "GET" || !data) return route.fulfill({ status: 404 });
		return route.fulfill({ json: { data, pagination: { totalPages: url.pathname === layoutPath ? 2 : 1 } } });
	});

	await openAdmin(page, "/admin/cinemas");
	await checkAccessibilityAndReflow(page);
	await page.getByRole("link", { name: "Xem phòng chiếu – Rạp Bình Minh" }).click();
	await expect(page).toHaveURL(/\/admin\/rooms\?cinemaId=21$/);
	await checkAccessibilityAndReflow(page);
	await page.getByRole("link", { name: "Xem sơ đồ ghế – Phòng IMAX" }).click();
	await expect(page).toHaveURL(/\/admin\/seat-maps\?cinemaId=21&roomId=42$/);
	await expect(page.getByRole("button", { name: "A1 · Ghế thường" })).toBeVisible();
	await expect(page.getByRole("button", { name: "A2 · Ghế VIP · Ngừng sử dụng" })).toBeVisible();
	await expect(page.getByRole("button", { name: "B4 · Ghế đôi" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Thêm ghế tại B5" })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Lưu sơ đồ" })).toBeDisabled();
	await checkAccessibilityAndReflow(page);
	const first = page.getByRole("button", { name: "A1 · Ghế thường" });
	await first.focus();
	await page.keyboard.press("ArrowRight");
	await expect(page.getByRole("button", { name: "A2 · Ghế VIP · Ngừng sử dụng" })).toBeFocused();
	await page.keyboard.press("Enter");
	await page.getByRole("button", { name: "Quay lại lưới ghế" }).click();
	await expect(page.getByRole("button", { name: "A2 · Ghế VIP · Ngừng sử dụng" })).toBeFocused();

	await page.getByRole("button", { name: "Thêm ghế tại B3" }).click();
	await selectChoice(page.getByRole("combobox", { name: "Loại ghế" }), "couple");
	const apply = page.getByRole("button", { name: "Áp dụng vào bản nháp" });
	await apply.click();
	await expect(page.getByRole("alert")).toContainText("chồng lên ghế khác");
	await page.getByRole("spinbutton", { name: "Cột bắt đầu" }).fill("5");
	await apply.click();
	await expect(page.getByRole("alert")).toContainText("vượt kích thước phòng");
	await page.getByRole("textbox", { name: "Hàng" }).fill("a");
	await page.getByRole("spinbutton", { name: "Cột bắt đầu" }).fill("4");
	await apply.click();
	await expect(page.getByRole("button", { name: "A4 · Ghế đôi · Bản nháp" })).toBeVisible();
	await page.getByRole("button", { name: "Bỏ ghế nháp" }).click();
	await expect(page.getByRole("button", { name: "Thêm ghế tại A4" })).toBeVisible();

	await page.getByRole("button", { name: "A1 · Ghế thường" }).click();
	await expect(page.getByRole("button", { name: "Xóa ghế" })).toBeEnabled();
	await selectChoice(page.getByRole("combobox", { name: "Loại ghế" }), "vip");
	await apply.click();
	await expect(page.getByRole("button", { name: "A1 · Ghế VIP · Bản nháp" })).toBeVisible();
	await selectChoice(page.getByRole("combobox", { name: "Phòng chiếu" }), "43");
	await page.getByRole("button", { name: "Tiếp tục chỉnh" }).click();
	await expect(page.getByRole("button", { name: "A1 · Ghế VIP · Bản nháp" })).toBeVisible();
	await page.goBack();
	await page.getByRole("dialog").waitFor();
	await page.keyboard.press("Escape");
	await expect(page).toHaveURL(/roomId=42$/);
	await page.getByRole("button", { name: "Hủy bản nháp" }).click();
	await expect(page.getByRole("button", { name: "A1 · Ghế thường" })).toBeVisible();
	await first.click();
	await selectChoice(page.getByRole("combobox", { name: "Loại ghế" }), "vip");
	await selectChoice(page.getByRole("combobox", { name: "Phòng chiếu" }), "43");
	await page.getByRole("button", { name: "Bỏ bản nháp và rời đi" }).click();
	await expect(page).toHaveURL(/roomId=43$/);
	await expect(page.getByText("0 ghế · 0 thay đổi nháp")).toBeVisible();
	const layoutPages = new Set(requests.filter(({ path }) => path === layoutPath).map(({ page }) => page));
	expect([...layoutPages]).toEqual(["1", "2"]);
	expect(requests.every(({ method }) => method === "GET")).toBe(true);
});
