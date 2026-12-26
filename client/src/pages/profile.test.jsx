// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { routes } from "@/app/routes";
import { AuthProvider } from "@/auth/auth-provider";

const user = {
  id: 10, email: "test@example.invalid", full_name: "Khách thử", phone: null,
  role: "customer", cinema_id: null, email_verified: true,
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json" },
});

let router;
let requests;
let reply;

beforeEach(() => {
  requests = [];
  reply = {};
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn(async (input, options = {}) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/auth/login") return json({ access_token: "fixture-session", expires_in: 900, user });
    if (url.pathname === "/api/auth/logout") return new Response(null, { status: 204 });
    if (url.pathname.startsWith("/api/users/me")) {
      const body = options.body ? JSON.parse(options.body) : undefined;
      requests.push({ path: url.pathname, method: options.method, body, auth: options.headers.get("Authorization") });
      return reply[url.pathname](body);
    }
    throw new Error("Unexpected request " + url.pathname);
  }));
});

afterEach(() => {
  cleanup();
  router?.dispose();
  vi.unstubAllGlobals();
});

async function openSignedIn() {
  router = createMemoryRouter(routes, { initialEntries: ["/profile"] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider><RouterProvider router={router} /></AuthProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Đăng nhập" });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: user.email } });
  fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "fixture-input" } });
  fireEvent.click(screen.getByRole("button", { name: "Đăng nhập", exact: true }));
  await screen.findByRole("heading", { name: "Hồ sơ cá nhân" });
}

it("saves the name and phone and shows the new name in the account menu", async () => {
  reply["/api/users/me"] = (body) => json({ ...user, ...body, phone: body.phone || null });
  await openSignedIn();
  expect(screen.getByLabelText("Email").value).toBe(user.email);
  expect(screen.getByRole("button", { name: "Lưu thay đổi" }).disabled).toBe(true);

  fireEvent.change(screen.getByLabelText("Số điện thoại"), { target: { value: "123" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
  await screen.findByText("Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.");
  expect(requests).toHaveLength(0);

  fireEvent.change(screen.getByLabelText("Họ tên"), { target: { value: " Lan Anh " } });
  fireEvent.change(screen.getByLabelText("Số điện thoại"), { target: { value: "0912345678" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
  await screen.findByText("Đã lưu thông tin.");
  expect(requests).toEqual([{
    path: "/api/users/me", method: "PATCH", auth: "Bearer fixture-session",
    body: { full_name: "Lan Anh", phone: "0912345678" },
  }]);
  expect(screen.getByLabelText("Tài khoản của Lan Anh")).toBeTruthy();
});

it("keeps the user signed in when the current password is wrong", async () => {
  reply["/api/users/me/password"] = () => json({ error: "x", code: "INVALID_CURRENT_PASSWORD" }, 400);
  await openSignedIn();
  fireEvent.change(screen.getByLabelText("Mật khẩu hiện tại"), { target: { value: "wrong-input" } });
  fireEvent.change(screen.getByLabelText("Mật khẩu mới"), { target: { value: "new-fixture-input" } });
  fireEvent.change(screen.getByLabelText("Nhập lại mật khẩu mới"), { target: { value: "other-fixture-input" } });
  fireEvent.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));
  await screen.findByText("Mật khẩu nhập lại chưa khớp.");
  expect(requests).toHaveLength(0);

  fireEvent.change(screen.getByLabelText("Nhập lại mật khẩu mới"), { target: { value: "new-fixture-input" } });
  fireEvent.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));
  await screen.findByText("Mật khẩu hiện tại chưa đúng.");
  expect(screen.getByRole("heading", { name: "Hồ sơ cá nhân" })).toBeTruthy();
});

it("signs out with a notice after the password changes", async () => {
  reply["/api/users/me/password"] = () => json({ message: "ok", sessions_revoked: true });
  await openSignedIn();
  fireEvent.change(screen.getByLabelText("Mật khẩu hiện tại"), { target: { value: "fixture-input" } });
  fireEvent.change(screen.getByLabelText("Mật khẩu mới"), { target: { value: "new-fixture-input" } });
  fireEvent.change(screen.getByLabelText("Nhập lại mật khẩu mới"), { target: { value: "new-fixture-input" } });
  fireEvent.click(screen.getByRole("button", { name: "Đổi mật khẩu" }));
  await screen.findByText("Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.");
  expect(requests[0]).toMatchObject({
    method: "PUT", body: { current_password: "fixture-input", new_password: "new-fixture-input" },
  });
  await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
});
