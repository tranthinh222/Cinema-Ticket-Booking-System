// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { UserWorkspace } from "./users";
import { AdminToaster } from "@/components/ui/admin-toaster";
import { toast } from "sonner";

const viewer = { id: 1, role: "admin", cinema_id: null };
const cinemas = [{ id: 1, name: "Rạp Sao Mai" }, { id: 2, name: "Rạp Bình Minh" }];
const page = (data, totalPages = 1) => ({ data, pagination: { page: 1, limit: 20, offset: 0, total: data.length, totalPages } });
const user = (fields) => ({
  id: 7, email: "lan@example.invalid", full_name: "Lan", phone: null, role: "customer", cinema_id: null,
  cinema_name: null, email_verified: true, disabled: false, locked: false, created_at: "2026-12-15T12:30:00Z", ...fields,
});

afterEach(() => { toast.dismiss(); cleanup(); vi.unstubAllGlobals(); });

function setup(source) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <UserWorkspace viewer={viewer} source={{ cinemas: async () => cinemas, update: vi.fn(), ...source }} />
    <AdminToaster />
  </QueryClientProvider>);
}

it("lists users and sends search, filters and pages to the API", async () => {
  const list = vi.fn(async () => page([user(), user({ id: 8, email: "an@example.invalid", full_name: "An", role: "staff", cinema_id: 1, cinema_name: "Rạp Sao Mai", disabled: true })], 2));
  setup({ list });
  await screen.findByText("lan@example.invalid");
  const staffRow = screen.getByText("an@example.invalid").closest("tr");
  expect(within(staffRow).getByText("Nhân viên")).toBeTruthy();
  expect(within(staffRow).getByText("Rạp Sao Mai")).toBeTruthy();
  expect(within(staffRow).getByText("Đã khóa")).toBeTruthy();
  expect(screen.getAllByText("15/12/2026, 19:30")).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.anything()));

  await waitFor(() => expect(screen.getByLabelText("Cụm rạp").nextElementSibling.querySelector('option[value="2"]')).toBeTruthy());
  fireEvent.change(screen.getByLabelText("Tìm theo tên hoặc email"), { target: { value: "  lan " } });
  fireEvent.change(screen.getByLabelText("Vai trò").nextElementSibling, { target: { value: "staff" } });
  fireEvent.change(screen.getByLabelText("Trạng thái").nextElementSibling, { target: { value: "disabled" } });
  fireEvent.change(screen.getByLabelText("Cụm rạp").nextElementSibling, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(
    { q: "lan", role: "staff", status: "disabled", cinema: "2", page: 1, pageSize: 20 },
    { signal: expect.any(AbortSignal) },
  ));
});

it("shows an empty result and a denied message without retry", async () => {
  setup({ list: vi.fn().mockResolvedValueOnce(page([])).mockRejectedValue({ status: 403 }) });
  await screen.findByText("Chưa có người dùng");
  fireEvent.change(screen.getByLabelText("Vai trò").nextElementSibling, { target: { value: "admin" } });
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Chỉ quản trị viên");
  expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
});

it("assigns a cinema when promoting to manager and refreshes the list", async () => {
  const list = vi.fn(async () => page([user()]));
  const update = vi.fn(async () => user({ role: "manager", cinema_id: 2 }));
  setup({ list, update });
  fireEvent.click(await screen.findByRole("button", { name: "Phân quyền cho Lan" }));
  const roles = screen.getAllByLabelText("Vai trò").at(-1);
  fireEvent.change(roles.nextElementSibling, { target: { value: "manager" } });
  const save = screen.getByRole("button", { name: "Lưu phân quyền" });
  expect(save.disabled).toBe(true);
  await waitFor(() => expect(screen.getAllByLabelText("Cụm rạp").at(-1).disabled).toBe(false));
  fireEvent.change(screen.getAllByLabelText("Cụm rạp").at(-1).nextElementSibling, { target: { value: "2" } });
  fireEvent.click(save);
  await screen.findByText("Đã cập nhật phân quyền.");
  expect(update).toHaveBeenCalledWith(7, { role: "manager", cinema_id: 2 });
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
});

it("disables an account and explains API refusals", async () => {
  const update = vi.fn()
    .mockResolvedValueOnce(user({ disabled: true }))
    .mockRejectedValueOnce({ status: 400, data: { code: "CINEMA_NOT_FOUND" } });
  setup({ list: async () => page([user({ role: "staff", cinema_id: 1, cinema_name: "Rạp Sao Mai" })]), update });
  fireEvent.click(await screen.findByRole("button", { name: "Phân quyền cho Lan" }));
  fireEvent.click(screen.getByRole("button", { name: "Khóa tài khoản" }));
  await screen.findByText("Đã khóa tài khoản và đăng xuất mọi phiên.");
  expect(update).toHaveBeenLastCalledWith(7, { disabled: true });

  await waitFor(() => expect(screen.getAllByLabelText("Cụm rạp").at(-1).nextElementSibling.value).toBe("1"));
  fireEvent.click(screen.getByRole("button", { name: "Lưu phân quyền" }));
  await screen.findByText("Cụm rạp đã chọn không còn tồn tại.");
  expect(update).toHaveBeenLastCalledWith(7, { role: "staff", cinema_id: 1 });
});

it("does not let admins change their own access", async () => {
  setup({ list: async () => page([user({ id: 1, role: "admin", full_name: "Quản trị" })]) });
  fireEvent.click(await screen.findByRole("button", { name: "Phân quyền cho Quản trị" }));
  expect(screen.getAllByLabelText("Vai trò").at(-1).disabled).toBe(true);
  expect(screen.getByRole("button", { name: "Lưu phân quyền" }).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Khóa tài khoản" })).toBeNull();
});
