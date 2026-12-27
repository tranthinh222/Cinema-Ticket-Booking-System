import { createContext, useContext } from "react";
import { api, ApiError } from "./api-client";

export const AuthContext = createContext(null);

/** `{ session, expired, restoring, signIn, signInWithGoogle, signOut, updateUser }` from the nearest AuthProvider. */
export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside AuthProvider");
  return auth;
}

export function useSession() {
  return useAuth().session;
}

// Lets request helpers outside React read the token. AuthProvider is the only
// writer; the token stays in memory and is never put in browser storage.
let current = null;
let expireSession = () => {};

export function bindSession(session, onExpired = () => {}) {
  current = session;
  expireSession = onExpired;
}

export async function sessionRequest(path, options) {
  const session = current;
  const onExpired = expireSession;
  if (!session) throw new ApiError(401, {});
  try {
    return await api(path, { ...options, token: session.token });
  } catch (error) {
    if (error.status === 401) onExpired(session.token);
    throw error;
  }
}

export async function adminRequest(path, options) {
  if (current?.user.role !== "admin") throw new ApiError(403, {});
  return sessionRequest(path, options);
}
