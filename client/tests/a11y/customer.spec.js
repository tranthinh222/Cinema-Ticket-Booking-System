import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const routes = ["/", "/movies", "/movies/example", "/guest-bookings", "/login", "/register", "/verify-email", "/missing"];
for (const width of [360, 768, 1280]) {
  for (const path of routes) {
    test(`${path} is accessible and fits ${width}px`, async ({
      page,
    }, testInfo) => {
      const errors = [];

      page.on("pageerror", (error) => errors.push(error.message));
      if (path === "/movies/example") {
        await page.route("**/api/movies/example", (route) => route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ id: 1, slug: "example", title: "Phim thử nghiệm", description: "Một câu chuyện tại rạp chiếu phim.", status: "now_showing", age_rating: "P", duration_minutes: 90, release_date: "2026-12-16", genres: [{ id: 1, name: "Gia đình", slug: "gia-dinh" }] }),
        }));
      }
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      if (path === "/movies/example") await expect(page.getByRole("heading", { name: "Phim thử nghiệm" })).toBeVisible();
      await expect(
        page.getByRole("navigation", { name: "Điều hướng chính" }),
      ).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(
        1,
      );
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);

      const results = await new AxeBuilder({ page })
        .withTags([
          "wcag2a",
          "wcag2aa",
          "wcag21a",
          "wcag21aa",
          "wcag22aa",
        ])
        .analyze();

      await testInfo.attach("accessibility", {
        body: JSON.stringify(results.violations, null, 2),
        contentType: "application/json",
      });
      expect(results.violations).toEqual([]);
      expect(errors).toEqual([]);

      for (const link of await page
        .locator('nav a, [data-slot="button"]')
        .all()) {
        // Parts shown only on wider screens (the featured movie) have no box here.
        if (!(await link.isVisible())) continue;
        const box = await link.boundingBox();
        expect(box.height).toBeGreaterThanOrEqual(44);
      }

      await page.screenshot({
        path: testInfo.outputPath("page.png"),
        fullPage: true,
      });
    });
  }
}

test("keyboard skip link and route focus work", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Hẹn bạn",
  );
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Đến nội dung chính" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("searchbox", { name: "Tìm phim theo tên" }),
  ).toBeFocused();
  await page.keyboard.type("Phim");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/movies\?q=Phim$/);
  await expect(page.getByRole("main")).toBeFocused();
  await expect(
    page.getByRole("link", { name: "Phim", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Hẹn bạn",
  );
});

test("320px reflow and reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Điều hướng chính" })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await page
      .getByRole("link", { name: "Xem lịch chiếu", exact: true })
      .evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe("0s");
});
