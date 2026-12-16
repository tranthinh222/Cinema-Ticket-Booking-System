import { describe, expect, it } from "vitest";
import { authReducer, guestState } from "./auth-reducer";

const session = { user: { id: 1, role: "customer" }, token: "t1", expiresAt: 1 };
const signedIn = { session, expired: false };

describe("authReducer", () => {
  it("signs in and clears the expired notice", () => {
    expect(authReducer({ session: null, expired: true }, { type: "signed_in", session })).toEqual(signedIn);
  });
  it("signs out without an expired notice", () => {
    expect(authReducer(signedIn, { type: "signed_out" })).toEqual(guestState);
  });
  it("expires the current session", () => {
    expect(authReducer(signedIn, { type: "session_expired", token: "t1" })).toEqual({ session: null, expired: true });
  });
  it("ignores the expiry of an older session", () => {
    expect(authReducer(signedIn, { type: "session_expired", token: "t0" })).toBe(signedIn);
    expect(authReducer(guestState, { type: "session_expired", token: "t0" })).toBe(guestState);
  });
  it("rejects unknown actions", () => {
    expect(() => authReducer(guestState, { type: "other" })).toThrow(/Unknown auth action/);
  });
});
