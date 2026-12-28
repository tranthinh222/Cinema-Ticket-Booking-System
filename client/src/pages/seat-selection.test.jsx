// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, useLocation } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AuthProvider } from "@/auth/auth-provider";
import { Component as SeatSelectionPage } from "./seat-selection";

const SHOWTIME = {
  id: 12,
  movie_title: "Hành Trình Bất Hảo",
  cinema_id: 1,
  cinema_name: "Rạp mẫu Sao Mai",
  room_name: "Phòng mẫu 01",
  format: "2D",
  starts_at: "2026-12-30T12:00:00.000Z",
  status: "on_sale",
};

const SEATS = [
  ...Array.from({ length: 9 }, (_, index) => ({
    seat_id: index + 1,
    row_label: "A",
    column_number: index + 1,
    span: 1,
    seat_type: index >= 6 ? "vip" : "standard",
    status: "available",
  })),
  { seat_id: 10, row_label: "B", column_number: 1, span: 1, seat_type: "standard", status: "held" },
  { seat_id: 11, row_label: "B", column_number: 2, span: 1, seat_type: "standard", status: "sold" },
  { seat_id: 12, row_label: "C", column_number: 1, span: 2, seat_type: "couple", status: "available" },
];

let router;

function BookingStub() {
  const location = useLocation();
  return (
    <div data-testid="booking-stub">
      {JSON.stringify(location.state)}
    </div>
  );
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function renderSeatSelection(entry = "/showtimes/12/seats") {
  router = createMemoryRouter(
    [
      { path: "/showtimes/:id/seats", Component: SeatSelectionPage },
      { path: "/booking/:showtimeId", Component: BookingStub },
      { path: "/showtimes", element: <div>Lịch chiếu</div> },
    ],
    { initialEntries: [entry] },
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
});

afterEach(() => {
  cleanup();
  router?.dispose();
  vi.unstubAllGlobals();
});

describe("SeatSelectionPage (SeatMap)", () => {
  it("renders seat statuses, types and disables held/sold seats", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/showtimes/12") return jsonResponse(SHOWTIME);
        if (path === "/api/showtimes/12/seats") return jsonResponse({ data: SEATS });
        return jsonResponse({}, 404);
      }),
    );

    renderSeatSelection();

    expect(await screen.findByRole("heading", { name: SHOWTIME.movie_title })).toBeTruthy();
    const available = screen.getByRole("button", { name: /A1 \(Ghế thường\) - Còn trống/ });
    const vip = screen.getByRole("button", { name: /A7 \(Ghế VIP\) - Còn trống/ });
    const couple = screen.getByRole("button", { name: /C1 \(Ghế đôi\) - Còn trống/ });
    const held = screen.getByRole("button", { name: /B1 \(Ghế thường\) - Đang được giữ/ });
    const sold = screen.getByRole("button", { name: /B2 \(Ghế thường\) - Đã bán/ });

    expect(available.disabled).toBe(false);
    expect(vip.disabled).toBe(false);
    expect(couple.disabled).toBe(false);
    expect(held.disabled).toBe(true);
    expect(sold.disabled).toBe(true);
  });

  it("explains that the seats were released when the customer returns after the hold expired", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/showtimes/12") return jsonResponse(SHOWTIME);
        if (path === "/api/showtimes/12/seats") return jsonResponse({ data: SEATS });
        return jsonResponse({}, 404);
      }),
    );

    renderSeatSelection({ pathname: "/showtimes/12/seats", state: { holdExpired: true } });

    const notice = await screen.findByRole("status");
    if (!notice.textContent.includes("Đã hết 10 phút giữ ghế")) throw new Error(notice.textContent);
  });

  it("shows no expiry notice on a normal visit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/showtimes/12") return jsonResponse(SHOWTIME);
        if (path === "/api/showtimes/12/seats") return jsonResponse({ data: SEATS });
        return jsonResponse({}, 404);
      }),
    );

    renderSeatSelection();

    await screen.findByRole("heading", { name: SHOWTIME.movie_title });
    expect(screen.queryByText(/Đã hết 10 phút giữ ghế/)).toBeNull();
  });

  it("toggles selection and blocks selecting more than 8 seats", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/showtimes/12") return jsonResponse(SHOWTIME);
        if (path === "/api/showtimes/12/seats") return jsonResponse({ data: SEATS });
        return jsonResponse({}, 404);
      }),
    );

    renderSeatSelection();
    await screen.findByRole("button", { name: /^A1\b/ });

    const submit = screen.getByRole("button", { name: "Giữ ghế & tiếp tục đặt vé" });
    expect(submit.disabled).toBe(true);

    // Select and deselect A1
    const a1 = screen.getByRole("button", { name: /^A1\b/ });
    fireEvent.click(a1);
    expect(a1.getAttribute("aria-pressed")).toBe("true");
    expect(submit.disabled).toBe(false);
    fireEvent.click(a1);
    expect(a1.getAttribute("aria-pressed")).toBe("false");
    expect(submit.disabled).toBe(true);

    // Select 8 seats (A1..A8), then attempt A9
    for (let i = 1; i <= 8; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^A${i}\\b`) }));
    }
    const a9 = screen.getByRole("button", { name: /^A9\b/ });
    fireEvent.click(a9);

    expect(a9.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("alert").textContent).toContain("tối đa 8 ghế");
  });

  it("creates a hold and navigates to /booking/:showtimeId with hold state", async () => {
    let holdBody;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, options = {}) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/showtimes/12") return jsonResponse(SHOWTIME);
        if (path === "/api/showtimes/12/seats") return jsonResponse({ data: SEATS });
        if (path === "/api/showtimes/12/holds" && options.method === "POST") {
          holdBody = JSON.parse(options.body);
          return jsonResponse(
            {
              id: 55,
              token: "hold-token-test",
              showtime_id: 12,
              seat_ids: holdBody.seat_ids,
              expires_at: "2026-12-30T12:10:00.000Z",
            },
            201,
          );
        }
        return jsonResponse({}, 404);
      }),
    );

    renderSeatSelection();
    await screen.findByRole("button", { name: /^A1\b/ });
    fireEvent.click(screen.getByRole("button", { name: /^A1\b/ }));
    fireEvent.click(screen.getByRole("button", { name: /^A2\b/ }));
    fireEvent.click(screen.getByRole("button", { name: "Giữ ghế & tiếp tục đặt vé" }));

    const stub = await screen.findByTestId("booking-stub");
    expect(holdBody).toEqual({ seat_ids: [1, 2] });
    const navState = JSON.parse(stub.textContent);
    expect(navState.holdId).toBe(55);
    expect(navState.holdToken).toBe("hold-token-test");
    expect(navState.showtime.id).toBe(12);
    expect(navState.seats.map((seat) => seat.label)).toEqual(["A1", "A2"]);
  });

  it("shows a conflict message and refreshes seats when hold fails with 409", async () => {
    let seatFetches = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, options = {}) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/showtimes/12") return jsonResponse(SHOWTIME);
        if (path === "/api/showtimes/12/seats") {
          seatFetches += 1;
          return jsonResponse({ data: SEATS });
        }
        if (path === "/api/showtimes/12/holds" && options.method === "POST") {
          return jsonResponse({ error: "Seats taken", code: "SEATS_UNAVAILABLE" }, 409);
        }
        return jsonResponse({}, 404);
      }),
    );

    renderSeatSelection();
    await screen.findByRole("button", { name: /^A1\b/ });
    fireEvent.click(screen.getByRole("button", { name: /^A1\b/ }));
    fireEvent.click(screen.getByRole("button", { name: "Giữ ghế & tiếp tục đặt vé" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("người khác giữ");
    await waitFor(() => expect(seatFetches).toBeGreaterThanOrEqual(2));
  });

  it("subscribes to WebSocket seat updates, refreshes seat status, and closes on unmount", async () => {
    const instances = [];
    class FakeWebSocket {
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;

      constructor(url) {
        this.url = url;
        this.readyState = FakeWebSocket.OPEN;
        this.listeners = new Map();
        this.close = vi.fn(() => {
          this.readyState = FakeWebSocket.CLOSED;
        });
        instances.push(this);
      }

      addEventListener(type, handler) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(handler);
      }

      removeEventListener(type, handler) {
        this.listeners.get(type)?.delete(handler);
      }

      emitMessage(payload) {
        for (const handler of this.listeners.get("message") ?? []) {
          handler({ data: JSON.stringify(payload) });
        }
      }
    }

    vi.stubGlobal("WebSocket", FakeWebSocket);

    let currentSeats = SEATS;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/showtimes/12") return jsonResponse(SHOWTIME);
        if (path === "/api/showtimes/12/seats") return jsonResponse({ data: currentSeats });
        return jsonResponse({}, 404);
      }),
    );

    const view = renderSeatSelection();

    const a1Initial = await screen.findByRole("button", { name: /A1 \(Ghế thường\) - Còn trống/ });
    expect(a1Initial.disabled).toBe(false);
    expect(instances).toHaveLength(1);
    expect(instances[0].url).toMatch(/^ws:\/\/.+\/api\/showtimes\/12\/seats\/ws$/);

    currentSeats = SEATS.map((seat) =>
      seat.seat_id === 1 ? { ...seat, status: "held" } : seat,
    );
    instances[0].emitMessage({ event: "seats_updated", showtime_id: 12, reason: "held", seat_ids: [1] });

    const a1Held = await screen.findByRole("button", { name: /A1 \(Ghế thường\) - Đang được giữ/ });
    expect(a1Held.disabled).toBe(true);

    // Restoring from browser Back/Forward cache (bfcache) reconnects WebSocket and refreshes seats.
    currentSeats = SEATS.map((seat) =>
      seat.seat_id === 2 ? { ...seat, status: "sold" } : seat,
    );
    const pageShowEvent = new Event("pageshow");
    Object.defineProperty(pageShowEvent, "persisted", { value: true });
    window.dispatchEvent(pageShowEvent);

    expect(instances).toHaveLength(2);
    expect(instances[0].close).toHaveBeenCalledTimes(1);
    const a2Sold = await screen.findByRole("button", { name: /A2 \(Ghế thường\) - Đã bán/ });
    expect(a2Sold.disabled).toBe(true);

    view.unmount();
    expect(instances[1].close).toHaveBeenCalledTimes(1);
  });
});
