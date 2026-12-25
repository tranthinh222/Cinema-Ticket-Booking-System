import { afterEach, expect, it, vi } from "vitest";
import { refreshSession, requestLogin, revokeSession, toSession } from "./session-api";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ api }));
afterEach(() => vi.resetAllMocks());

it("sends credentials so the refresh cookie travels", async () => {
  api.mockResolvedValue({});
  await requestLogin("a@example.com", "x");
  await revokeSession();
  expect(api.mock.calls.map(([path, options]) => [path, options.credentials])).toEqual([
    ["/auth/login", "include"],
    ["/auth/logout", "include"],
  ]);
});

it("shares one refresh between parallel callers", async () => {
  let finish;
  api.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const both = Promise.all([refreshSession(), refreshSession()]);
  finish({ access_token: "t" });
  expect(await both).toEqual([{ access_token: "t" }, { access_token: "t" }]);
  expect(api).toHaveBeenCalledTimes(1);

  api.mockResolvedValue({ access_token: "u" });
  await refreshSession();
  expect(api).toHaveBeenCalledTimes(2);
});

it("turns an API answer into an expiring session", () => {
  vi.useFakeTimers({ now: 1000 });
  expect(toSession({ user: { id: 1 }, access_token: "t", expires_in: 900 })).toEqual({ user: { id: 1 }, token: "t", expiresAt: 901_000 });
  vi.useRealTimers();
});
