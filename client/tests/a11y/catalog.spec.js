import { selectChoice } from "../select-choice";
import { openAdmin } from "./admin-login";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("price filters use API dimensions and reset the current page", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.route("**/api/cinemas?*", route => route.fulfill({ json: {
		data: [{ id: 7, name: "Rạp Sao Mai" }], pagination: { totalPages: 1 },
	} }));
	const queries = [];
	await page.route("**/api/ticket-prices?*", route => {
		const params = new URL(route.request().url()).searchParams;
		queries.push(Object.fromEntries(params));
		const filtered = params.has("cinema_id");
		return route.fulfill({ json: {
			data: [{ id: 1, cinema_id: filtered ? 7 : null, format: "2D", seat_type: "vip", day_type: "weekday", price: 65000 }],
			pagination: { totalPages: filtered ? 1 : 2 },
		} });
	});
	await openAdmin(page, "/admin/ticket-prices");
	await expect(page.getByText(/65\.000\s*₫/)).toBeVisible();
	await expect(page.getByRole("button", { name: "Thêm mức giá" })).toBeEnabled();
	const pager = page.getByRole("navigation", { name: "Phân trang bảng giá vé" });
	await expect(pager.getByRole("button", { name: "Trang trước" })).toBeDisabled();
	await pager.getByRole("button", { name: "Trang sau" }).click();
	await expect(page.getByText("Trang 2 / 2")).toBeVisible();
	await selectChoice(page.getByLabel("Phạm vi"), "7");
	await expect(page.getByRole("rowheader", { name: "Rạp Sao Mai" })).toBeVisible();
	await selectChoice(page.getByLabel("Loại ghế"), "vip");
	await expect.poll(() => queries.at(-1)).toMatchObject({ page: "1", cinema_id: "7", seat_type: "vip" });
	await expect(page.getByRole("button", { name: /^Xóa mức giá/ })).toBeEnabled();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
	expect(report.violations).toEqual([]);
});

test("combos show loading, retry, status, admin actions and filtered empty state", async ({ page }) => {
	let release;
	const waiting = new Promise(resolve => { release = resolve; });
	let fail = true;
	await page.route("**/api/combos?*", async route => {
		await waiting;
		expect(route.request().method()).toBe("GET");
		if (fail) return route.fulfill({ status: 400, json: { error: "test" } });
		const inactive = new URL(route.request().url()).searchParams.get("is_active") === "false";
		return route.fulfill({ json: {
			data: inactive ? [] : [{ id: 1, name: "Combo đôi", price: 99000, is_active: true }],
			pagination: { totalPages: inactive ? 0 : 1 },
		} });
	});
	await openAdmin(page, "/admin/combos");
	await expect(page.getByText("Đang tải combo bắp nước")).toBeAttached();
	release();
	await expect(page.getByRole("alert")).toContainText("Không tải được dữ liệu");
	fail = false;
	await page.getByRole("button", { name: "Thử lại" }).click();
	await expect(page.getByRole("heading", { name: "Combo đôi" })).toBeVisible();
	await expect(page.getByText(/99\.000\s*₫/)).toBeVisible();
	for (const name of ["Thêm combo", "Sửa Combo đôi", "Xóa Combo đôi"]) {
		await expect(page.getByRole("button", { name, exact: true })).toBeEnabled();
	}
	await selectChoice(page.getByLabel("Trạng thái"), "false");
	await expect(page.getByText("Chưa có combo phù hợp")).toBeVisible();
});
