import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { AuthContext, bindSession } from "@/lib/session";
import { authReducer, guestState } from "./auth-reducer";

export function AuthProvider({ children }) {
  const [state, dispatch] = useReducer(authReducer, guestState);
  const queryClient = useQueryClient();
  const attempt = useRef(0);
  const { session } = state;

  const expire = useCallback((token) => {
    dispatch({ type: "session_expired", token });
  }, []);

  const signIn = useCallback(
    async (email, password) => {
      const id = ++attempt.current;
      const result = await api("/auth/login", {
        method: "POST",
        body: { email, password },
      });
      // Ignore the answer if the user signed out or tried again meanwhile.
      if (id !== attempt.current) return;
      const next = {
        user: result.user,
        token: result.access_token,
        expiresAt: Date.now() + result.expires_in * 1000,
      };
      // Bound before rendering so that pages can send requests on mount.
      bindSession(next, expire);
      dispatch({ type: "signed_in", session: next });
    },
    [expire],
  );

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
