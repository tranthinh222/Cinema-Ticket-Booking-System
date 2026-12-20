export const guestState = Object.freeze({ session: null, expired: false });

/** Pure state transitions. `session` is `{ user, token, expiresAt }` or null. */
export function authReducer(state, action) {
  switch (action.type) {
    case "signed_in":
      return { session: action.session, expired: false };
    case "signed_out":
      return guestState;
    case "session_expired":
      // A late 401 from an older session must not sign the current user out.
      return state.session && state.session.token === action.token
        ? { session: null, expired: true }
        : state;
    default:
      throw new Error(`Unknown auth action: ${action.type}`);
  }
}
