import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AuthContext, bindSession } from "@/lib/session";
import { authReducer, initialAuthState } from "./auth-reducer";
import { refreshSession, requestGoogleLogin, requestLogin, revokeSession, toSession } from "./session-api";

// Renew a minute early, so that requests never carry an expired token.
const RENEW_BEFORE_MS = 60_000;

export function AuthProvider({ children }) {
  const [state, dispatch] = useReducer(authReducer, initialAuthState);
  const queryClient = useQueryClient();
  const attempt = useRef(0);
  const { session } = state;
  const previousUserId = useRef(null);

  const expire = useCallback((token) => {
    dispatch({ type: "session_expired", token });
  }, []);

  const adopt = useCallback(
    (result) => {
      const next = toSession(result);
      // Bound before rendering so that pages can send requests on mount.
      bindSession(next, expire);
      dispatch({ type: "signed_in", session: next });
      return next;
    },
    [expire],
  );

  const signIn = useCallback(
    async (email, password) => {
      const id = ++attempt.current;
      const result = await requestLogin(email, password);
      // Ignore the answer if the user signed out or tried again meanwhile.
      if (id === attempt.current) adopt(result);
    },
    [adopt],
  );

  const signInWithGoogle = useCallback(
    async (credential) => {
      const id = ++attempt.current;
      const result = await requestGoogleLogin(credential);
      if (id === attempt.current) adopt(result);
    },
    [adopt],
  );

  // After a reload the token is gone, but the refresh cookie may still hold a session.
  useEffect(() => {
    const id = attempt.current;
    refreshSession().then(
      (result) => (id === attempt.current ? adopt(result) : dispatch({ type: "restore_failed" })),
      () => dispatch({ type: "restore_failed" }),
    );
  }, [adopt]);

  // Also used as a click handler: only a { notice } string is read from the argument.
  const signOut = useCallback((options) => {
    attempt.current++;
    // The local sign-out does not wait: the API revokes the cookie in the background.
    revokeSession().catch(() => {});
    const notice = typeof options?.notice === "string" ? options.notice : undefined;
    dispatch({ type: "signed_out", notice });
  }, []);

  const updateUser = useCallback((user) => dispatch({ type: "user_updated", user }), []);

  const renew = useCallback(async () => {
    const id = attempt.current;
    const result = await refreshSession();
    return id === attempt.current ? adopt(result) : null;
  }, [adopt]);

  useEffect(() => {
    if (!session) return undefined;
    // Again here: the cleanup of a replaced session has just cleared the binding.
    bindSession(session, expire, renew);
    const left = session.expiresAt - Date.now();
    const tryRenew = () => {
      renew().catch((error) => {
        if (error.status === 401) expire(session.token);
      });
    };
    const beforeExpiry = setTimeout(tryRenew, Math.max(0, left - RENEW_BEFORE_MS));
    // A slow or temporarily failed refresh should not discard a valid cookie.
    const atExpiry = setTimeout(tryRenew, Math.max(0, left));
    return () => {
      clearTimeout(beforeExpiry);
      clearTimeout(atExpiry);
      bindSession(null);
    };
  }, [session, expire, renew]);

  // Clear private data when an established session ends or changes owners.
  // Resetting refetches active public queries; clearing left them stuck loading.
  const userId = session?.user.id;
  useEffect(() => {
    if (previousUserId.current !== null && previousUserId.current !== userId) {
      void queryClient.resetQueries();
    }
    previousUserId.current = userId;
  }, [userId, queryClient]);

  const value = useMemo(
    () => ({ ...state, signIn, signInWithGoogle, signOut, updateUser }),
    [state, signIn, signInWithGoogle, signOut, updateUser],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}
