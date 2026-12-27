import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const cinemas = [
  { id: 1, name: "Rạp Sao Mai", city: "Hà Nội" },
  { id: 2, name: "Rạp Ánh Dương", city: "Đà Nẵng" },
  { id: 3, name: "Cụm rạp có tên rất dài để kiểm tra bộ lọc không tràn sang ô kế bên", city: "Hồ Chí Minh" },
];
const longRoom = "Phòng" + "A".repeat(50);
const slot = {
  movie_id: 5, movie_title: "Phim thử lịch chiếu", movie_slug: "phim-thu",
  duration_minutes: 100, age_rating: "T13", cinema_id: 1,
  cinema_name: cinemas[0].name, cinema_city: cinemas[0].city,
  room_name: longRoom, status: "on_sale",
};
const showtimes = [
  { ...slot, id: 11, format: "2D", starts_at: "2026-12-20T10:30:00.000Z" },
  { ...slot, id: 12, format: "3D", starts_at: "2026-12-20T12:00:00.000Z" },
  { ...slot, id: 13, format: "IMAX", starts_at: "2026-12-20T14:00:00.000Z" },
  { ...slot, id: 14, format: "2D", starts_at: "2026-12-21T10:30:00.000Z" },
  { ...slot, id: 15, format: "2D", starts_at: "2026-12-20T10:30:00.000Z",
    cinema_id: 2, cinema_name: cinemas[1].name, cinema_city: cinemas[1].city },
];

for (const width of [360, 768, 1160, 1280]) {
  test(`customer filters showtimes and selects a screening by keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const queries = [];
    await page.route("**/api/**", route => route.abort());
    await page.route("**/api/cinemas?*", route => route.fulfill({ json: { data: cinemas } }));
    await page.route("**/api/showtimes?*", route => {
      const params = new URL(route.request().url()).searchParams;
      queries.push(Object.fromEntries(params));
      const data = showtimes.filter(item => (
        item.status === params.get("status") &&
        (!params.has("cinema_id") || String(item.cinema_id) === params.get("cinema_id")) &&
        (!params.has("from") || item.starts_at >= params.get("from")) &&
        (!params.has("to") || item.starts_at < params.get("to"))
      ));
      return route.fulfill({ json: { data } });
    });

    await page.goto("/showtimes?date=2026-12-20");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Lịch chiếu", level: 1, exact: true })).toBeVisible();
    await expect(main.getByRole("heading", { name: slot.movie_title, level: 2 })).toBeVisible();
    const otherCinema = main.getByRole("article").getByText(cinemas[1].name, { exact: false });
    await expect(otherCinema).toBeVisible();
    const cinema = main.getByRole("combobox", { name: /^Cụm rạp/ });
    const date = main.getByLabel("Ngày chiếu");
    const format = main.getByRole("combobox", { name: /^Định dạng/ });
    const controls = [cinema, date, format];
    const boxes = await Promise.all(controls.map((control) => control.boundingBox()));
    for (let index = 0; index < controls.length; index++) {
      const labelBox = await controls[index].locator("xpath=ancestor::label").boundingBox();
      expect(boxes[index].x + boxes[index].width).toBeLessThanOrEqual(labelBox.x + labelBox.width + 1);
      if (index > 0 && Math.abs(boxes[index].y - boxes[index - 1].y) < 1) {
        expect(boxes[index].x).toBeGreaterThanOrEqual(boxes[index - 1].x + boxes[index - 1].width + 8);
      }
    }
    await cinema.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("option", { name: /Rạp Sao Mai/ })).toBeVisible();
    await page.getByRole("option", { name: /Rạp Sao Mai/ }).focus();
    await page.keyboard.press("Enter");
    await expect(cinema).toContainText(cinemas[0].name);
    await expect(otherCinema).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect(date).toBeFocused();

    const first = main.getByRole("link", { name: /17:30.*2D/ });
    const second = main.getByRole("link", { name: /19:00.*3D/ });
    const third = main.getByRole("link", { name: /21:00.*IMAX/ });
    await expect(first).toHaveAttribute("href", "/showtimes/11/seats");
    await expect(second).toHaveAttribute("href", "/showtimes/12/seats");
    await expect(third).toHaveAttribute("href", "/showtimes/13/seats");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(main.getByRole("img")).toHaveCount(0);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations).toEqual([]);

    await main.getByRole("button", { name: "Mở lịch chọn ngày" }).click();
    await expect(page.getByRole("button", { name: "Chọn ngày 20/12/2026" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Chọn ngày 21/12/2026" }).click();
    await expect(date).toHaveValue("21/12/2026");
    await expect(first).toHaveAttribute("href", "/showtimes/14/seats");
    await expect(second).toHaveCount(0);
    await expect(third).toHaveCount(0);
    await expect(page).toHaveURL(/cinema_id=1&date=2026-12-21$/);
    expect(queries.at(-1)).toMatchObject({
      status: "on_sale", cinema_id: "1",
      from: "2026-12-20T17:00:00.000Z", to: "2026-12-21T17:00:00.000Z",
    });
    // Start at the reset control to verify traversal of the results.
    await main.getByRole("button", { name: "Xem tất cả suất đang bán" }).focus();
    await page.keyboard.press("Tab");
    await expect(main.getByRole("link", { name: slot.movie_title })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(first).toBeFocused();
    await expect(first).not.toHaveCSS("box-shadow", "none");
    await first.press("Enter");
    await expect(page).toHaveURL(/\/showtimes\/14\/seats$/);
  });
}
