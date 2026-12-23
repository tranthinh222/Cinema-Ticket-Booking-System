import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import knex from "knex";

let database;
let fixture;

function requireLocalDatabaseUrl() {
  const connection = process.env.E2E_DATABASE_URL;
  if (!connection) {
    throw new Error("Set E2E_DATABASE_URL to the local Docker cinema_api database.");
  }
  const url = new URL(connection);
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) {
    throw new Error("E2E fixtures only run against a local database.");
  }
  return connection;
}

test.beforeAll(async () => {
  const connection = requireLocalDatabaseUrl();
  database = knex({ client: "pg", connection, pool: { min: 0, max: 2 } });

  fixture = await database.transaction(async (trx) => {
    const movie = await trx("movies")
      .where({ status: "now_showing" })
      .whereNull("deleted_at")
      .orderBy("id")
      .first("id", "title", "duration_minutes");
    const room = await trx("rooms")
      .where({ is_active: true, screen_type: "standard" })
      .orderBy("id")
      .first("id", "cinema_id");

    if (!movie || !room) {
      throw new Error("Seed the movie catalog and cinema setup before E2E tests.");
    }

    const seats = await trx("seats")
      .where({ room_id: room.id, is_active: true })
      .orderBy(["row_label", "column_number", "id"])
      .select("id", "row_label", "column_number", "span", "seat_type");

    if (seats.length < 3) {
      throw new Error("The seeded room needs at least 3 active seats.");
    }

    const startsAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + movie.duration_minutes * 60 * 1000);

    const [showtime] = await trx("showtimes")
      .insert({
        movie_id: movie.id,
        room_id: room.id,
        cinema_id: room.cinema_id,
        format: "2D",
        starts_at: startsAt,
        ends_at: endsAt,
        status: "on_sale",
      })
      .returning("id");

    await trx("showtime_seats").insert(
      seats.map((seat) => ({
        showtime_id: showtime.id,
        seat_id: seat.id,
        room_id: room.id,
        row_label: seat.row_label,
        column_number: seat.column_number,
        span: seat.span,
        seat_type: seat.seat_type,
        status: "available",
      })),
    );

    return {
      showtimeId: showtime.id,
      movieTitle: movie.title,
      seatSuccess: seats[0],
      seatFailure: seats[1],
      seatCancel: seats[2],
    };
  });
});

