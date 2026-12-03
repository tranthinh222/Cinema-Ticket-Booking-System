import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const sidebarName = "Điều hướng quản trị";
const openMenu = "Mở menu quản trị";

for (const width of [360, 768, 1280]) {
	test(`admin navigation, reflow and accessibility at ${width}px`, async ({ page }) => {
		const mobile = width < 768;
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/admin");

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
		await expect(main.getByRole("heading", { name: "Chưa triển khai" })).toBeVisible();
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
	await page.goto("/admin/bookings");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quản lý đặt chỗ");
	const sidebar = page.getByRole("navigation", { name: sidebarName });
	await expect(sidebar.getByRole("link", { name: "Quản lý đặt chỗ" })).toHaveAttribute("aria-current", "page");

	await page.goto("/admin/unknown");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Không tìm thấy trang quản trị");
	await expect(sidebar).toBeVisible();
	await page.getByRole("link", { name: "Về tổng quan" }).click();
	await expect(page).toHaveURL(/\/admin$/);
	await page.getByRole("link", { name: "Trang khách" }).click();
	await expect(page.getByRole("navigation", { name: "Điều hướng chính" })).toBeVisible();
});
