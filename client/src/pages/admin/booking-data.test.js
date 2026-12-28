import { afterEach, expect, it, vi } from "vitest";
import { adminRequest, bindSession } from "@/lib/session";
import { bookingSource } from "./booking-data";

const viewer = { id: 4, role: "manager", cinema_id: 1 };
const session = { user: viewer, token: "fixture-token" };
const apiBase = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/+$/, "");
const apiPath = (path) => `${apiBase}${path}`;
const summary = {
  id: 16,
  code: "DEMOBK01",
  status: "confirmed",
  created_at: "2026-12-15T12:30:00Z",
  total_amount: 115000,
  cinema: { id: 1, name: "Sao Mai" },
};

afterEach(() => {
  bindSession(null);
  vi.unstubAllGlobals();
});

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

it("sends the bearer and abort signal, and maps filters, pagination and list DTOs", async () => {
  const fetch = vi.fn().mockImplementation(() => json({ data: [summary], pagination: { totalPages: 3 } }));
  vi.stubGlobal("fetch", fetch);
  bindSession({ ...session, user: { ...viewer, role: "admin" } });
  const { signal } = new AbortController();
  const result = await bookingSource.list(
    { code: " Demo +01 ", status: "confirmed", cinema: "1", page: 2, pageSize: 20 },
    { signal, role: "admin" },
  );
  expect(result).toEqual({ rows: [{
    id: 16, code: "DEMOBK01", status: "confirmed", createdAt: summary.created_at,
    totalAmount: 115000, cinemaName: "Sao Mai", refundPending: undefined,
  }], totalPages: 3 });
  const [path, options] = fetch.mock.calls[0];
  expect(path).toBe(apiPath("/admin/bookings?page=2&limit=20&code=Demo+%2B01&status=confirmed&cinema_id=1"));
  expect(options.signal).toBe(signal);
  expect(options.headers.get("Authorization")).toBe("Bearer fixture-token");
});

it("keeps manager requests scoped by the server and preserves the admin-only helper", async () => {
  const fetch = vi.fn().mockResolvedValue(json({ data: [], pagination: { totalPages: 0 } }));
  vi.stubGlobal("fetch", fetch);
  bindSession(session);
  await bookingSource.list({ code: "  ", cinema: "9", page: 1, pageSize: 20 }, { role: "manager" });
  expect(fetch.mock.calls[0][0]).toBe(apiPath("/admin/bookings?page=1&limit=20"));
  await expect(adminRequest("/cinemas", { method: "POST" })).rejects.toMatchObject({ status: 403 });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("sends the pending-refund filter and records a manual transfer with the session", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(json({ data: [], pagination: { totalPages: 0 } }))
    .mockResolvedValueOnce(json({ id: 16, refunded_at: summary.created_at, manual_refund_reference: "BANK-REF-1" }));
  vi.stubGlobal("fetch", fetch);
  bindSession(session);
  await bookingSource.list({ code: "", status: "", refund: "pending", cinema: "", page: 1, pageSize: 20 }, { role: "manager" });
  expect(fetch.mock.calls[0][0]).toBe(apiPath("/admin/bookings?page=1&limit=20&refund=pending"));
  await bookingSource.confirmManualRefund(16, "BANK-REF-1");
  expect(fetch.mock.calls[1][0]).toBe(apiPath("/admin/bookings/16/manual-refund"));
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ reference: "BANK-REF-1" });
});

it("maps details using the stored values and discards fields outside the UI DTO", async () => {
  const fetch = vi.fn().mockResolvedValue(json({
    ...summary,
    showtime: { starts_at: summary.created_at, format: "2D", room_name: "Phòng 1", movie_title: "Phim" },
    seats_amount: 60000,
    combos_amount: 55000,
    seats: [{ row_label: "B", column_number: 3, span: 2, seat_type: "couple", unit_price: 60000 }],
    combos: [{ name: "Combo", quantity: 1, unit_price: 55000 }],
    confirmed_at: summary.created_at,
    cancelled_at: null,
    payment_transaction_id: 99,
  }));
  vi.stubGlobal("fetch", fetch);
  bindSession(session);
  expect(await bookingSource.detail(16, {})).toEqual({
    id: 16, code: "DEMOBK01", status: "confirmed", createdAt: summary.created_at,
    totalAmount: 115000, cinemaName: "Sao Mai", refundPending: undefined,
    showtime: { startsAt: summary.created_at, format: "2D", roomName: "Phòng 1", movieTitle: "Phim" },
    seatsAmount: 60000,
    combosAmount: 55000,
    seats: [{ rowLabel: "B", columnNumber: 3, span: 2, type: "couple", unitPrice: 60000 }],
    combos: [{ name: "Combo", quantity: 1, unitPrice: 55000 }],
    confirmedAt: summary.created_at,
    cancelledAt: null,
    refundAmount: undefined,
    refundPercent: undefined,
    refundedAt: undefined,
    manualRefundReference: undefined,
    refundDemoEnabled: undefined,
    customerName: undefined,
    customerEmail: undefined,
    customerPhone: undefined,
  });
  expect(fetch.mock.calls[0][0]).toBe(apiPath("/admin/bookings/16"));
});

it("uses the existing session expiry callback for a 401 but leaves 403 and 404 to the view", async () => {
  const expired = vi.fn();
  const fetch = vi.fn()
    .mockResolvedValueOnce(json({}, 403))
    .mockResolvedValueOnce(json({}, 404))
    .mockResolvedValueOnce(json({}, 401));
  vi.stubGlobal("fetch", fetch);
  bindSession(session, expired);
  await expect(bookingSource.detail(16, {})).rejects.toMatchObject({ status: 403 });
  await expect(bookingSource.detail(16, {})).rejects.toMatchObject({ status: 404 });
  expect(expired).not.toHaveBeenCalled();
  await expect(bookingSource.detail(16, {})).rejects.toMatchObject({ status: 401 });
  expect(expired).toHaveBeenCalledExactlyOnceWith(session.token);
});

it("loads all cinema catalog pages and passes the same abort signal", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(json({ data: [{ id: 1, name: "Sao Mai", slug: "mai" }], pagination: { totalPages: 2 } }))
    .mockResolvedValueOnce(json({ data: [{ id: 2, name: "Bình Minh" }], pagination: { totalPages: 2 } }));
  vi.stubGlobal("fetch", fetch);
  const { signal } = new AbortController();
  expect(await bookingSource.cinemas({ signal })).toEqual([{ id: 1, name: "Sao Mai" }, { id: 2, name: "Bình Minh" }]);
  expect(fetch.mock.calls.map(([url, options]) => [url, options.signal])).toEqual([
    [apiPath("/cinemas?page=1&limit=100"), signal],
    [apiPath("/cinemas?page=2&limit=100"), signal],
  ]);
});
