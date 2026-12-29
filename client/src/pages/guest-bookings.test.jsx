// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthContext } from "@/lib/session";
import { Component } from "./guest-bookings";

const { api, sessionRequest } = vi.hoisted(() => ({ api: vi.fn(), sessionRequest: vi.fn() }));
vi.mock("@/lib/api-client", async (original) => ({ ...(await original()), api }));
vi.mock("@/lib/session", async (original) => ({ ...(await original()), sessionRequest }));

const booking = {
  code: "7FEJ56LZ", status: "confirmed", accountBooking: true,
  movieTitle: "Bò Sữa Bay", startsAt: "2030-12-27T02:00:00.000Z",
  cinemaName: "Rạp mẫu Sao Mai", roomName: "Phòng mẫu 01",
  seats: [], totalAmount: 160000, refundAmount: 0, refundPercent: null,
  cancellation: { eligible: false, refundAmount: 0, refundPercent: 0, deadline: "2030-12-26T23:00:00.000Z", fullRefundDeadline: "2030-12-26T02:00:00.000Z" },
};

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
  vi.resetAllMocks();
});

function open(auth) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}><MemoryRouter><AuthContext value={auth}><Component /></AuthContext></MemoryRouter></QueryClientProvider>) };
}

it("looks up an account booking with the signed-in customer's token", async () => {
  sessionRequest.mockResolvedValue(booking);
  open({ session: { user: { id: 1, role: "customer" } }, restoring: false });
  fireEvent.change(screen.getByLabelText("Mã đặt vé"), { target: { value: booking.code } });
  fireEvent.click(screen.getByRole("button", { name: "Tra cứu" }));
  await screen.findByText(booking.movieTitle);
  expect(sessionRequest).toHaveBeenCalledWith(`/guest-bookings/${booking.code}`);
  expect(api).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: /xem lịch sử đặt vé/i }).getAttribute("href")).toBe("/booking-history");
  expect(screen.queryByRole("button", { name: "Hủy vé" })).toBeNull();
});

it("cancels an eligible account booking from lookup without asking for a phone number", async () => {
  const eligible = { ...booking, cancellation: { ...booking.cancellation, eligible: true, refundAmount: 160000, refundPercent: 100 } };
  const cancelled = { ...eligible, status: "cancelled", refundAmount: 160000, refundPercent: 100, refundedAt: "2030-12-26T00:00:00.000Z",
    cancellation: { ...eligible.cancellation, eligible: false } };
  sessionRequest.mockResolvedValueOnce(eligible).mockResolvedValueOnce(cancelled);
  open({ session: { user: { id: 1, role: "customer" } }, restoring: false });
  fireEvent.change(screen.getByLabelText("Mã đặt vé"), { target: { value: booking.code } });
  fireEvent.click(screen.getByRole("button", { name: "Tra cứu" }));
  await screen.findByText(booking.movieTitle);
  expect(screen.queryByLabelText("Số điện thoại đã đặt vé")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Hủy vé" }));
  expect(screen.getByRole("dialog", { name: "Xác nhận hủy cả đơn vé?" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận hủy vé" }));
  await waitFor(() => expect(sessionRequest).toHaveBeenNthCalledWith(2, `/bookings/mine/${booking.code}/cancel`, { method: "POST" }));
  expect(await screen.findByText(/Đã hủy · Đã hoàn 160.000/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Hủy vé" })).toBeNull();
  expect(api).not.toHaveBeenCalled();
});

it("explains that a SePay refund is unavailable and keeps the booking active", async () => {
  const eligible = { ...booking, cancellation: { ...booking.cancellation, eligible: true, refundAmount: 160000, refundPercent: 100 } };
  sessionRequest.mockResolvedValueOnce(eligible).mockRejectedValueOnce({ status: 409, data: { code: "REFUND_UNAVAILABLE" } });
  open({ session: { user: { id: 1, role: "customer" } }, restoring: false });
  fireEvent.change(screen.getByLabelText("Mã đặt vé"), { target: { value: booking.code } });
  fireEvent.click(screen.getByRole("button", { name: "Tra cứu" }));
  await screen.findByText(booking.movieTitle);
  fireEvent.click(screen.getByRole("button", { name: "Hủy vé" }));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận hủy vé" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Vé chưa bị hủy/);
  expect(screen.getByText("Hiệu lực")).toBeTruthy();
});

it("shows cancellation and a pending manual refund after a SePay payment", async () => {
  const eligible = { ...booking, cancellation: { ...booking.cancellation, eligible: true, refundAmount: 160000, refundPercent: 100 } };
  const cancelled = { ...eligible, status: "cancelled", refundAmount: 160000, refundPercent: 100, refundedAt: null,
    cancellation: { ...eligible.cancellation, eligible: false } };
  sessionRequest.mockResolvedValueOnce(eligible).mockResolvedValueOnce(cancelled);
  open({ session: { user: { id: 1, role: "customer" } }, restoring: false });
  fireEvent.change(screen.getByLabelText("Mã đặt vé"), { target: { value: booking.code } });
  fireEvent.click(screen.getByRole("button", { name: "Tra cứu" }));
  await screen.findByText(booking.movieTitle);
  fireEvent.click(screen.getByRole("button", { name: "Hủy vé" }));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận hủy vé" }));
  expect((await screen.findByRole("status")).textContent).toMatch(/đang chờ rạp xử lý thủ công/);
  expect(screen.getByText("Đã hủy")).toBeTruthy();
});

it("shows a completed demo refund as refunded on ticket lookup", async () => {
  sessionRequest.mockResolvedValue({ ...booking, status: "cancelled", refundAmount: 160000, refundPercent: 100,
    refundedAt: "2030-12-26T00:00:00.000Z", refundSimulated: true });
  open({ session: { user: { id: 1, role: "customer" } }, restoring: false });
  fireEvent.change(screen.getByLabelText("Mã đặt vé"), { target: { value: booking.code } });
  fireEvent.click(screen.getByRole("button", { name: "Tra cứu" }));
  expect(await screen.findByText(/Đã hoàn tiền 160\.000.*\(100%\)/)).toBeTruthy();
});

it("waits for session restoration before following a booking code link", async () => {
  window.history.replaceState({}, "", `/?ma=${booking.code}`);
  sessionRequest.mockResolvedValue(booking);
  const { client, rerender } = open({ session: null, restoring: true });
  expect(api).not.toHaveBeenCalled();
  expect(sessionRequest).not.toHaveBeenCalled();
  rerender(<QueryClientProvider client={client}><MemoryRouter><AuthContext value={{ session: { user: { id: 1, role: "customer" } }, restoring: false }}><Component /></AuthContext></MemoryRouter></QueryClientProvider>);
  await screen.findByText(booking.movieTitle);
  expect(sessionRequest).toHaveBeenCalledWith(`/guest-bookings/${booking.code}`);
  expect(api).not.toHaveBeenCalled();
});
