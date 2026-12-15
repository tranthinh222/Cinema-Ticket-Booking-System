// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BookingWorkspace } from "./bookings";

const viewer = { id: 1, role: "admin", cinema_id: null };
const row = {
  code: "BOOK-TEST",
  cinemaName: "Rạp thử nghiệm",
  createdAt: "2026-12-15T12:30:00Z",
  status: "confirmed",
  totalAmount: 125000,
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(source, user = viewer) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <BookingWorkspace source={source} viewer={user} />
  </QueryClientProvider>);
}

it("shows the integration state without sending requests", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  setup(null);
  expect(screen.getByText("Chưa kết nối dữ liệu đặt chỗ")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Áp dụng bộ lọc" }).matches(":disabled")).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
});

it("renders a fixture and applies pagination, search and filters", async () => {
  const list = vi.fn(async () => ({ rows: [row], totalPages: 2 }));
  setup({ list, cinemas: [{ id: 1, name: row.cinemaName }] });
  await screen.findByText(row.code);
  expect(screen.getByText(/125\.000\s*₫/)).toBeTruthy();
  expect(screen.getByText("15/12/2026, 19:30")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Trang trước" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
  await screen.findByText("Trang 2 / 2");
  expect(screen.getByRole("button", { name: "Trang sau" }).disabled).toBe(true);

  fireEvent.change(screen.getByLabelText("Mã đặt chỗ"), { target: { value: " BOOK " } });
  fireEvent.change(screen.getByLabelText("Trạng thái"), { target: { value: "confirmed" } });
  fireEvent.change(screen.getByLabelText("Cụm rạp"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));
  await screen.findByText("Trang 1 / 2");
  expect(list).toHaveBeenLastCalledWith(
    { code: "BOOK", status: "confirmed", cinema: "1", page: 1, pageSize: 20 },
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  await screen.findByText("Trang 1 / 2");
  expect(screen.getByLabelText("Mã đặt chỗ").value).toBe("");
});

it("shows loading, a recoverable error and then an empty result", async () => {
  let fail;
  const pending = new Promise((_, reject) => { fail = reject; });
  const list = vi.fn().mockReturnValueOnce(pending).mockResolvedValue({ rows: [], totalPages: 0 });
  setup({ list });
  expect(screen.getByRole("status").textContent).toContain("Đang tải");
  fail(new Error("Backend unavailable"));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  await screen.findByText("Chưa có đặt chỗ");
});

it("does not offer a cinema selector to managers and treats 403 as denied", async () => {
  setup({ list: vi.fn().mockRejectedValue({ status: 403 }), cinemas: [{ id: 9, name: "Rạp khác" }] },
    { id: 2, role: "manager", cinema_id: 1 });
  expect(screen.queryByLabelText("Cụm rạp")).toBeNull();
  expect((await screen.findByRole("alert")).textContent).toContain("không có quyền");
  expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
});
