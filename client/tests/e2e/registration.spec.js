import { expect, test } from "@playwright/test";
import { connectLocalDatabase, deleteAccounts, newCustomer } from "./support/accounts.js";
import { messagesTo, verificationLink, waitForEmail } from "./support/mailpit.js";

// Spec 2.2 "Đăng ký tài khoản": register → verify the email → sign in → see the
// account. Runs on the Docker Compose stack: real API, notification service and Mailpit.

let database;
const createdEmails = [];

test.beforeAll(() => {
  database = connectLocalDatabase();
});

test.afterAll(async () => {
  try {
    await deleteAccounts(database, createdEmails);
  } finally {
    await database?.destroy();
  }
});

function customer(label) {
  const value = newCustomer(label);
  createdEmails.push(value.email);
  return value;
}

async function fillRegistration(page, account, { email = account.email, confirm = account.password } = {}) {
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "Đăng ký tài khoản" })).toBeVisible();
  await page.getByLabel("Họ tên").fill(account.fullName);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Số điện thoại (không bắt buộc)").fill(account.phone);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(account.password);
  await page.getByLabel("Nhập lại mật khẩu").fill(confirm);
}

async function register(page, account) {
  await fillRegistration(page, account);
  await page.getByRole("button", { name: "Đăng ký", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Kiểm tra email của bạn" })).toBeVisible();
}

async function submitSignIn(page, account) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(account.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

const openLink = (page, link) => page.goto(`${link.pathname}${link.search}`);
const accountMenu = (page, account) => page.getByLabel(`Tài khoản của ${account.fullName}`);
const findUser = (email) => database("users").where({ email }).first();

test("a visitor registers and receives the verification email in Mailpit", async ({ page }) => {
  const account = customer("mail");
  await register(page, account);

  await expect(page.getByRole("status").filter({ hasText: "liên kết xác thực" }))
    .toContainText(`đã gửi liên kết xác thực đến ${account.email}`);
  await expect(page.getByRole("button", { name: "Gửi lại email xác thực" })).toBeVisible();

  const message = await waitForEmail(account.email);
  expect(message.Subject).toBe("Xác thực địa chỉ email của bạn");
  expect(message.Text).toContain(`Xin chào ${account.fullName}`);
  const link = verificationLink(message);
  expect(link.pathname).toBe("/verify-email");
  expect(link.searchParams.get("token")).toMatch(/^[A-Za-z0-9_-]{43}$/);

  const user = await findUser(account.email);
  expect(user).toMatchObject({ full_name: account.fullName, phone: account.phone, role: "customer", email_verified_at: null });
  expect(user.password_hash).toMatch(/^\$2[aby]\$/);
  expect(user.password_hash).not.toContain(account.password);
});

test("the new customer opens the link, signs in and sees the account", async ({ page }) => {
  const account = customer("verify");
  await register(page, account);
  const link = verificationLink(await waitForEmail(account.email));

  await openLink(page, link);
  await expect(page.getByRole("heading", { name: "Email đã được xác thực" })).toBeVisible();
  expect((await findUser(account.email)).email_verified_at).not.toBeNull();

  // Opening the same link again is harmless.
  await openLink(page, link);
  await expect(page.getByRole("heading", { name: "Email đã được xác thực" })).toBeVisible();

  await page.getByRole("link", { name: "Đăng nhập", exact: true }).last().click();
  await expect(page).toHaveURL(/\/login$/);
  await submitSignIn(page, account);
  await expect(page).toHaveURL(/\/$/);
  await expect(accountMenu(page, account)).toBeVisible();

  await accountMenu(page, account).click();
  await page.getByRole("link", { name: "Hồ sơ cá nhân" }).click();
  await expect(page.getByRole("heading", { name: "Hồ sơ cá nhân" })).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(account.email);
  await expect(page.getByLabel("Họ tên")).toHaveValue(account.fullName);
  await expect(page.getByLabel("Số điện thoại")).toHaveValue(account.phone);
});

test("sign-in waits for the verified email, and a resent link replaces the old one", async ({ page }) => {
  const account = customer("resend");
  await register(page, account);
  const firstLink = verificationLink(await waitForEmail(account.email));

  await submitSignIn(page, account);
  await expect(page.getByRole("alert")).toHaveText("Email chưa được xác thực. Vui lòng mở liên kết trong email đã nhận.");
  await expect(page).toHaveURL(/\/login$/);
  expect(await database("refresh_tokens").where({ user_id: (await findUser(account.email)).id })).toHaveLength(0);

  // A second email is allowed one minute after the first: move the first one back.
  const user = await findUser(account.email);
  await database("user_tokens").where({ user_id: user.id, type: "verify_email" })
    .update({ created_at: database.raw("now() - interval '2 minutes'") });

  await page.getByRole("button", { name: "Gửi lại email xác thực" }).click();
  await expect(page.getByRole("status").filter({ hasText: "email mới sẽ đến" })).toBeVisible();
  const secondLink = verificationLink(await waitForEmail(account.email, { count: 2 }));
  expect(secondLink.searchParams.get("token")).not.toBe(firstLink.searchParams.get("token"));

  // The first link no longer works once a new one has been sent.
  await openLink(page, firstLink);
  await expect(page.getByRole("heading", { name: "Liên kết không còn hiệu lực" })).toBeVisible();
  await expect(page.getByLabel("Email đã đăng ký")).toBeVisible();
  expect((await findUser(account.email)).email_verified_at).toBeNull();

  await openLink(page, secondLink);
  await expect(page.getByRole("heading", { name: "Email đã được xác thực" })).toBeVisible();
  await submitSignIn(page, account);
  await expect(accountMenu(page, account)).toBeVisible();
});

test("a broken or missing token shows the request-a-new-link form", async ({ page }) => {
  for (const path of ["/verify-email", "/verify-email?token=not-a-real-token-0000000000000000000000000"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Liên kết không còn hiệu lực" })).toBeVisible();
  }
  await page.getByLabel("Email đã đăng ký").fill("nobody@example.test");
  await page.getByRole("button", { name: "Nhận liên kết mới" }).click();
  await expect(page.getByRole("button", { name: "Gửi lại email xác thực" })).toBeVisible();
});

test("the form explains invalid input and sends nothing to the API", async ({ page }) => {
  const registerCalls = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/auth/register")) registerCalls.push(request);
  });

  await page.goto("/register");
  await page.getByRole("button", { name: "Đăng ký", exact: true }).click();
  for (const message of ["Vui lòng nhập họ tên.", "Vui lòng nhập email.", "Mật khẩu cần ít nhất 8 ký tự.", "Vui lòng nhập lại mật khẩu."]) {
    await expect(page.getByText(message)).toBeVisible();
  }
  await expect(page.getByLabel("Họ tên")).toHaveAttribute("aria-invalid", "true");

  const account = newCustomer("invalid");
  await fillRegistration(page, { ...account, phone: "12345" }, { email: "khong-phai-email", confirm: `${account.password}x` });
  await page.getByRole("button", { name: "Đăng ký", exact: true }).click();
  await expect(page.getByText("Email không hợp lệ.")).toBeVisible();
  await expect(page.getByText("Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.")).toBeVisible();
  await expect(page.getByText("Mật khẩu nhập lại chưa khớp.")).toBeVisible();

  expect(registerCalls).toHaveLength(0);
  await expect(page.getByRole("heading", { name: "Đăng ký tài khoản" })).toBeVisible();
});

test("an email that is already registered is refused, whatever its case", async ({ page }) => {
  const account = customer("taken");
  await register(page, account);
  await waitForEmail(account.email);

  await fillRegistration(page, { ...account, fullName: "Người khác" }, { email: `  ${account.email.toUpperCase()}  ` });
  await page.getByRole("button", { name: "Đăng ký", exact: true }).click();
  await expect(page.getByText("Email này đã được đăng ký.")).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toBeFocused();

  const rows = await database("users").whereRaw("lower(email) = ?", [account.email]).select("full_name");
  expect(rows).toEqual([{ full_name: account.fullName }]);
  expect(await messagesTo(account.email)).toHaveLength(1);
});

test("the new session survives a reload and ends on sign-out", async ({ page }) => {
  const account = customer("session");
  await register(page, account);
  await openLink(page, verificationLink(await waitForEmail(account.email)));
  await expect(page.getByRole("heading", { name: "Email đã được xác thực" })).toBeVisible();
  await submitSignIn(page, account);
  await expect(accountMenu(page, account)).toBeVisible();

  // The access token lives in memory only; the HttpOnly refresh cookie restores it.
  const cookies = await page.context().cookies();
  const refresh = cookies.find(({ name }) => name === "refresh_token");
  expect(refresh).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict", path: "/api/auth" });
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toMatch(/eyJ/);

  await page.goto("/profile");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hồ sơ cá nhân" })).toBeVisible();
  await expect(accountMenu(page, account)).toBeVisible();

  await accountMenu(page, account).click();
  const [logoutResponse] = await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === "/api/auth/logout" && response.request().method() === "POST"),
    page.getByRole("button", { name: "Đăng xuất" }).click(),
  ]);
  expect(logoutResponse.status()).toBe(204);
  await expect(page.getByRole("link", { name: "Đăng nhập", exact: true }).first()).toBeVisible();

  const user = await findUser(account.email);
  const sessions = await database("refresh_tokens").where({ user_id: user.id }).select("revoked_at");
  expect(sessions.length).toBeGreaterThan(0);
  expect(sessions.every(({ revoked_at: revokedAt }) => revokedAt !== null)).toBe(true);

  // After signing out, a reload does not bring the session back.
  await page.reload();
  await expect(accountMenu(page, account)).toHaveCount(0);
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/login$/);
});
