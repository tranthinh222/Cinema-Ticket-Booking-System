import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import knex from "knex";

const phone = "0900000002";
let database;
let fixture;

test.beforeAll(async () => {
  const connection = process.env.E2E_DATABASE_URL;
  if (!connection) throw new Error("Set E2E_DATABASE_URL to the local Docker cinema_api database.");
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(connection).hostname)) {
    throw new Error("E2E fixtures only run against a local database.");
  }
  database = knex({ client: "pg", connection, pool: { min: 0, max: 2 } });
  fixture = await database.transaction(async (trx) => {
    const movie = await trx("movies").where({ status: "now_showing" }).whereNull("deleted_at")
      .orderBy("id").first("id", "title", "slug", "duration_minutes");
    const room = await trx("rooms").where({ is_active: true, screen_type: "standard" })
      .orderBy("id").first("id", "cinema_id");
    if (!movie || !room) throw new Error("Seed the movie catalog and cinema setup before E2E tests.");
    const seats = await trx("seats").where({ room_id: room.id, is_active: true })
      .orderBy(["row_label", "column_number", "id"])
      .select("id", "room_id", "row_label", "column_number", "span", "seat_type");
    const seat = seats.find((item) => item.seat_type === "standard" && item.span === 1);
    if (!seat) throw new Error("The seeded room needs a standard seat.");

    const startsAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + movie.duration_minutes * 60 * 1000);
    const [showtime] = await trx("showtimes").insert({
      movie_id: movie.id, room_id: room.id, cinema_id: room.cinema_id,
      format: "2D", starts_at: startsAt, ends_at: endsAt, status: "on_sale",
    }).returning("id");
    await trx("showtime_seats").insert(seats.map((item) => ({
      showtime_id: showtime.id, seat_id: item.id, room_id: room.id,
      row_label: item.row_label, column_number: item.column_number,
      span: item.span, seat_type: item.seat_type, status: "available",
    })));
    return {
      showtimeId: showtime.id, movieTitle: movie.title, movieSlug: movie.slug, seatId: seat.id,
      seatLabel: `${seat.row_label}${seat.column_number}`,
      date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(startsAt),
    };
  });
});

test.afterAll(async () => {
  if (!database) return;
  try {
    if (fixture) await database.transaction(async (trx) => {
      const bookingIds = (await trx("bookings").where({ showtime_id: fixture.showtimeId }).select("id"))
        .map(({ id }) => id);
      if (bookingIds.length) {
        await trx("payment_events").whereIn("booking_id", bookingIds).del();
        await trx("tickets").whereIn("booking_id", bookingIds).del();
        await trx("booking_combos").whereIn("booking_id", bookingIds).del();
        await trx("booking_seats").whereIn("booking_id", bookingIds).del();
        await trx("bookings").whereIn("id", bookingIds).del();
      }
      await trx("showtime_seats").where({ showtime_id: fixture.showtimeId }).del();
      await trx("seat_holds").where({ showtime_id: fixture.showtimeId }).del();
      await trx("showtimes").where({ id: fixture.showtimeId }).del();
    });
  } finally {
    await database.destroy();
  }
});

test("guest books and pays through the UI, then looks up and cancels the ticket", async ({ page }) => {
  test.setTimeout(90_000);
  const email = `guest-e2e-${randomUUID().slice(0, 8)}@example.test`;

  await page.goto("/movies");
  await page.getByRole("searchbox", { name: "Tìm phim theo tên" }).fill(fixture.movieTitle);
  await page.getByRole("button", { name: "Tìm", exact: true }).click();
  await page.getByRole("heading", { name: fixture.movieTitle, exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/movies/${fixture.movieSlug}$`));
  await page.getByRole("link", { name: "Xem lịch chiếu", exact: true }).click();
  await page.getByLabel("Ngày chiếu").fill(fixture.date);
  await page.locator(`a[href="/showtimes/${fixture.showtimeId}/seats"]`).click();

  await page.getByRole("button", { name: new RegExp(`^${fixture.seatLabel}\\b`) }).click();
  await page.getByRole("button", { name: "Giữ ghế & tiếp tục đặt vé" }).click();
  await expect(page).toHaveURL(/\/booking\/\d+/);
  await page.getByRole("button", { name: "Bỏ qua bắp nước" }).click();
  await page.getByLabel(/Họ và tên/).fill("Khách kiểm thử");
  await page.getByLabel(/Email nhận vé/).fill(email);
  await page.getByLabel(/Số điện thoại/).fill(phone);
  await page.getByRole("button", { name: "Xem tóm tắt đơn" }).click();
  await page.getByRole("button", { name: "Xác nhận đặt vé" }).click();
  await expect(page.getByRole("heading", { name: "Cổng thanh toán giả lập" })).toBeVisible();
  await page.getByRole("button", { name: "Xác nhận thanh toán thành công" }).click();
  await expect(page.getByRole("heading", { name: "Thanh toán thành công" })).toBeVisible();

  const code = (await page.getByText("Mã đặt chỗ", { exact: true }).locator("..").locator("dd").innerText()).trim();
  expect(code).toMatch(/^[A-Z2-9]{8}$/);
  await expect.poll(async () => (await database("bookings").where({ code }).first("status"))?.status)
    .toBe("confirmed");
  await page.getByRole("link", { name: "Tra cứu đặt chỗ" }).click();
  await expect(page.getByRole("textbox", { name: "Mã đặt vé" })).toHaveValue(code);
  await expect(page.getByRole("heading", { name: fixture.movieTitle })).toBeVisible();
  await expect(page.getByText("Hiệu lực", { exact: true })).toBeVisible();

  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("textbox", { name: "Số điện thoại đã đặt vé" }).fill("0900000000");
  await page.getByRole("button", { name: "Hủy vé" }).click();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();
  await expect(page.getByRole("alert")).toContainText("không khớp");
  await page.getByRole("textbox", { name: "Số điện thoại đã đặt vé" }).fill(phone);
  await page.getByRole("button", { name: "Hủy vé" }).click();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã hủy · Đã hoàn" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("textbox", { name: "Mã đặt vé" })).toHaveValue(code);
  await expect(page.getByText("Đã hủy", { exact: true })).toBeVisible();
  const cancelled = await database("bookings").where({ code }).first("total_amount", "refund_amount", "refund_percent", "refunded_at");
  expect(cancelled.refund_percent).toBe(100);
  expect(cancelled.refund_amount).toBe(cancelled.total_amount);
  expect(cancelled.refunded_at).not.toBeNull();
  const seat = await database("showtime_seats").where({ showtime_id: fixture.showtimeId, seat_id: fixture.seatId }).first("status");
  expect(seat.status).toBe("available");
  const paid = await database("payment_events").where({ booking_id: (await database("bookings").where({ code }).first("id")).id, type: "payment.succeeded" }).count("id as count").first();
  expect(paid.count).toBe("1");
});
