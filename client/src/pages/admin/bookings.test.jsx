// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BookingWorkspace } from "./bookings";

const viewer = { id: 1, role: "admin", cinema_id: null };
const row = {
  id: 15,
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
    <BookingWorkspace source={{ cinemas: async () => [], ...source }} viewer={user} />
  </QueryClientProvider>);
}

it("renders a fixture and applies pagination, search and filters", async () => {
  const list = vi.fn(async () => ({ rows: [row], totalPages: 2 }));
  setup({ list, cinemas: async () => [{ id: 1, name: row.cinemaName }] });
  await screen.findByText(row.code);
  await waitFor(() => expect(screen.getByLabelText("Cụm rạp").nextElementSibling.querySelector('option[value="1"]')).toBeTruthy());
  expect(screen.getByText(/125\.000\s*₫/)).toBeTruthy();
  expect(screen.getByText("15/12/2026, 19:30")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Trang trước" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
  await screen.findByText("Trang 2 / 2");
  expect(screen.getByRole("button", { name: "Trang sau" }).disabled).toBe(true);

  fireEvent.change(screen.getByLabelText("Mã đặt chỗ"), { target: { value: " BOOK " } });
  fireEvent.change(screen.getByLabelText("Trạng thái").nextElementSibling, { target: { value: "confirmed" } });
  fireEvent.change(screen.getByLabelText("Cụm rạp").nextElementSibling, { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));
  await screen.findByText("Trang 1 / 2");
  expect(list).toHaveBeenLastCalledWith(
    { code: "BOOK", status: "confirmed", refund: "", cinema: "1", page: 1, pageSize: 20 },
    { signal: expect.any(AbortSignal), role: "admin" },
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
  expect(screen.getByText("Đang tải danh sách đặt chỗ…")).toBeTruthy();
  fail(new Error("Backend unavailable"));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  await screen.findByText("Chưa có đặt chỗ");
});

it("does not offer a cinema selector to managers and treats 403 as denied", async () => {
  const cinemas = vi.fn();
  setup({ list: vi.fn().mockRejectedValue({ status: 403 }), cinemas },
    { id: 2, role: "manager", cinema_id: 1 });
  expect(screen.queryByLabelText("Cụm rạp")).toBeNull();
  expect((await screen.findByRole("alert")).textContent).toContain("không có quyền");
  expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
  expect(cinemas).not.toHaveBeenCalled();
});

it("keeps the booking list usable when the cinema catalog fails and retries the catalog", async () => {
  const cinemas = vi.fn().mockRejectedValueOnce(new Error("Catalog offline"))
    .mockResolvedValue([{ id: 1, name: row.cinemaName }]);
  setup({ list: async () => ({ rows: [row], totalPages: 1 }), cinemas });
  await screen.findByText("Không thể tải danh mục rạp.");
  expect(screen.getByLabelText("Cụm rạp").disabled).toBe(true);
  expect(screen.getByRole("button", { name: "Áp dụng bộ lọc" }).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Tải lại danh mục rạp" }));
  await waitFor(() => expect(screen.getByLabelText("Cụm rạp").nextElementSibling.querySelector('option[value="1"]')).toBeTruthy());
  expect(screen.getByLabelText("Cụm rạp").disabled).toBe(false);
});

it("cancels an obsolete list request when a different filter is applied", async () => {
  let oldSignal;
  let resolveOld;
  const oldPage = new Promise(resolve => { resolveOld = resolve; });
  const list = vi.fn()
    .mockImplementationOnce((_, { signal }) => { oldSignal = signal; return oldPage; })
    .mockResolvedValue({ rows: [], totalPages: 0 });
  setup({ list });
  await waitFor(() => expect(oldSignal).toBeDefined());
  fireEvent.change(screen.getByLabelText("Mã đặt chỗ"), { target: { value: "NO-MATCH" } });
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));
  await screen.findByText("Không có đặt chỗ phù hợp");
  expect(oldSignal.aborted).toBe(true);
  resolveOld({ rows: [row], totalPages: 1 });
  expect(screen.queryByText(row.code)).toBeNull();
});

it("loads detail on demand, retries errors and renders the stored amounts", async () => {
  const detail = vi.fn().mockRejectedValueOnce({ status: 500 }).mockResolvedValue({
    ...row,
    showtime: { startsAt: row.createdAt, format: "2D", movieTitle: "Phim mẫu", roomName: "Phòng 01" },
    seats: [{ rowLabel: "A", columnNumber: 3, span: 2, type: "couple", unitPrice: 75000 }],
    combos: [{ name: "Combo mẫu", quantity: 2, unitPrice: 25000 }],
    seatsAmount: 75000,
    combosAmount: 50000,
    confirmedAt: row.createdAt,
    cancelledAt: null,
  });
  setup({ list: async () => ({ rows: [row], totalPages: 1 }), detail });
  const trigger = await screen.findByRole("button", { name: "Xem chi tiết BOOK-TEST" });
  expect(detail).not.toHaveBeenCalled();
  fireEvent.click(trigger);
  const dialog = within(await screen.findByRole("dialog"));
  await dialog.findByText("Không thể tải chi tiết đặt chỗ.");
  fireEvent.click(dialog.getByRole("button", { name: "Thử lại" }));
  await dialog.findByText("Phim mẫu");
  expect(dialog.getByText(/Ghế đôi · 2 vị trí/)).toBeTruthy();
  expect(dialog.getByText(/Số lượng 2/)).toBeTruthy();
  expect(dialog.getByText(/125\.000\s*₫/)).toBeTruthy();
  expect(detail).toHaveBeenLastCalledWith(row.id, { signal: expect.any(AbortSignal) });
});

it("confirms a manual refund only after entering a bank transfer reference", async () => {
  const pending = { ...row, status: "cancelled", refundPending: true };
  let refundedAt = null;
  const detail = vi.fn(async () => ({ ...pending,
    showtime: { startsAt: row.createdAt, format: "2D", movieTitle: "Phim mẫu", roomName: "Phòng 01" },
    seats: [], combos: [], seatsAmount: 125000, combosAmount: 0,
    confirmedAt: row.createdAt, cancelledAt: row.createdAt,
    refundAmount: 125000, refundPercent: 100, refundedAt,
    customerName: "Khách thử", customerEmail: "customer@example.test", customerPhone: "0900000000",
  }));
  const confirmManualRefund = vi.fn(async () => { refundedAt = new Date().toISOString(); return { refunded_at: refundedAt }; });
  setup({ list: async () => ({ rows: [pending], totalPages: 1 }), detail, confirmManualRefund });
  fireEvent.click(await screen.findByRole("button", { name: "Xem chi tiết BOOK-TEST" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(await dialog.findByText(/Chờ hoàn tiền thủ công/)).toBeTruthy();
  expect(dialog.getByText(/customer@example.test/)).toBeTruthy();
  fireEvent.change(dialog.getByLabelText("Mã tham chiếu chuyển khoản"), { target: { value: "BANK-REF-1" } });
  fireEvent.click(dialog.getByRole("button", { name: "Ghi nhận hoàn tiền" }));
  expect(confirmManualRefund).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Xác nhận đã hoàn" }));
  await waitFor(() => expect(confirmManualRefund).toHaveBeenCalledWith(row.id, "BANK-REF-1"));
  expect(await dialog.findByText(/Đã hoàn tiền 125\.000/)).toBeTruthy();
});

it("generates a demo refund reference and labels the simulated confirmation", async () => {
  const pending = { ...row, status: "cancelled", refundPending: true };
  let refundedAt = null;
  let manualRefundReference = null;
  const detail = vi.fn(async () => ({ ...pending,
    showtime: { startsAt: row.createdAt, format: "2D", movieTitle: "Phim mẫu", roomName: "Phòng 01" },
    seats: [], combos: [], seatsAmount: 125000, combosAmount: 0,
    confirmedAt: row.createdAt, cancelledAt: row.createdAt,
    refundAmount: 125000, refundPercent: 100, refundedAt, manualRefundReference,
    refundDemoEnabled: true,
    customerName: "Khách thử", customerEmail: "customer@example.test", customerPhone: "0900000000",
  }));
  const confirmManualRefund = vi.fn(async (_id, reference) => {
    manualRefundReference = reference;
    refundedAt = new Date().toISOString();
    return { refunded_at: refundedAt };
  });
  setup({ list: async () => ({ rows: [pending], totalPages: 1 }), detail, confirmManualRefund });
  fireEvent.click(await screen.findByRole("button", { name: "Xem chi tiết BOOK-TEST" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(await dialog.findByText(/Chờ hoàn tiền thủ công/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Tạo mã hoàn tiền demo" }));
  const reference = dialog.getByLabelText("Mã tham chiếu chuyển khoản").value;
  expect(reference).toMatch(/^DEMO-BOOK-TEST-/);
  expect(dialog.getByText(/đánh dấu khoản hoàn là đã hoàn/i)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Ghi nhận hoàn tiền" }));
  expect(confirmManualRefund).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Xác nhận đã hoàn" }));
  await waitFor(() => expect(confirmManualRefund).toHaveBeenCalledWith(row.id, reference));
  expect(await dialog.findByText(/Đã hoàn tiền 125\.000/)).toBeTruthy();
  expect(await dialog.findByText(/Mã tham chiếu hoàn tiền:/)).toBeTruthy();
});

it("shows the same detail message for a missing booking or one outside the cinema", async () => {
  setup({ list: async () => ({ rows: [row], totalPages: 1 }), detail: async () => { throw { status: 404 }; } });
  fireEvent.click(await screen.findByRole("button", { name: "Xem chi tiết BOOK-TEST" }));
  const dialog = within(await screen.findByRole("dialog"));
  await dialog.findByText("Đặt chỗ không tồn tại hoặc nằm ngoài phạm vi truy cập.");
  expect(dialog.queryByRole("button", { name: "Thử lại" })).toBeNull();
});
