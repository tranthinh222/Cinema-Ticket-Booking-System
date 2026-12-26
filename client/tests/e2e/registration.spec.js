import { expect, test } from "@playwright/test";
import { connectLocalDatabase, deleteAccounts, newCustomer } from "./support/accounts.js";
import { verificationLink, waitForEmail } from "./support/mailpit.js";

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
