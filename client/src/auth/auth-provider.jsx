import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AuthContext, bindSession } from "@/lib/session";
import { authReducer, initialAuthState } from "./auth-reducer";
import { refreshSession, requestLogin, toSession } from "./session-api";

export function AuthProvider({ children }) {
  const [state, dispatch] = useReducer(authReducer, initialAuthState);
  const queryClient = useQueryClient();
  const attempt = useRef(0);
  const { session } = state;

  const expire = useCallback((token) => {
    dispatch({ type: "session_expired", token });
  }, []);

  const adopt = useCallback(
    (result) => {
      const next = toSession(result);
      // Bound before rendering so that pages can send requests on mount.
      bindSession(next, expire);
      dispatch({ type: "signed_in", session: next });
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

  // After a reload the token is gone, but the refresh cookie may still hold a session.
  useEffect(() => {
    const id = attempt.current;
    refreshSession().then(
      (result) => (id === attempt.current ? adopt(result) : dispatch({ type: "restore_failed" })),
      () => dispatch({ type: "restore_failed" }),
    );
  }, [adopt]);

  const signOut = useCallback(() => {
    attempt.current++;
    dispatch({ type: "signed_out" });
  }, []);

  useEffect(() => {
    if (!session) return undefined;
    // Again here: the cleanup of a replaced session has just cleared the binding.
    bindSession(session, expire);
    const timer = setTimeout(
      () => expire(session.token),
      Math.max(0, session.expiresAt - Date.now()),
    );
    return () => {
      clearTimeout(timer);
      // The session ended or changed: drop its token and its private cached data.
      bindSession(null);
      queryClient.clear();
    };
  }, [session, expire, queryClient]);

  const value = useMemo(
    () => ({ ...state, signIn, signOut }),
    [state, signIn, signOut],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}
