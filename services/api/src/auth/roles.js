// Roles that can sign in, matching the user_role enum. Guests have no account.
export const ROLES = Object.freeze(['customer', 'staff', 'manager', 'admin']);

export function isRole(value) {
  return ROLES.includes(value);
}
