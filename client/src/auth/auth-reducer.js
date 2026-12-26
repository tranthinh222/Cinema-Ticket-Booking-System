export const guestState = Object.freeze({ session: null, expired: false, restoring: false });
// At start-up the refresh cookie may still hold a session: wait before redirecting.
export const initialAuthState = Object.freeze({ ...guestState, restoring: true });

/**
 * Pure state transitions. `session` is `{ user, token, expiresAt }` or null;
 * `restoring` is true until the start-up refresh has answered.
 */
export function authReducer(state, action) {
  switch (action.type) {
    case "signed_in":
      // The same answer adopted twice (StrictMode) keeps the current state.
      if (state.session?.token === action.session.token) return state;
      return { session: action.session, expired: false, restoring: false };
    case "user_updated":
      // Profile edits keep the same token: only the displayed user changes.
      return state.session ? { ...state, session: { ...state.session, user: action.user } } : state;
    case "restore_failed":
      return state.restoring ? { ...state, restoring: false } : state;
    case "signed_out":
      // A notice explains a sign-out the user did not ask for, e.g. after a password change.
      return action.notice ? { ...guestState, notice: action.notice } : guestState;
    case "session_expired":
      // A late 401 from an older session must not sign the current user out.
      return state.session && state.session.token === action.token
        ? { session: null, expired: true, restoring: false }
        : state;
    default:
      throw new Error(`Unknown auth action: ${action.type}`);
  }
}
