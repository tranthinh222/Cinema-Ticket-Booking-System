// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/auth/auth-provider";
import { routes } from "./routes";

let router;
beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    const path = new URL(String(url), "http://localhost").pathname;
    if (!path.startsWith("/api/")) throw new Error("Unexpected API path");
    if (path === "/api/movies/example") {
      return new Response(JSON.stringify({ id: 1, slug: "example", title: "Phim thử nghiệm", status: "now_showing", age_rating: "P", duration_minutes: 90, release_date: "2026-12-16", genres: [{ id: 1, name: "Gia đình", slug: "gia-dinh" }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ data: [], pagination: { page: 1, total: 0, totalPages: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  cleanup();
  router?.dispose();
  vi.unstubAllGlobals();
});

function open(path, routeObjects = routes) {
  router = createMemoryRouter(routeObjects, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><AuthProvider><RouterProvider router={router} /></AuthProvider></QueryClientProvider>);
}

// Pages are lazy-loaded; a cold CI runner can take a few seconds to import one.
const LAZY_PAGE = { timeout: 5000 };
const LAZY_TEST_TIMEOUT = 20_000;

describe("customer routes", () => {
  it("navigates between lazy pages while keeping the customer shell", async () => {
    open("/");
    await screen.findByRole("heading", {
      name: "Hẹn bạn tại rạp chiếu phim.",
    }, LAZY_PAGE);
    fireEvent.click(within(screen.getByRole("navigation", { name: "Điều hướng chính" })).getByRole("link", { name: "Phim" }));
    await screen.findByRole("heading", { name: "Khám phá phim" }, LAZY_PAGE);
    expect(
      screen.getByRole("navigation", { name: "Điều hướng chính" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Phim" })
        .getAttribute("aria-current"),
    ).toBe("page");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("main")), LAZY_PAGE);
    await act(() => router.navigate(-1));
    await screen.findByRole("heading", {
      name: "Hẹn bạn tại rạp chiếu phim.",
    }, LAZY_PAGE);
  }, LAZY_TEST_TIMEOUT);

  it("opens a nested movie detail URL directly", async () => {
    open("/movies/example");
    await screen.findByRole("heading", { name: "Phim thử nghiệm" }, LAZY_PAGE);
    expect(screen.getByText("Gia đình")).toBeTruthy();
    expect(
      within(screen.getByRole("main"))
        .getByRole("link", { name: /Danh sách phim/ })
        .getAttribute("href"),
    ).toBe("/movies");
  }, LAZY_TEST_TIMEOUT);

  it("shows a not-found page with navigation back home", async () => {
    open("/missing");
    await screen.findByRole("heading", { name: "Không tìm thấy trang" }, LAZY_PAGE);
    fireEvent.click(screen.getByRole("link", { name: "Về trang chủ" }));
    await screen.findByRole("heading", {
      name: "Hẹn bạn tại rạp chiếu phim.",
    }, LAZY_PAGE);
  }, LAZY_TEST_TIMEOUT);

  it("handles loader errors without exposing internal details", async () => {
    const errorRoutes = [
      {
        ...routes[0],
        children: [
          {
            index: true,
            loader: () => {
              throw new Error("private database detail");
            },
            Component: () => null,
          },
        ],
      },
    ];
    open("/", errorRoutes);
    await screen.findByRole("heading", { name: "Không thể tải trang" });
    expect(screen.queryByText("private database detail")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Tải lại trang" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Về trang chủ" })
        .getAttribute("href"),
    ).toBe("/");
  });
});
