import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./api-client";

const api = createApiClient("https://cinema.example/api/");
afterEach(() => vi.unstubAllGlobals());

function respond(body, options = {}) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(body, options));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("JSON API client", () => {
  it("joins the base URL and passes cancellation without cookies", async () => {
    const fetchMock = respond('{"items":[]}', {
      headers: { "Content-Type": "application/json" },
    });
    const signal = new AbortController().signal;
    expect(await api("/movies?page=2", { signal })).toEqual({ items: [] });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://cinema.example/api/movies?page=2",
      expect.objectContaining({ signal, credentials: "omit" }),
    );
  });

  it("serializes JSON and supplies the in-memory token", async () => {
    const fetchMock = respond('{"id":1}', {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
    await api("/bookings", {
      method: "POST",
      body: { seats: [1] },
      token: "test-token",
      headers: { "X-Request-ID": "test" },
    });
    const options = fetchMock.mock.calls[0][1];
    expect(options.body).toBe('{"seats":[1]}');
    expect(options.headers.get("Authorization")).toBe("Bearer test-token");
    expect(options.headers.get("Content-Type")).toBe("application/json");
    expect(options.headers.get("X-Request-ID")).toBe("test");
  });

  it("handles an empty 204 response", async () => {
    respond(null, { status: 204 });
    expect(
      await api("/auth/logout", {
        method: "POST",
        credentials: "include",
      }),
    ).toBeNull();
  });

  it("preserves structured validation errors without exposing their message", async () => {
    respond('{"message":"internal detail","fields":{"email":"invalid"}}', {
      status: 422,
      headers: { "Content-Type": "application/problem+json" },
    });
    await expect(api("/users")).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
      data: { fields: { email: "invalid" } },
    });
  });

  it("preserves HTTP status when a proxy returns HTML", async () => {
    respond("<h1>Bad gateway</h1>", {
      status: 502,
      headers: { "Content-Type": "text/html" },
    });
    await expect(api("/movies")).rejects.toMatchObject({
      status: 502,
      data: null,
    });
  });

  it("rejects successful HTML responses such as an accidental SPA fallback", async () => {
    respond("<html>SPA</html>", {
      headers: { "Content-Type": "text/html" },
    });
    await expect(api("/movies")).rejects.toThrow("JSON");
  });

  it("rejects malformed JSON", async () => {
    respond("{bad", { headers: { "Content-Type": "application/json" } });
    await expect(api("/movies")).rejects.toThrow("không hợp lệ");
  });

  it("preserves abort errors so Query can cancel requests", async () => {
    const abort = new DOMException("Aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abort));
    await expect(api("/movies")).rejects.toBe(abort);
  });

  it("preserves network errors", async () => {
    const error = new TypeError("Failed to fetch");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(error));
    await expect(api("/movies")).rejects.toBe(error);
  });

  it.each([
    "https://other.example",
    "//other.example",
    "/../users",
    "/%2e%2e/users",
    "/movies\\..\\users",
  ])("rejects paths outside the API: %s", async (path) => {
    const fetchMock = respond(null, { status: 204 });
    await expect(api(path)).rejects.toBeInstanceOf(TypeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses a typed HTTP error", () => {
    expect(new ApiError(401, null)).toBeInstanceOf(Error);
  });
});
