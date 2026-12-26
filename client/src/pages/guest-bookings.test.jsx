// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  seats: [], totalAmount: 160000, cancellation: { eligible: false, deadline: "2030-12-26T23:00:00.000Z" },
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
