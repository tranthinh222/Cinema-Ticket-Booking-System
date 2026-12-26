import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Clapperboard, UserRound } from "lucide-react";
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
import { api } from "@/lib/api-client";
import { useAuth } from "@/lib/session";
import { cn } from "@/lib/utils";

const navigationLinks = [
  ["/", "Trang chủ"],
  ["/movies", "Phim"],
  ["/showtimes", "Lịch chiếu"],
  ["/guest-bookings", "Tra cứu vé"],
];

function AccountMenu() {
  const { session, signOut } = useAuth();
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  useEffect(() => {
    if (!session) return;
    const closeOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) menuRef.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [session]);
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
    <details ref={menuRef} className="relative" onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        menuRef.current.open = false;
        window.requestAnimationFrame(() => triggerRef.current?.focus());
      }
    }}>
      <summary ref={triggerRef} aria-label={`Tài khoản của ${name}`} className="flex min-h-11 max-w-48 cursor-pointer list-none items-center gap-2 rounded-lg border bg-card px-4 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <UserRound aria-hidden="true" className="size-4 shrink-0" /><span className="truncate">{name}</span><ChevronDown aria-hidden="true" className="size-4 shrink-0" />
      </summary>
      <div className="absolute right-0 z-50 mt-2 min-w-48 max-w-[calc(100vw-2rem)] rounded-lg border bg-card p-1 text-sm shadow-lg">
        <NavLink to="/profile" onClick={() => { menuRef.current.open = false; }} className="flex min-h-11 items-center rounded-md px-3 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">Hồ sơ cá nhân</NavLink>
        {role === "customer" && <NavLink to="/booking-history" onClick={() => { menuRef.current.open = false; }} className="flex min-h-11 items-center rounded-md px-3 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">Lịch sử đặt vé</NavLink>}
        {adminAreaRoles.includes(role) && <Link to={adminPath} onClick={() => { menuRef.current.open = false; }} className="flex min-h-11 items-center rounded-md px-3 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">Quản trị</Link>}
        <button type="button" onClick={signOut} className="flex min-h-11 w-full cursor-pointer items-center rounded-md px-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">Đăng xuất</button>
      </div>
    </details>
  );
}

export function CustomerLayout() {
  const cinemas = useQuery({ queryKey: ["public", "cinemas"], queryFn: ({ signal }) => api("/cinemas?limit=100", { signal }), staleTime: 5 * 60 * 1000 });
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
          <nav aria-label="Điều hướng chính" className="flex flex-wrap gap-2">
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
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-8 text-sm sm:grid-cols-3 sm:px-8">
          <div><p className="font-semibold">Cinema</p><p className="mt-2 text-muted-foreground">Hẹn nhau ở một bộ phim hay.</p></div>
          <nav aria-label="Liên kết cuối trang"><p className="font-semibold">Khám phá</p><ul className="mt-2"><li><Link className="inline-flex min-h-11 items-center underline-offset-2 hover:underline" to="/movies">Danh sách phim</Link></li><li><Link className="inline-flex min-h-11 items-center underline-offset-2 hover:underline" to="/showtimes">Lịch chiếu và đặt vé</Link></li><li><Link className="inline-flex min-h-11 items-center underline-offset-2 hover:underline" to="/guest-bookings">Tra cứu và hủy vé</Link></li></ul></nav>
          <div><p className="font-semibold">Cụm rạp</p>{cinemas.data?.data?.length ? <><ul className="mt-2 space-y-3">{cinemas.data.data.slice(0, 3).map((cinema) => <li key={cinema.id} className="text-muted-foreground"><span className="block font-medium text-foreground">{cinema.name}</span><span className="block">{cinema.address}, {cinema.city}</span>{cinema.phone && <a className="inline-flex min-h-11 items-center underline underline-offset-2" href={`tel:${cinema.phone}`}>{cinema.phone}</a>}</li>)}</ul><Link className="mt-2 inline-flex min-h-11 items-center underline underline-offset-2" to="/showtimes">Xem tất cả cụm rạp</Link></> : <p className="mt-2 text-muted-foreground">Xem cụm rạp trên trang lịch chiếu.</p>}</div>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
