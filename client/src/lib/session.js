import { createContext, useContext, useSyncExternalStore } from "react";
import { api, ApiError } from "./api-client";
import { queryClient } from "./query-client";

let session = null;
let timer;
let generation = 0;
let expired = false;
const listeners = new Set();
function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function notify() { for (const fn of listeners) fn(); }
export function useSession() { return useSyncExternalStore(subscribe, () => session); }
export function sessionExpired() { return expired; }
export function signOut(wasExpired = false) {
	generation++;
	clearTimeout(timer);
	session = null;
	expired = wasExpired;
	queryClient.clear();
	notify();
}
export async function signIn(email, password) {
	const attempt = ++generation;
	const result = await api("/auth/login", { method: "POST", body: { email, password } });
	const deadline = Date.now() + result.expires_in * 1000;
	const user = await api("/auth/me", { token: result.access_token });
	if (attempt !== generation) return;
	clearTimeout(timer);
	session = { user, token: result.access_token };
	expired = false;
	timer = setTimeout(() => signOut(true), Math.max(0, deadline - Date.now()));
	notify();
}
export async function adminRequest(path, options) {
	const current = session;
	if (current?.user.role !== "admin") throw new ApiError(403, {});
	try {
		return await api(path, { ...options, token: current.token });
	} catch (error) {
		if (error.status === 401 && session === current) signOut(true);
		throw error;
	}
}

export const AuthContext = createContext(null);

/** `{ session, expired, signIn, signOut }` from the nearest AuthProvider. */
export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside AuthProvider");
  return auth;
}

// Lets request helpers outside React read the token. AuthProvider is the only
// writer; the token stays in memory and is never put in browser storage.
let current = null;
let expireSession = () => {};

export function bindSession(session, onExpired = () => {}) {
  current = session;
  expireSession = onExpired;
}
