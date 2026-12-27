import { selectChoice } from "../select-choice";
import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import knex from "knex";
import { expect, test } from "@playwright/test";

function requireLocalDatabaseUrl() {
  const connection = process.env.E2E_DATABASE_URL;
  if (!connection) {
    throw new Error("Set E2E_DATABASE_URL to the local Docker cinema_api database.");
  }
  const url = new URL(connection);
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) {
    throw new Error("Showtime operations E2E requires a local database.");
  }
  return connection;
}

async function signIn(page, email, password) {
  // Each role uses its own browser session: drop the previous refresh cookie.
  await page.context().clearCookies();
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Đăng nhập", exact: true })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/admin(?:\/|$)/);
}

test("showtime operations: manager schedules and opens sale, customer holds seat, staff checks in and views attendees", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const db = knex({ client: "pg", connection: requireLocalDatabaseUrl(), pool: { min: 0, max: 2 } });

  const suffix = randomUUID().slice(0, 8);
  const managerEmail = `e2e-mgr-${suffix}@example.test`;
  const staffEmail = `e2e-staff-${suffix}@example.test`;
  const password = randomBytes(24).toString("hex");
  const bookingCode = `E2E${suffix.toUpperCase()}`;
  const ticketQr = `e2e-qr-${randomUUID()}`;
  const createdIds = { showtimeIds: [], userEmails: [managerEmail, staffEmail] };

  try {
    const cinema = await db("cinemas").where({ slug: "cinema-demo-sao-mai" }).first("id", "name");
    const room = await db("rooms").where({ cinema_id: cinema.id, is_active: true, screen_type: "standard" }).orderBy("id").first("id", "name");
    const movie = await db("movies").where({ status: "now_showing" }).whereNull("deleted_at").orderBy("id").first("id", "title", "duration_minutes");
    const seat = await db("seats").where({ room_id: room.id, is_active: true }).orderBy(["row_label", "column_number"]).first("id", "row_label", "column_number", "span", "seat_type");
    expect(cinema && room && movie && seat).toBeTruthy();

    const hash = await bcrypt.hash(password, 10);
    await db("users").insert([
      { email: managerEmail, password_hash: hash, full_name: "Quản lý E2E", role: "manager", cinema_id: cinema.id, email_verified_at: db.fn.now() },
      { email: staffEmail, password_hash: hash, full_name: "Nhân viên E2E", role: "staff", cinema_id: cinema.id, email_verified_at: db.fn.now() },
    ]);

    const adminNav = page.getByRole("navigation", { name: "Điều hướng quản trị" });
    let scheduledId;

    await test.step("manager schedules a future 2D showtime and opens sales", async () => {
      await signIn(page, managerEmail, password);
      await adminNav.getByRole("link", { name: "Suất chiếu", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Vận hành suất chiếu", exact: true })).toBeVisible();

      await selectChoice(page.getByLabel("Lọc trạng thái"), "scheduled");
      await page.getByRole("button", { name: "Thêm suất chiếu", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const submit = dialog.getByRole("button", { name: "Lưu suất chiếu", exact: true });
      const form = dialog.locator("form").filter({ has: submit });
      await selectChoice(form.getByLabel("Phim"), String(movie.id));
      await selectChoice(form.getByLabel("Phòng chiếu"), String(room.id));
      await selectChoice(form.getByLabel("Định dạng"), "2D");

      // Pick a slot far in the future to avoid colliding with seeded showtimes.
      const startsAt = new Date((Math.floor(Date.now() / 60_000) + 120 * 24 * 60) * 60_000);
      const localStart = await page.evaluate((ts) => {
        const d = new Date(ts);
        return new Date(ts - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
      }, startsAt.getTime());
      await form.getByRole("textbox", { name: /^Giờ bắt đầu/ }).fill(localStart);
      await submit.click();
      await expect(page.getByText("Đã tạo suất chiếu mới")).toBeVisible();
      await expect(dialog).toBeHidden();

      const saved = await db("showtimes")
        .where({ movie_id: movie.id, room_id: room.id, starts_at: startsAt })
        .first("id", "status");
      expect(saved).toBeTruthy();
      expect(saved.status).toBe("scheduled");
      scheduledId = saved.id;
      createdIds.showtimeIds.push(scheduledId);

      const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: String(scheduledId), exact: true }) });
      await row.getByRole("button", { name: "Mở bán", exact: true }).click();
      await expect(page.getByText(`Đã cập nhật suất #${scheduledId} sang “Đang mở bán”.`)).toBeVisible();
      expect((await db("showtimes").where({ id: scheduledId }).first("status")).status).toBe("on_sale");
    });

    await test.step("customer filters showtimes by format 2D and holds a seat on the SeatMap", async () => {
      // The customer is a visitor, not the manager who just signed in.
      await page.context().clearCookies();
      await page.goto(`/showtimes?cinema_id=${cinema.id}&movie_id=${movie.id}&format=2D`);
      await expect(page.getByRole("heading", { name: "Lịch chiếu", exact: true })).toBeVisible();
      await expect(page.getByLabel("Định dạng")).toContainText("2D");

      const link = page.locator(`a[href="/showtimes/${scheduledId}/seats"]`);
      await expect(link).toBeVisible();
      await link.click();

      await expect(page).toHaveURL(`/showtimes/${scheduledId}/seats`);
      const seatLabel = `${seat.row_label}${seat.column_number}`;
      await page.getByRole("button", { name: new RegExp(`^${seatLabel}\\b`) }).click();
      await page.getByRole("button", { name: "Giữ ghế & tiếp tục đặt vé" }).click();
      await expect(page).toHaveURL(`/booking/${scheduledId}`);
    });

    await test.step("seed a confirmed ticket for the showtime, then staff checks in and verifies attendees", async () => {
      await db.transaction(async (trx) => {
        await trx("showtime_seats")
          .where({ showtime_id: scheduledId, seat_id: seat.id })
          .update({ status: "sold", hold_id: null });
        const [hold] = await trx("seat_holds")
          .insert({
            showtime_id: scheduledId,
            token_hash: `e2e-hold-${randomUUID()}`,
            expires_at: trx.raw("now() + interval '10 minutes'"),
            released_at: trx.fn.now(),
          })
          .returning("id");
        const [booking] = await trx("bookings")
          .insert({
            code: bookingCode,
            showtime_id: scheduledId,
            hold_id: hold.id,
            customer_name: "Khán giả E2E",
            customer_email: `guest-${suffix}@example.test`,
            customer_phone: "0909888777",
            status: "confirmed",
            seats_amount: 65000,
            combos_amount: 0,
            total_amount: 65000,
            confirmed_at: trx.fn.now(),
          })
          .returning("id");
        await trx("booking_seats").insert({
          booking_id: booking.id,
          showtime_id: scheduledId,
          seat_id: seat.id,
          seat_type: seat.seat_type,
          price: 65000,
        });
        await trx("tickets").insert({
          booking_id: booking.id,
          showtime_id: scheduledId,
          seat_id: seat.id,
          qr_token: ticketQr,
          status: "active",
        });
      });

      await signIn(page, staffEmail, password);
      await adminNav.getByRole("link", { name: "Soát vé", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Soát vé (Check-in)", exact: true })).toBeVisible();
      await page.getByLabel("Mã QR vé").fill(ticketQr);
      await page.getByRole("button", { name: "Kiểm tra vé", exact: true }).click();
      await expect(page.getByText(bookingCode)).toBeVisible();
      await page.getByRole("button", { name: "Xác nhận soát vé", exact: true }).click();
      await expect(page.getByText("Soát vé thành công!")).toBeVisible();

      await adminNav.getByRole("link", { name: "Danh sách khán giả", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Danh sách khán giả", exact: true })).toBeVisible();
      await page.getByRole("combobox", { name: "Suất chiếu" }).click();
      await page.getByRole("option").filter({ hasText: `(#${scheduledId})` }).click();
      const attendeeRow = page.getByRole("row").filter({ hasText: bookingCode });
      await expect(attendeeRow).toBeVisible();
      await expect(attendeeRow.getByText("Đã soát", { exact: true })).toBeVisible();
    });
  } finally {
    try {
      await db.transaction(async (trx) => {
        if (createdIds.showtimeIds.length > 0) {
          const bookingIds = await trx("bookings").whereIn("showtime_id", createdIds.showtimeIds).pluck("id");
          if (bookingIds.length > 0) {
            await trx("payment_events").whereIn("booking_id", bookingIds).del();
            await trx("tickets").whereIn("booking_id", bookingIds).del();
            await trx("booking_combos").whereIn("booking_id", bookingIds).del();
            await trx("booking_seats").whereIn("booking_id", bookingIds).del();
            await trx("bookings").whereIn("id", bookingIds).del();
          }
          await trx("showtime_seats").whereIn("showtime_id", createdIds.showtimeIds).del();
          await trx("seat_holds").whereIn("showtime_id", createdIds.showtimeIds).del();
          await trx("showtimes").whereIn("id", createdIds.showtimeIds).del();
        }
        await trx("users").whereIn("email", createdIds.userEmails).del();
      });
    } finally {
      await db.destroy();
    }
  }
});
