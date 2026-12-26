import { Link, Navigate, useLocation, useMatches } from "react-router";
import { LoadingPage } from "@/components/common/loading-page";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/session";
import { landingPath } from "./landing-path";

/**
 * Shows its children only to the roles in `handle.roles` of every matched route.
 * This is for navigation only: the API checks every request again.
 */
export function RequireRole({ children, deniedElement: DeniedElement = "main" }) {
  const { session, restoring, signOut } = useAuth();
  const matches = useMatches();
  const { pathname, search, hash } = useLocation();

  if (restoring) return <LoadingPage />;
  if (!session) {
    return <Navigate to="/login" replace state={{ from: `${pathname}${search}${hash}` }} />;
  }
  const { user } = session;
  const allowed = matches.every(({ handle }) => !handle?.roles || handle.roles.includes(user.role));
  if (allowed) return children;

  return (
    <DeniedElement className="mx-auto flex max-w-xl flex-col items-start gap-4 px-5 py-16">
      <title>Không có quyền truy cập | StarReel</title>
      <h1 className="text-2xl font-bold">Bạn không có quyền truy cập trang này</h1>
      <p className="text-muted-foreground">
        Tài khoản {user.email} không được phép mở trang này.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link to={landingPath(user)}>Quay về trang chính</Link>
        </Button>
        <Button variant="outline" onClick={signOut}>Đăng xuất</Button>
      </div>
    </DeniedElement>
  );
}
