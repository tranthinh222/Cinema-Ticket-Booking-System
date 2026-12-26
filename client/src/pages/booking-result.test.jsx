// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AuthProvider } from "@/auth/auth-provider";
import { routes } from "@/app/routes";
import { LAST_BOOKING_STORAGE_KEY } from "@/pages/booking";

let router;

afterEach(() => {
  cleanup();
  router?.dispose();
  window.sessionStorage.clear();
});

function renderResultRoute(entry) {
  router = createMemoryRouter(routes, { initialEntries: [entry] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe("booking result page (/booking/result)", () => {
  it("renders succeeded state with booking code, transaction id, and lookup links", async () => {
    window.sessionStorage.setItem(
      LAST_BOOKING_STORAGE_KEY,
      JSON.stringify({ code: "BK778899", totalAmount: 245000, transactionId: 301 }),
    );

    renderResultRoute("/booking/result?code=BK778899&transactionId=301&status=succeeded");

    await screen.findByRole("heading", { name: "Thanh toán thành công" });
    expect(document.body.textContent).toContain("BK778899");
    expect(document.body.textContent).toContain("#301");
    expect(document.body.textContent).toContain("245.000");

    const lookupLink = screen.getByRole("link", { name: /Tra cứu đặt chỗ/ });
    expect(lookupLink.getAttribute("href")).toBe("/guest-bookings?ma=BK778899");
    const moviesLink = screen.getByRole("link", { name: /Xem phim khác/ });
    expect(moviesLink.getAttribute("href")).toBe("/movies");
  });

  it("renders failed state and falls back to sessionStorage summary", async () => {
    window.sessionStorage.setItem(
      LAST_BOOKING_STORAGE_KEY,
      JSON.stringify({ code: "BKFAIL01", totalAmount: 120000, transactionId: 99 }),
    );

    renderResultRoute("/booking/result?status=failed");

    await screen.findByRole("heading", { name: "Thanh toán chưa thành công" });
    expect(document.body.textContent).toContain("BKFAIL01");
    expect(document.body.textContent).toContain("#99");
  });

  it("renders expired state with transaction details from query and sessionStorage", async () => {
    window.sessionStorage.setItem(
      LAST_BOOKING_STORAGE_KEY,
      JSON.stringify({ code: "UF3FSF7V", totalAmount: 770000, transactionId: 69 }),
    );

    renderResultRoute("/booking/result?transactionId=69&status=expired");

    await screen.findByRole("heading", { name: "Giao dịch đã hết hạn" });
    expect(document.body.textContent).toContain("UF3FSF7V");
    expect(document.body.textContent).toContain("#69");
    expect(document.body.textContent).toContain("770.000");
  });
});
