import { api } from "@/lib/api-client";

// The refresh cookie is HttpOnly: requests must include credentials to send or receive it.
const withCookie = { method: "POST", credentials: "include" };

export function requestLogin(email, password) {
  return api("/auth/login", { ...withCookie, body: { email, password } });
}

export function requestGoogleLogin(credential) {
  return api("/auth/google", { ...withCookie, body: { credential } });
}

let pending = null;

/**
 * One refresh at a time: in this tab through `pending`, across tabs through a Web Lock.
 * Two parallel refreshes would send the same cookie twice, which the API treats as theft.
 */
export function refreshSession() {
  pending ??= withLock(() => api("/auth/refresh", withCookie)).finally(() => {
    pending = null;
  });
  return pending;
}

function withLock(task) {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request("cinema-auth-refresh", task) : task();
}

export function revokeSession() {
  return api("/auth/logout", withCookie);
}

/** The in-memory session kept by AuthProvider, from a sign-in or refresh answer. */
export function toSession(result) {
  return {
    user: result.user,
    token: result.access_token,
    expiresAt: Date.now() + result.expires_in * 1000,
  };
}