test.afterAll(async () => {
  if (!database) return;
  try {
    if (fixture) {
      await database.transaction(async (trx) => {
        const bookingRows = await trx("bookings").where({ showtime_id: fixture.showtimeId }).select("id");
        const bookingIds = bookingRows.map((row) => row.id);
        if (bookingIds.length > 0) {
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
    }
  } finally {
    await database.destroy();
  }
});

async function startBookingForSeat(page, showtimeId, seat, customer) {
  await page.goto(`/showtimes/${showtimeId}/seats`);
  const seatLabel = `${seat.row_label}${seat.column_number}`;
  await page.getByRole("button", { name: new RegExp(`^${seatLabel}\\b`) }).click();
  await page.getByRole("button", { name: "Giữ ghế & tiếp tục đặt vé" }).click();

  await expect(page).toHaveURL(/\/booking\/\d+/);
  await expect(page.getByRole("heading", { name: "Đặt vé xem phim" })).toBeVisible();

  await page.getByRole("button", { name: "Bỏ qua bắp nước" }).click();
  await expect(page.getByRole("heading", { name: "Bước 2: Thông tin khách hàng" })).toBeVisible();

  await page.getByLabel(/Họ và tên/).fill(customer.fullName);
  await page.getByLabel(/Email nhận vé/).fill(customer.email);
  await page.getByLabel(/Số điện thoại/).fill(customer.phone);
  await page.getByRole("button", { name: "Xem tóm tắt đơn" }).click();

  await page.getByRole("button", { name: "Xác nhận đặt vé" }).click();
  await expect(page).toHaveURL(/\/payments\/\d+/);
  await expect(page.getByRole("heading", { name: "Cổng thanh toán giả lập" })).toBeVisible();
}

test("customer completes booking, pays via mock gateway, receives e-ticket email, and looks up ticket", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const email = `e2e-ok-${randomUUID().slice(0, 8)}@example.test`;

  await startBookingForSeat(page, fixture.showtimeId, fixture.seatSuccess, {
    fullName: "Khách Đặt Vé E2E",
    email,
    phone: "0901234567",
  });

  await page.getByRole("button", { name: "Xác nhận thanh toán thành công" }).click();
  await expect(page).toHaveURL(/\/booking\/result/);
  await expect(page.getByRole("heading", { name: "Thanh toán thành công" })).toBeVisible();

  let booking;
  await expect
    .poll(async () => {
      booking = await database("bookings")
        .where({ showtime_id: fixture.showtimeId, customer_email: email })
        .first("id", "code", "status");
      return booking?.status;
    })
    .toBe("confirmed");

  const soldSeat = await database("showtime_seats")
    .where({ showtime_id: fixture.showtimeId, seat_id: fixture.seatSuccess.id })
    .first("status");
  expect(soldSeat.status).toBe("sold");

  const tickets = await database("tickets").where({ booking_id: booking.id });
  expect(tickets).toHaveLength(1);
  expect(tickets[0].status).toBe("active");
  expect(tickets[0].qr_token).toBeTruthy();

  const events = await database("payment_events").where({ booking_id: booking.id, type: "payment.succeeded" });
  expect(events).toHaveLength(1);

  // Verify e-ticket email arrived in Mailpit
  await expect
    .poll(async () => {
      const res = await request.get(`http://127.0.0.1:8025/api/v1/messages?limit=20`);
      if (!res.ok()) return false;
      const body = await res.json();
      return (body.messages || []).some(
        (msg) =>
          (msg.To || []).some((to) => to.Address === email) &&
          String(msg.Subject || "").includes(booking.code),
      );
    })
    .toBe(true);

  // Guest ticket lookup with the generated booking code
  await page.goto("/guest-bookings");
  await page.getByRole("textbox", { name: "Mã đặt vé" }).fill(booking.code);
  await page.getByRole("button", { name: "Tra cứu", exact: true }).click();
  await expect(page.getByRole("heading", { name: fixture.movieTitle })).toBeVisible();
  await expect(page.getByText(booking.code, { exact: true })).toBeVisible();
  await expect(page.getByText("Hiệu lực", { exact: true })).toBeVisible();
});

test("failed payment cancels booking and releases held seat back to available", async ({ page }) => {
  test.setTimeout(90_000);
  const email = `e2e-fail-${randomUUID().slice(0, 8)}@example.test`;

  await startBookingForSeat(page, fixture.showtimeId, fixture.seatFailure, {
    fullName: "Khách Hủy Thanh Toán",
    email,
    phone: "0901234568",
  });

  await page.getByRole("button", { name: "Mô phỏng thanh toán thất bại" }).click();
  await expect(page).toHaveURL(/\/booking\/result/);
  await expect(page.getByRole("heading", { name: "Thanh toán chưa thành công" })).toBeVisible();

  await expect
    .poll(async () => {
      const booking = await database("bookings")
        .where({ showtime_id: fixture.showtimeId, customer_email: email })
        .first("status", "cancel_reason");
      return booking;
    })
    .toEqual({ status: "cancelled", cancel_reason: "payment_failed" });

  const releasedSeat = await database("showtime_seats")
    .where({ showtime_id: fixture.showtimeId, seat_id: fixture.seatFailure.id })
    .first("status", "hold_id");
  expect(releasedSeat).toEqual({ status: "available", hold_id: null });
});

test("customer books and pays for a ticket, then cancels it via guest-bookings and releases the seat", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `e2e-cancel-${randomUUID().slice(0, 8)}@example.test`;
  const phone = "0901234569";

  await startBookingForSeat(page, fixture.showtimeId, fixture.seatCancel, {
    fullName: "Khách Hủy Vé Sau Đặt",
    email,
    phone,
  });

  await page.getByRole("button", { name: "Xác nhận thanh toán thành công" }).click();
  await expect(page).toHaveURL(/\/booking\/result/);
  await expect(page.getByRole("heading", { name: "Thanh toán thành công" })).toBeVisible();

  let booking;
  await expect
    .poll(async () => {
      booking = await database("bookings")
        .where({ showtime_id: fixture.showtimeId, customer_email: email })
        .first("id", "code", "status");
      return booking?.status;
    })
    .toBe("confirmed");

  await page.goto("/guest-bookings");
  await page.getByRole("textbox", { name: "Mã đặt vé" }).fill(booking.code);
  await page.getByRole("button", { name: "Tra cứu", exact: true }).click();
  await expect(page.getByText(booking.code, { exact: true })).toBeVisible();
  await expect(page.getByText("Hiệu lực", { exact: true })).toBeVisible();

  await page.getByRole("textbox", { name: "Số điện thoại đã đặt vé" }).fill(phone);
  await page.getByRole("button", { name: "Hủy vé" }).click();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã hủy vé" })).toBeVisible();

  const dbBooking = await database("bookings").where({ id: booking.id }).first("status");
  expect(dbBooking.status).toBe("cancelled");

  const dbTickets = await database("tickets").where({ booking_id: booking.id }).select("status");
  expect(dbTickets).toEqual([{ status: "cancelled" }]);

  const releasedSeat = await database("showtime_seats")
    .where({ showtime_id: fixture.showtimeId, seat_id: fixture.seatCancel.id })
    .first("status", "hold_id");
  expect(releasedSeat).toEqual({ status: "available", hold_id: null });
});
