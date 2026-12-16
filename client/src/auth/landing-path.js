import { adminAreaRoles, adminPath } from "@/app/admin-navigation";

/**
 * Where to go after signing in: the page that asked for it, or the role's home.
 * `from` is router state set by RequireRole, never a URL parameter, so a crafted
 * link cannot redirect elsewhere.
 */
export function landingPath(user, from) {
  return from ?? (adminAreaRoles.includes(user.role) ? adminPath : "/");
}
