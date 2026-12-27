import { selectChoice } from "../select-choice";
import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import knex from "knex";
import { expect, test } from "@playwright/test";

const dedicatedDatabase = "cinema_system_setup_e2e";

function localUrl(value, protocols) {
  const url = new URL(value);
  if (!protocols.includes(url.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw new Error("System setup E2E requires local test endpoints.");
  }
  return url;
}

function connect() {
  const value = process.env.E2E_DATABASE_URL;
  if (!value) throw new Error("Set E2E_DATABASE_URL using the system setup E2E guide.");
  const url = localUrl(value, ["postgresql:", "postgres:"]);
  // CI and the local E2E runner own disposable Compose databases for the whole suite.
  const onGitHub = process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true";
  const isolatedStack = process.env.E2E_ISOLATED_STACK === "1";
  if (url.search || url.hash ||
    (url.pathname !== `/${dedicatedDatabase}` && !((onGitHub || isolatedStack) && url.pathname === "/cinema_api"))) {
    throw new Error("Use the dedicated system setup E2E database.");
  }
  return knex({ client: "pg", connection: value, pool: { min: 0, max: 2 } });
}

async function signIn(page, email, password) {
  await expect(page.getByRole("heading", { name: "Đăng nhập", exact: true })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/admin(?:\/|$)/);
}

async function reloadAdmin(page) {
  // The access token lives in memory only; after a reload the HttpOnly refresh
  // cookie restores the session, so the admin stays signed in.
  await page.reload();
  await expect(page).toHaveURL(/\/admin(?:\/|$)/);
  await expect(page.getByRole("navigation", { name: "Điều hướng quản trị" })).toBeVisible();
}

test("admin sets up a cinema and opens a showtime for sale against Core API", async ({ page, request }) => {
  test.setTimeout(120_000);
  const apiUrl = process.env.E2E_API_BASE_URL;
  const healthPath = apiUrl ? localUrl(apiUrl, ["http:", "https:"]).href.replace(/\/$/, "") + "/health" : "/api/health";
  const health = await request.get(healthPath);
  expect(health.ok()).toBe(true);
  expect(await health.json()).toEqual({ status: "ok" });
  const db = connect();
  const suffix = randomUUID();
  const cinemaSlug = `e2e-cinema-${suffix}`;
  const cinemaName = `Rạp E2E ${suffix}`;
  const roomName = "Phòng E2E";
  const comboName = `Combo E2E ${suffix}`;
  const movieTitle = `Phim E2E ${suffix}`;
  const updatedTitle = `${movieTitle} mới`;
  const email = `setup-${suffix}@example.test`;
  const password = randomBytes(24).toString("hex");
  const adminNav = page.getByRole("navigation", { name: "Điều hướng quản trị" });

  try {
    await test.step("verify migrations and seed, then sign in through the real UI", async () => {
      const seededCinema = await db("cinemas").where({ slug: "cinema-demo-sao-mai" }).first("id");
      const seededMovie = await db("movies").whereNull("deleted_at").orderBy("id").first("title");
      const genre = await db("genres").orderBy("id").first("id");
      expect(seededCinema).toBeTruthy();
      expect(seededMovie).toBeTruthy();
      expect(genre).toBeTruthy();
      await db("users").insert({
        email, password_hash: await bcrypt.hash(password, 10), full_name: "Quản trị E2E",
        role: "admin", email_verified_at: db.fn.now(),
      });
      await page.goto("/admin");
      await signIn(page, email, password);
      await expect(page.getByRole("heading", { name: "Tổng quan quản trị" })).toBeVisible();
    });

    await test.step("create the cinema, room and couple seat; confirm the saved layout after reload", async () => {
      await adminNav.getByRole("link", { name: "Cụm rạp", exact: true }).click();
      await page.getByRole("button", { name: "Thêm cụm rạp" }).click();
      await page.getByLabel("Tên rạp").fill(cinemaName);
      await page.getByLabel("Slug").fill(cinemaSlug);
      await page.getByLabel("Thành phố").fill("Hà Nội");
      await page.getByLabel("Địa chỉ").fill("Địa chỉ kiểm thử");
      await page.getByRole("button", { name: "Lưu", exact: true }).click();
      await page.getByRole("link", { name: `Xem phòng chiếu – ${cinemaName}` }).click();
      await page.getByRole("button", { name: "Thêm phòng chiếu" }).click();
      await page.getByLabel("Tên phòng").fill(roomName);
      await page.getByLabel("Số hàng").fill("4");
      await page.getByLabel("Số cột").fill("6");
      await page.getByRole("button", { name: "Lưu", exact: true }).click();
      await expect(page.getByText("4 hàng × 6 cột")).toBeVisible();
      await page.getByRole("link", { name: `Xem sơ đồ ghế – ${roomName}` }).click();
      await page.getByRole("button", { name: "Thêm ghế tại A1", exact: true }).click();
      await selectChoice(page.getByLabel("Loại ghế"), "couple");
      await page.getByRole("button", { name: "Áp dụng vào bản nháp" }).click();
      await page.getByRole("button", { name: "Lưu sơ đồ" }).click();
      await expect(page.getByRole("button", { name: "A1 · Ghế đôi", exact: true })).toBeVisible();
      await reloadAdmin(page);
      await expect(page.getByLabel("Cụm rạp")).toHaveText(cinemaName);
      await expect(page.getByLabel("Phòng chiếu")).toHaveText(roomName);
      await expect(page.getByRole("button", { name: "A1 · Ghế đôi", exact: true })).toBeVisible();
      const seat = await db("seats as s").join("rooms as r", "r.id", "s.room_id")
        .join("cinemas as c", "c.id", "r.cinema_id")
        .where({ "c.slug": cinemaSlug, "r.name": roomName, "s.row_label": "A", "s.column_number": 1 })
        .first("s.seat_type", "s.span");
      expect(seat).toEqual({ seat_type: "couple", span: 2 });
    });

    await test.step("create a cinema-specific price and a combo, then verify each after reload", async () => {
      await adminNav.getByRole("link", { name: "Bảng giá vé", exact: true }).click();
      await page.getByRole("button", { name: "Thêm mức giá" }).click();
      const priceForm = page.getByRole("form", { name: "Thêm mức giá" });
      await selectChoice(priceForm.getByLabel("Áp dụng tại"), { label: cinemaName });
      await selectChoice(priceForm.getByLabel("Định dạng phim"), "2D");
      await selectChoice(priceForm.getByLabel("Hạng ghế"), "couple");
      await selectChoice(priceForm.getByLabel("Ngày áp dụng"), "weekday");
      await priceForm.getByLabel("Giá (VND)").fill("125000");
      await priceForm.getByRole("button", { name: "Lưu", exact: true }).click();
      await expect(priceForm).toBeHidden();
      await reloadAdmin(page);
      await selectChoice(page.getByLabel("Phạm vi"), { label: cinemaName });
      const price = page.getByRole("table", { name: "Các mức giá vé" }).getByRole("row")
        .filter({ has: page.getByRole("rowheader", { name: cinemaName, exact: true }) });
      await expect(price.getByRole("cell", { name: "2D", exact: true })).toBeVisible();
      await expect(price.getByRole("cell", { name: "Ghế đôi", exact: true })).toBeVisible();
      await expect(price.getByRole("cell", { name: "Ngày thường", exact: true })).toBeVisible();
      await expect(price).toContainText(/125\.000\s*₫/);

      await adminNav.getByRole("link", { name: "Combo", exact: true }).click();
      await page.getByRole("button", { name: "Thêm combo" }).click();
      const comboForm = page.getByRole("form", { name: "Thêm combo" });
      await comboForm.getByLabel("Tên combo").fill(comboName);
      await comboForm.getByLabel("Mô tả").fill("Bắp và nước kiểm thử");
      await comboForm.getByLabel("Giá (VND)").fill("79000");
      await comboForm.getByRole("button", { name: "Lưu", exact: true }).click();
      await expect(comboForm).toBeHidden();
      await reloadAdmin(page);
      const combo = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: comboName, exact: true }) });
      await expect(combo).toContainText("Bắp và nước kiểm thử");
      await expect(combo).toContainText(/79\.000\s*₫/);
      const savedCombo = await db("combos").where({ name: comboName }).first("price", "is_active");
      expect(savedCombo).toEqual({ price: 79000, is_active: true });
    });

    await test.step("add and edit a movie, then verify its saved title and runtime", async () => {
      await adminNav.getByRole("link", { name: "Phim", exact: true }).click();
      const table = page.getByRole("table", { name: "Danh sách phim trong hệ thống" });
      await expect(table.getByRole("row").nth(1)).toBeVisible();
      await page.getByRole("link", { name: "Thêm phim" }).click();
      const editor = page.getByRole("form", { name: "Thêm phim" });
      await editor.getByLabel("Tên phim", { exact: true }).fill(movieTitle);
      await editor.getByLabel("Thời lượng (phút)").fill("105");
      await selectChoice(editor.getByLabel("Phân loại độ tuổi"), "T13");
      await editor.getByRole("group", { name: /Thể loại/ }).getByRole("checkbox").first().check();
      await editor.getByRole("button", { name: "Thêm phim", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/movies$/);
      const search = page.getByRole("searchbox", { name: "Tìm tên phim" });
      await search.fill(movieTitle);
      await table.getByRole("link", { name: `Sửa phim ${movieTitle}`, exact: true }).click();
      await page.getByLabel("Tên phim", { exact: true }).fill(updatedTitle);
      await page.getByLabel("Thời lượng (phút)").fill("115");
      await page.getByRole("button", { name: "Lưu thay đổi" }).click();
      await expect(table.getByRole("row", { name: new RegExp(updatedTitle) })).toContainText("115 phút");
      await reloadAdmin(page);
      await expect(table.getByRole("row", { name: new RegExp(updatedTitle) })).toContainText("115 phút");
      expect(await db("movies").where({ title: updatedTitle }).first("duration_minutes"))
        .toEqual({ duration_minutes: 115 });
    });

    await test.step("schedule the movie in the new room, open sales and verify persistence", async () => {
      await adminNav.getByRole("link", { name: "Suất chiếu", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Vận hành suất chiếu", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Thêm suất chiếu", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const form = dialog.locator("form");
      const submit = form.getByRole("button", { name: "Lưu suất chiếu", exact: true });
      const [movieId] = await selectChoice(form.getByLabel("Phim"), { label: updatedTitle });
      const [cinemaId] = await selectChoice(form.getByLabel("Cụm rạp"), { label: cinemaName });
      const [roomId] = await selectChoice(form.getByLabel("Phòng chiếu"), { label: `${roomName} (standard)` });
      await selectChoice(form.getByLabel("Định dạng"), "2D");
      // datetime-local uses the browser timezone. Compare the saved instant in UTC.
      const startsAt = new Date((Math.floor(Date.now() / 60_000) + 48 * 60) * 60_000);
      const localStart = await page.evaluate((timestamp) => {
        const date = new Date(timestamp);
        return new Date(timestamp - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
      }, startsAt.getTime());
      await form.getByRole("textbox", { name: /^Giờ bắt đầu/ }).fill(localStart);
      await submit.click();
      await expect(dialog).toBeHidden();
      await selectChoice(page.getByLabel("Lọc cụm rạp"), cinemaId);

      const row = page.getByRole("row").filter({
        has: page.getByRole("rowheader", { name: updatedTitle, exact: true }),
      });
      await expect(row.getByRole("cell", { name: `${cinemaName} · ${roomName}`, exact: true })).toBeVisible();
      await expect(row.getByRole("cell", { name: "2D", exact: true })).toBeVisible();
      await expect(row.getByRole("cell", { name: "Đã lên lịch", exact: true })).toBeVisible();

      const saved = await db("showtimes").where({ movie_id: Number(movieId) })
        .first("id", "cinema_id", "room_id", "format", "starts_at", "ends_at", "status");
      expect(saved).toMatchObject({
        cinema_id: Number(cinemaId), room_id: Number(roomId), format: "2D",
        starts_at: startsAt, ends_at: new Date(startsAt.getTime() + 115 * 60_000),
        status: "scheduled",
      });
      await row.getByRole("button", { name: "Mở bán", exact: true }).click();
      await expect(row.getByRole("cell", { name: "Đang mở bán", exact: true })).toBeVisible();
      await reloadAdmin(page);
      await selectChoice(page.getByLabel("Lọc cụm rạp"), cinemaId);
      await selectChoice(page.getByLabel("Lọc trạng thái"), "on_sale");
      await expect(row.getByRole("cell", { name: "Đang mở bán", exact: true })).toBeVisible();
      await expect(row.getByRole("cell", { name: `${cinemaName} · ${roomName}`, exact: true })).toBeVisible();
      expect(await db("showtimes").where({ id: saved.id }).first("status")).toEqual({ status: "on_sale" });
      expect(await db("showtime_seats").where({ showtime_id: saved.id })
        .select("room_id", "row_label", "column_number", "seat_type", "span", "status")).toEqual([
        { room_id: Number(roomId), row_label: "A", column_number: 1, seat_type: "couple", span: 2, status: "available" },
      ]);
    });
  } finally {
    try {
      await db.transaction(async trx => {
        const cinema = trx("cinemas").where({ slug: cinemaSlug }).select("id");
        const rooms = trx("rooms").whereIn("cinema_id", cinema).select("id");
        const movies = trx("movies").whereIn("title", [movieTitle, updatedTitle]).select("id");
        const showtimes = trx("showtimes").whereIn("movie_id", movies).select("id");
        await trx("showtime_seats").whereIn("showtime_id", showtimes).del();
        await trx("showtimes").whereIn("movie_id", movies).del();
        await trx("seats").whereIn("room_id", rooms).del();
        await trx("rooms").whereIn("cinema_id", cinema).del();
        await trx("ticket_prices").whereIn("cinema_id", cinema).del();
        await trx("cinemas").where({ slug: cinemaSlug }).del();
        await trx("combos").where({ name: comboName }).del();
        await trx("movie_genres").whereIn("movie_id", movies).del();
        await trx("movies").whereIn("title", [movieTitle, updatedTitle]).del();
        await trx("users").where({ email }).del();
      });
    } finally {
      await db.destroy();
    }
  }
});
