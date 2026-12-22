import { randomUUID, randomInt } from "node:crypto";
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
    const seat = await trx("seats").where({ room_id: room.id, is_active: true })
      .orderBy("id").first("id", "room_id", "row_label", "column_number", "span", "seat_type");
    if (!seat) throw new Error("The seeded room has no active seats.");

    const id = randomUUID().replaceAll("-", "");
    const code = `E2E${id.slice(0, 16).toUpperCase()}`;
    const startsAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + movie.duration_minutes * 60 * 1000);
    const [showtime] = await trx("showtimes").insert({
      movie_id: movie.id, room_id: room.id, cinema_id: room.cinema_id,
      format: "2D", starts_at: startsAt, ends_at: endsAt, status: "on_sale",
    }).returning("id");
    const [hold] = await trx("seat_holds").insert({
      showtime_id: showtime.id, token_hash: `e2e-${id}`,
      expires_at: new Date(startsAt.getTime()), released_at: new Date(),
    }).returning("id");
    await trx("showtime_seats").insert({
      showtime_id: showtime.id, seat_id: seat.id, room_id: room.id,
      row_label: seat.row_label, column_number: seat.column_number,
      span: seat.span, seat_type: seat.seat_type, status: "sold",
    });
    const [booking] = await trx("bookings").insert({
      code, showtime_id: showtime.id, hold_id: hold.id, user_id: null,
      customer_name: "Khách kiểm thử", customer_email: "guest-e2e@example.test",
      customer_phone: phone, status: "confirmed", confirmed_at: new Date(),
      seats_amount: 65000, combos_amount: 0, total_amount: 65000,
    }).returning("id");
    await trx("booking_seats").insert({
      booking_id: booking.id, showtime_id: showtime.id, seat_id: seat.id,
      seat_type: seat.seat_type, price: 65000,
    });
    await trx("tickets").insert({
      booking_id: booking.id, showtime_id: showtime.id, seat_id: seat.id,
      status: "active", qr_token: `e2e-${id}`,
    });
    await trx("payment_events").insert({
      event_id: `e2e-${id}`, booking_id: booking.id,
      payment_transaction_id: randomInt(1_000_000_000, 2_000_000_000),
      amount: 65000, type: "payment.succeeded", outcome: "applied",
    });
    return { code, movieTitle: movie.title, movieSlug: movie.slug,
      showtimeId: showtime.id, seatId: seat.id, bookingId: booking.id };
  });
});

test.afterAll(async () => {
  if (!database) return;
  try {
    if (fixture) await database.transaction(async (trx) => {
      await trx("payment_events").where({ booking_id: fixture.bookingId }).del();
      await trx("tickets").where({ booking_id: fixture.bookingId }).del();
      await trx("booking_seats").where({ booking_id: fixture.bookingId }).del();
      await trx("bookings").where({ id: fixture.bookingId }).del();
      await trx("showtime_seats").where({ showtime_id: fixture.showtimeId }).del();
      await trx("seat_holds").where({ showtime_id: fixture.showtimeId }).del();
      await trx("showtimes").where({ id: fixture.showtimeId }).del();
    });
  } finally {
    await database.destroy();
  }
});

test("guest finds a movie, looks up a paid ticket, and cancels with the booking phone", async ({ page }) => {
  await page.goto("/movies");
  await page.getByRole("searchbox", { name: "Tìm phim theo tên" }).fill(fixture.movieTitle);
  await page.getByRole("button", { name: "Tìm", exact: true }).click();
  await page.getByRole("heading", { name: fixture.movieTitle, exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/movies/${fixture.movieSlug}$`));
  await expect(page.getByRole("heading", { name: fixture.movieTitle, exact: true })).toBeVisible();

  await page.goto("/guest-bookings");
  await page.getByRole("textbox", { name: "Mã đặt vé" }).fill(fixture.code);
  await page.getByRole("button", { name: "Tra cứu", exact: true }).click();
  await expect(page.getByRole("heading", { name: fixture.movieTitle })).toBeVisible();
  await expect(page.getByText(fixture.code, { exact: true })).toBeVisible();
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
  await expect(page.getByRole("status").filter({ hasText: "Đã hủy vé" })).toBeVisible();

  await page.reload();
  await page.getByRole("textbox", { name: "Mã đặt vé" }).fill(fixture.code);
  await page.getByRole("button", { name: "Tra cứu", exact: true }).click();
  await expect(page.getByText("Đã hủy", { exact: true })).toBeVisible();
  const seat = await database("showtime_seats").where({ showtime_id: fixture.showtimeId, seat_id: fixture.seatId }).first("status");
  expect(seat.status).toBe("available");
  expect(await database("payment_events").where({ booking_id: fixture.bookingId, type: "payment.succeeded" }).count("id as count").first()).toMatchObject({ count: "1" });
});
