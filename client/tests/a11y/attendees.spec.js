import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openAdmin } from "./admin-login";

test("showtime picker stays open when pressed in the middle and selects only after an option click", async ({ page }) => {
  const showtimes = Array.from({ length: 100 }, (_, index) => ({
    id: index + 1,
    movie_id: 1,
    movie_title: "Phim thử nghiệm",
    room_name: "Phòng 1",
    starts_at: new Date(Date.UTC(2030, 0, 1, 2 + index)).toISOString(),
    status: "completed",
  }));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/cinemas?*", route => route.fulfill({ json: { data: [] } }));
  await page.route("**/api/showtimes?*", route => route.fulfill({ json: { data: showtimes } }));
  await page.route("**/api/showtimes/*/attendees", route => route.fulfill({ json: {
    data: [], summary: { total: 0, checked_in: 0, not_checked_in: 0 }, showtime: showtimes[0],
  } }));
  await openAdmin(page, "/admin/attendees");

  const picker = page.locator('button[aria-label="Suất chiếu"]');
  await expect(picker).toContainText("#1");
  const box = await picker.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(picker).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect(picker).toContainText("#1");
  await expect(page).not.toHaveURL(/showtime_id=/);

  const menuAudit = await new AxeBuilder({ page }).include('[role="listbox"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(menuAudit.violations).toEqual([]);
  await page.getByRole("option", { name: /\(#2\)/ }).click();
  await expect(picker).toHaveAttribute("aria-expanded", "false");
  await expect(picker).toContainText("#2");
  await expect(page).toHaveURL(/showtime_id=2/);
  const pageAudit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(pageAudit.violations).toEqual([]);

  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const currentBox = await picker.boundingBox();
    await page.mouse.click(currentBox.x + currentBox.width / 2, currentBox.y + currentBox.height / 2);
    await expect(picker).toHaveAttribute("aria-expanded", "true");
    await expect(picker).toContainText("#2");
    await page.keyboard.press("Escape");
    await expect(picker).toHaveAttribute("aria-expanded", "false");
    await picker.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker).toHaveAttribute("aria-expanded", "false");
  }
});
