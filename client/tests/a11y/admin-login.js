import { expect } from "@playwright/test";

export async function openAdmin(page, path, role = "admin") {
	const user = { id: 1, role };
	await page.route("**/api/auth/login", route => route.fulfill({json:{access_token:"test-session",expires_in:900}}));
	await page.route("**/api/auth/me", route => route.fulfill({json:user}));
	await page.goto(path);
	await page.getByLabel("Email").fill("test@example.invalid");
	await page.getByLabel("Mật khẩu").fill("test-input");
	await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
	await expect(page.getByRole("heading",{name:"Đăng nhập quản trị"})).toHaveCount(0);
}
