import { useEffect, useRef } from "react";
import { Clapperboard } from "lucide-react";
import {
  Link,
  NavLink,
  Outlet,
  ScrollRestoration,
  useLocation,
  useNavigation,
} from "react-router";
import { adminAreaRoles, adminPath } from "@/app/admin-navigation";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/session";
import { cn } from "@/lib/utils";

const navigationLinks = [
  ["/", "Trang chủ"],
  ["/movies", "Phim"],
  ["/guest-bookings", "Tra cứu vé"],
];

function AccountMenu() {
  const { session, signOut } = useAuth();
  if (!session) {
    return (
      <div className="flex gap-2">
        <Button asChild variant="ghost"><Link to="/login">Đăng nhập</Link></Button>
        <Button asChild><Link to="/register">Đăng ký</Link></Button>
      </div>
    );
  }
  const { full_name: name, role } = session.user;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="max-w-40 truncate text-sm font-medium" title={name}>{name}</span>
      {role === "customer" && <Button asChild variant="ghost"><NavLink to="/booking-history">Lịch sử đặt vé</NavLink></Button>}
      {adminAreaRoles.includes(role) && <Button asChild variant="ghost"><Link to={adminPath}>Quản trị</Link></Button>}
      <Button variant="outline" onClick={signOut}>Đăng xuất</Button>
    </div>
  );
}

export function CustomerLayout() {
  const navigation = useNavigation();
  const location = useLocation();
  const mainRef = useRef(null);
  const previousPath = useRef(location.pathname);
  const pending = navigation.state !== "idle";

  useEffect(() => {
    if (previousPath.current !== location.pathname) {
      mainRef.current?.focus();
      previousPath.current = location.pathname;
    }
  }, [location.pathname]);

  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded-md focus:bg-background focus:p-4 focus:text-foreground"
      >
        Đến nội dung chính
      </a>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center gap-2 text-xl font-bold tracking-tight"
            aria-label="Cinema — Trang chủ"
          >
            <Clapperboard
              aria-hidden="true"
              className="size-7 text-primary"
            />
            Cinema
          </Link>
          <nav aria-label="Điều hướng chính" className="flex gap-2">
            {navigationLinks.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className={({ isActive }) =>
                  cn(
                    "inline-flex min-h-11 items-center rounded-lg border-b-2 px-3 text-sm font-semibold transition-colors sm:px-4",
                    isActive
                      ? "border-primary bg-secondary text-secondary-foreground"
                      : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                  )
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <AccountMenu />
        </div>
      </header>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="mx-auto h-8 w-full max-w-6xl px-5 pt-2 text-sm text-muted-foreground sm:px-8"
      >
        {pending ? "Đang tải trang…" : ""}
      </div>
      <main
        ref={mainRef}
        id="main-content"
        tabIndex={-1}
        aria-busy={pending}
        className="mx-auto w-full max-w-6xl flex-1 px-5 pt-6 pb-14 focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-ring sm:px-8 sm:pt-10"
      >
        <Outlet />
      </main>
      <footer className="border-t bg-card">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-6 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p className="font-semibold">Cinema</p>
          <p className="text-muted-foreground">
            Hẹn nhau ở một bộ phim hay.
          </p>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
