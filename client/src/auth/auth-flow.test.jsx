// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { routes } from "@/app/routes";
import { adminRequest } from "@/lib/session";
import { AuthProvider } from "./auth-provider";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", async (original) => ({ ...(await original()), api }));
const { ApiError } = await import("@/lib/api-client");

let router;
let answers;
beforeAll(async () => {
  // The initial protected navigation resolves its lazy route before RequireRole
  // can render the login screen. Keep the cold chart import outside the DOM wait.
  await import("@/pages/admin/reports");
});
beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  answers = { "/auth/refresh": failure(401, "REFRESH_TOKEN_MISSING") };
  api.mockImplementation(async (path) => {
    const answer = answers[path];
    if (answer instanceof Error) throw answer;
    return answer ?? { data: [], pagination: { page: 1, total: 0, totalPages: 0 } };
  });
});
afterEach(() => {
  cleanup();
  router?.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

const failure = (status, code) => new ApiError(status, { code });
const calls = (path) => api.mock.calls.filter(([called]) => called === path);
const account = (role) => ({ access_token: "token", expires_in: 900, user: { id: 1, email: "a@example.com", full_name: "Người dùng thử", role } });

function open(path) {
  router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<StrictMode><QueryClientProvider client={client}><AuthProvider><RouterProvider router={router} /></AuthProvider></QueryClientProvider></StrictMode>);
}
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function signIn() {
  await screen.findByRole("heading", { name: "Đăng nhập" });
  type("Email", "a@example.com");
  type("Mật khẩu", "Cinema@123");
  fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
}

it("restores the session after a reload with a single refresh, even under StrictMode", async () => {
  answers["/auth/refresh"] = account("admin");
  open("/admin");
  await screen.findByRole("heading", { name: "Tổng quan quản trị" }, { timeout: 5000 });
  expect(calls("/auth/refresh")).toHaveLength(1);
  expect(calls("/auth/login")).toHaveLength(0);
});

it("finishes public catalog requests when a customer session is restored after a full navigation", async () => {
  const clear = vi.spyOn(QueryClient.prototype, "clear");
  let finishRefresh;
  let finishMovies;
  answers["/auth/refresh"] = new Promise((resolve) => { finishRefresh = resolve; });
  answers["/movies?status=now_showing&sort=release_date&order=desc&limit=8"] = new Promise((resolve) => { finishMovies = resolve; });
  open("/");
  await screen.findByRole("heading", { name: "Hẹn bạn tại rạp chiếu phim." });
  await vi.waitFor(() => expect(calls("/movies?status=now_showing&sort=release_date&order=desc&limit=8").length).toBeGreaterThan(0));
  await act(async () => finishRefresh(account("customer")));
  await act(async () => finishMovies({ data: [{ id: 42, slug: "test-movie", title: "Phim sau khi quay lại", status: "now_showing" }] }));
  await screen.findByRole("heading", { name: "Phim sau khi quay lại" });
  expect(clear).not.toHaveBeenCalled();
  clear.mockRestore();
});

it("returns an admin to the page that required signing in, then signs out", async () => {
  answers["/auth/login"] = account("admin");
  open("/admin/reports?year=2026");
  await signIn();
  await screen.findByRole("heading", { level: 1, name: "Báo cáo" });
  expect(router.state.location.search).toBe("?year=2026");

  await adminRequest("/combos", { method: "POST" });
  expect(api).toHaveBeenLastCalledWith("/combos", { method: "POST", token: "token" });

  fireEvent.click(screen.getByRole("button", { name: "Đăng xuất" }));
  await screen.findByRole("heading", { name: "Đăng nhập" });
  expect(calls("/auth/logout")).toHaveLength(1);
  expect(calls("/auth/login")[0][1].credentials).toBe("include");
  expect(screen.queryByText(/Phiên đã hết hạn/)).toBeNull();
  await expect(adminRequest("/combos", {})).rejects.toMatchObject({ status: 403 });
});

it.each([
  ["customer", "/admin"],
  ["staff", "/admin/users"],
  ["manager", "/admin/cinemas"],
])("keeps a %s out of %s", async (role, path) => {
  answers["/auth/login"] = account(role);
  open(path);
  await signIn();
  await screen.findByRole("heading", { name: "Bạn không có quyền truy cập trang này" });
  await expect(adminRequest("/combos", { method: "POST" })).rejects.toMatchObject({ status: 403 });
  expect(calls("/combos")).toHaveLength(0);
});

it("sends a customer home and shows the account in the header", async () => {
  answers["/auth/login"] = account("customer");
  open("/login");
  await signIn();
  await screen.findByRole("heading", { name: "Hẹn bạn tại rạp chiếu phim." });
  expect(screen.getByText("Người dùng thử")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Quản trị" })).toBeNull();
});

it("uses the normal customer session after Google sign-in", async () => {
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "123456-test.apps.googleusercontent.com");
  let googleCallback;
  vi.stubGlobal("google", { accounts: { id: {
    initialize: vi.fn(({ callback }) => { googleCallback = callback; }),
    renderButton: vi.fn((element) => {
      const button = document.createElement("button");
      button.textContent = "Đăng nhập bằng Google";
      element.append(button);
    }),
  } } });
  answers["/auth/google"] = account("customer");
  open("/login");
  fireEvent.click(await screen.findByRole("button", { name: "Đăng nhập bằng Google" }));
  await act(async () => googleCallback({ credential: "google-id-token" }));
  await screen.findByRole("heading", { name: "Hẹn bạn tại rạp chiếu phim." });
  expect(calls("/auth/google")[0][1]).toMatchObject({
    credentials: "include", body: { credential: "google-id-token" },
  });
  expect(screen.getByText("Người dùng thử")).toBeTruthy();
});

it("asks to sign in again when the API answers 401, but not on 403", async () => {
  answers["/auth/login"] = account("admin");
  open("/admin");
  await signIn();
  await screen.findByRole("heading", { name: "Tổng quan quản trị" });

  answers["/combos"] = failure(403, "FORBIDDEN");
  await act(() => expect(adminRequest("/combos", {})).rejects.toMatchObject({ status: 403 }));
  expect(screen.getByRole("heading", { name: "Tổng quan quản trị" })).toBeTruthy();

  answers["/combos"] = failure(401, "TOKEN_EXPIRED");
  await act(() => expect(adminRequest("/combos", {})).rejects.toMatchObject({ status: 401 }));
  await screen.findByText(/Phiên đã hết hạn/);
});

it("renews and retries an admin request when its access token expires", async () => {
  answers["/auth/login"] = account("admin");
  open("/admin");
  await signIn();
  await screen.findByRole("heading", { name: "Tổng quan quản trị" });

  answers["/auth/refresh"] = { ...account("admin"), access_token: "renewed" };
  api.mockImplementation(async (path, options) => {
    if (path === "/combos" && options?.token === "token") throw failure(401, "TOKEN_EXPIRED");
    return answers[path] ?? { data: [], pagination: { page: 1, total: 0, totalPages: 0 } };
  });

  await expect(adminRequest("/combos", {})).resolves.toEqual({ data: [], pagination: { page: 1, total: 0, totalPages: 0 } });
  expect(calls("/combos").map(([, options]) => options.token)).toEqual(["token", "renewed"]);
  expect(screen.getByRole("heading", { name: "Tổng quan quản trị" })).toBeTruthy();
});

it("ends the session when renewal confirms the refresh cookie is invalid", async () => {
  answers["/auth/login"] = { ...account("admin"), expires_in: 61 };
  open("/admin");
  await signIn();
  await screen.findByRole("heading", { name: "Tổng quan quản trị" });
  await screen.findByText(/Phiên đã hết hạn/, {}, { timeout: 2500 });
});

it("keeps the admin signed in after a temporary refresh failure", async () => {
  answers["/auth/login"] = account("admin");
  open("/admin");
  await signIn();
  await screen.findByRole("heading", { name: "Tổng quan quản trị" });

  answers["/auth/refresh"] = failure(503, "SERVICE_UNAVAILABLE");
  api.mockImplementation(async (path, options) => {
    if (path === "/combos" && options?.token === "token") throw failure(401, "TOKEN_EXPIRED");
    const answer = answers[path];
    if (answer instanceof Error) throw answer;
    return answer ?? { data: [], pagination: { page: 1, total: 0, totalPages: 0 } };
  });

  await expect(adminRequest("/combos", {})).rejects.toMatchObject({ status: 503 });
  expect(screen.getByRole("heading", { name: "Tổng quan quản trị" })).toBeTruthy();

  answers["/auth/refresh"] = { ...account("admin"), access_token: "renewed" };
  await expect(adminRequest("/combos", {})).resolves.toMatchObject({ data: [] });
  expect(screen.getByRole("heading", { name: "Tổng quan quản trị" })).toBeTruthy();
});

it("retries renewal at the token deadline after a temporary failure", async () => {
  answers["/auth/login"] = { ...account("admin"), expires_in: 1 };
  let refreshCount = 0;
  api.mockImplementation(async (path) => {
    if (path === "/auth/refresh") {
      refreshCount++;
      if (refreshCount === 1) throw failure(401, "REFRESH_TOKEN_MISSING");
      if (refreshCount === 2) throw failure(503, "SERVICE_UNAVAILABLE");
      return { ...account("admin"), access_token: "renewed" };
    }
    return answers[path] ?? { data: [], pagination: { page: 1, total: 0, totalPages: 0 } };
  });

  open("/admin");
  await signIn();
  await vi.waitFor(() => expect(refreshCount).toBeGreaterThanOrEqual(3), { timeout: 2500 });
  await vi.waitFor(async () => {
    await adminRequest("/combos", {});
    expect(api).toHaveBeenLastCalledWith("/combos", { token: "renewed" });
  });
  expect(screen.getByRole("heading", { name: "Tổng quan quản trị" })).toBeTruthy();
});

it("renews the access token before it expires", async () => {
  answers["/auth/login"] = { ...account("admin"), expires_in: 61 };
  open("/admin");
  await signIn();
  await screen.findByRole("heading", { name: "Tổng quan quản trị" });
  answers["/auth/refresh"] = { ...account("admin"), access_token: "renewed" };
  await vi.waitFor(() => expect(calls("/auth/refresh")).toHaveLength(2), { timeout: 2500 });
  await vi.waitFor(async () => {
    await adminRequest("/combos", {});
    expect(api).toHaveBeenLastCalledWith("/combos", { token: "renewed" });
  });
  expect(screen.getByRole("heading", { name: "Tổng quan quản trị" })).toBeTruthy();
});

it("shows field errors without calling the API, and server errors in Vietnamese", async () => {
  open("/login");
  await screen.findByRole("heading", { name: "Đăng nhập" });
  fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
  await screen.findByText("Vui lòng nhập email.");
  expect(screen.getByLabelText("Email").getAttribute("aria-invalid")).toBe("true");
  expect(calls("/auth/login")).toHaveLength(0);

  answers["/auth/login"] = failure(401, "INVALID_CREDENTIALS");
  await signIn();
  await screen.findByText("Email hoặc mật khẩu chưa đúng.");
});

it("offers a new verification email to an unverified account", async () => {
  answers["/auth/login"] = failure(403, "EMAIL_NOT_VERIFIED");
  open("/login");
  await signIn();
  fireEvent.click(await screen.findByRole("button", { name: "Gửi lại email xác thực" }));
  await screen.findByText(/email mới sẽ đến/);
  expect(calls("/auth/resend-verification")[0][1].body).toEqual({ email: "a@example.com" });
});

async function fillRegistration() {
  await screen.findByRole("heading", { name: "Đăng ký tài khoản" });
  type("Họ tên", "Khách mới");
  type("Email", "a@example.com");
  type("Mật khẩu", "Cinema@123");
  type("Nhập lại mật khẩu", "Cinema@123");
  fireEvent.click(screen.getByRole("button", { name: "Đăng ký" }));
}

it("registers and asks the customer to check their email", async () => {
  answers["/auth/register"] = { user: { email: "a@example.com" }, verification_email_sent: true };
  open("/register");
  await fillRegistration();
  await screen.findByRole("heading", { name: "Kiểm tra email của bạn" });
  expect(calls("/auth/register")[0][1].body).toEqual({ full_name: "Khách mới", email: "a@example.com", password: "Cinema@123" });
});

it("shows a taken email next to the field", async () => {
  answers["/auth/register"] = failure(409, "EMAIL_TAKEN");
  open("/register");
  await fillRegistration();
  await screen.findByText("Email này đã được đăng ký.");
  expect(screen.getByLabelText("Email").getAttribute("aria-invalid")).toBe("true");
});

it("verifies the email once, even under StrictMode", async () => {
  answers["/auth/verify-email"] = { message: "Email verified" };
  open("/verify-email?token=abc");
  await screen.findByRole("heading", { name: "Email đã được xác thực" });
  expect(calls("/auth/verify-email")).toHaveLength(1);
});

it("offers a new link when the verification link is invalid", async () => {
  answers["/auth/verify-email"] = failure(400, "INVALID_VERIFICATION_TOKEN");
  open("/verify-email?token=old");
  await screen.findByRole("heading", { name: "Liên kết không còn hiệu lực" });
  type("Email đã đăng ký", "a@example.com");
  fireEvent.click(screen.getByRole("button", { name: "Nhận liên kết mới" }));
  await screen.findByRole("button", { name: "Gửi lại email xác thực" });
});

it("requests a password reset from the login page with the same answer for any email", async () => {
  answers["/auth/forgot-password"] = { message: "If this email is registered, a password reset link is on its way" };
  open("/login");
  await screen.findByRole("heading", { name: "Đăng nhập" });
  fireEvent.click(screen.getByRole("link", { name: "Quên mật khẩu?" }));
  await screen.findByRole("heading", { name: "Quên mật khẩu" });
  type("Email", "not-an-email");
  fireEvent.click(screen.getByRole("button", { name: "Gửi liên kết đặt lại" }));
  await screen.findByText("Email không hợp lệ.");
  expect(calls("/auth/forgot-password")).toHaveLength(0);
  type("Email", " A@Example.com ");
  fireEvent.click(screen.getByRole("button", { name: "Gửi liên kết đặt lại" }));
  await screen.findByRole("heading", { name: "Kiểm tra email của bạn" });
  expect(calls("/auth/forgot-password")[0][1]).toEqual({ method: "POST", body: { email: "a@example.com" } });
});

const resetToken = "r".repeat(43);

it("sets a new password with the reset link, then offers to sign in", async () => {
  answers["/auth/reset-password"] = { message: "Password updated" };
  open(`/reset-password?token=${resetToken}`);
  await screen.findByRole("heading", { name: "Đặt mật khẩu mới" });
  type("Mật khẩu mới", "NewPass@123");
  type("Nhập lại mật khẩu mới", "Different@123");
  fireEvent.click(screen.getByRole("button", { name: "Lưu mật khẩu mới" }));
  await screen.findByText("Mật khẩu nhập lại chưa khớp.");
  expect(calls("/auth/reset-password")).toHaveLength(0);
  type("Nhập lại mật khẩu mới", "NewPass@123");
  fireEvent.click(screen.getByRole("button", { name: "Lưu mật khẩu mới" }));
  await screen.findByRole("heading", { name: "Đã đặt lại mật khẩu" });
  expect(calls("/auth/reset-password")[0][1]).toEqual({ method: "POST", body: { token: resetToken, password: "NewPass@123" } });
  expect(within(screen.getByRole("main")).getByRole("link", { name: "Đăng nhập" }).getAttribute("href")).toBe("/login");
});

it("offers a new reset link when the link is missing, malformed, used or expired", async () => {
  open("/reset-password");
  await screen.findByRole("heading", { name: "Liên kết không còn hiệu lực" });
  cleanup();
  router.dispose();
  open("/reset-password?token=short");
  await screen.findByRole("heading", { name: "Liên kết không còn hiệu lực" });
  cleanup();
  router.dispose();

  answers["/auth/reset-password"] = failure(400, "INVALID_RESET_TOKEN");
  open(`/reset-password?token=${resetToken}`);
  await screen.findByRole("heading", { name: "Đặt mật khẩu mới" });
  type("Mật khẩu mới", "NewPass@123");
  type("Nhập lại mật khẩu mới", "NewPass@123");
  fireEvent.click(screen.getByRole("button", { name: "Lưu mật khẩu mới" }));
  await screen.findByRole("heading", { name: "Liên kết không còn hiệu lực" });
  expect(screen.getByRole("link", { name: "Nhận liên kết mới" }).getAttribute("href")).toBe("/forgot-password");
});
