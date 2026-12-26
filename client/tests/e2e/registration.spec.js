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
