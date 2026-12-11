// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { routes } from "./routes";

let router;
beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    if (!String(url).startsWith("/api/")) throw new Error("Unexpected API path");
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
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
}

describe("customer routes", () => {
  it("navigates between lazy pages while keeping the customer shell", async () => {
    open("/");
    await screen.findByRole("heading", {
      name: "Hẹn bạn tại rạp chiếu phim.",
    });
    fireEvent.click(screen.getByRole("link", { name: "Khám phá phim" }));
    await screen.findByRole("heading", { name: "Khám phá phim" });
    expect(
      screen.getByRole("navigation", { name: "Điều hướng chính" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Phim" })
        .getAttribute("aria-current"),
    ).toBe("page");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("main")));
    await act(() => router.navigate(-1));
    await screen.findByRole("heading", {
      name: "Hẹn bạn tại rạp chiếu phim.",
    });
  });

  it("opens a nested movie detail URL directly", async () => {
    open("/movies/example");
    await screen.findByRole("heading", { name: "Thông tin phim" });
    expect(
      screen
        .getByRole("link", { name: /Danh sách phim/ })
        .getAttribute("href"),
    ).toBe("/movies");
  });

  it("shows a not-found page with navigation back home", async () => {
    open("/missing");
    await screen.findByRole("heading", { name: "Không tìm thấy trang" });
    fireEvent.click(screen.getByRole("link", { name: "Về trang chủ" }));
    await screen.findByRole("heading", {
      name: "Hẹn bạn tại rạp chiếu phim.",
    });
  });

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
