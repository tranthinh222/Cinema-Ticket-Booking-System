import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronDown, Clapperboard, History, House, LayoutDashboard, LogIn, LogOut, MapPin, Phone, TicketCheck, UserPlus, UserRound } from "lucide-react";
import { BrandMark, BrandName } from "@/components/common/brand-mark";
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
  ["/", "Trang chủ", House],
  ["/movies", "Phim", Clapperboard],
  ["/showtimes", "Lịch chiếu", CalendarDays],
  ["/guest-bookings", "Tra cứu vé", TicketCheck],
];
const menuItem = "flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:text-primary";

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
      <div className="flex gap-1 sm:gap-2">
        <Button asChild variant="ghost" className="px-3 sm:px-4"><Link to="/login"><LogIn aria-hidden="true" className="max-sm:hidden" />Đăng nhập</Link></Button>
        <Button asChild className="px-3 sm:px-4"><Link to="/register"><UserPlus aria-hidden="true" className="max-sm:hidden" />Đăng ký</Link></Button>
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
      <summary ref={triggerRef} aria-label={`Tài khoản của ${name}`} className="flex min-h-11 max-w-52 cursor-pointer list-none items-center gap-2 rounded-full border bg-card py-1 pr-3 pl-1 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full text-[#2a0a1c] [background-image:var(--brand-gradient)]"><UserRound className="size-4" /></span><span className="truncate">{name}</span><ChevronDown aria-hidden="true" className="size-4 shrink-0" />
      </summary>
      <div className="absolute right-0 z-50 mt-2 min-w-52 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-1.5 text-sm shadow-xl shadow-black/40">
        <NavLink to="/profile" onClick={() => { menuRef.current.open = false; }} className={menuItem}><UserRound aria-hidden="true" />Hồ sơ cá nhân</NavLink>
        {role === "customer" && <NavLink to="/booking-history" onClick={() => { menuRef.current.open = false; }} className={menuItem}><History aria-hidden="true" />Lịch sử đặt vé</NavLink>}
        {adminAreaRoles.includes(role) && <Link to={adminPath} onClick={() => { menuRef.current.open = false; }} className={menuItem}><LayoutDashboard aria-hidden="true" />Quản trị</Link>}
        <button type="button" onClick={signOut} className={cn(menuItem, "cursor-pointer border-t")}><LogOut aria-hidden="true" />Đăng xuất</button>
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
    <div className="dark theme-cinema relative isolate flex min-h-svh flex-col bg-background text-foreground">
      {/* Soft projector light from the top of the page. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[36rem] bg-[radial-gradient(70%_55%_at_50%_0%,rgb(140_110_255/0.32),transparent_75%)]" />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded-md focus:bg-background focus:p-4 focus:text-foreground"
      >
        Đến nội dung chính
      </a>
      {/* Phones: logo and account on one row, the menu as a swipeable row below. */}
      <header className="z-40 border-b bg-background/85 backdrop-blur-md md:sticky md:top-0">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 sm:px-8 md:py-4">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center gap-2 text-xl font-bold tracking-tight"
            aria-label="StarReel — Trang chủ"
          >
            <BrandMark className="size-8" />
            <BrandName className="max-[359px]:sr-only" />
          </Link>
          <div className="ml-auto md:order-last"><AccountMenu /></div>
          <nav aria-label="Điều hướng chính" className="-mx-5 flex w-[calc(100%+2.5rem)] gap-1 overflow-x-auto px-5 [scrollbar-width:none] sm:-mx-8 sm:w-[calc(100%+4rem)] sm:px-8 md:mx-0 md:w-auto md:flex-1 md:justify-center md:gap-2 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden">
            {navigationLinks.map(([to, label, Icon]) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className={({ isActive }) =>
                  cn(
                    "relative inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition-colors sm:px-4 [&_svg]:size-4",
                    isActive
                      ? "bg-white/10 text-foreground ring-1 ring-white/15 after:absolute after:inset-x-4 after:-bottom-px after:h-0.5 after:rounded-full after:[background-image:var(--brand-gradient)] [&_svg]:text-[#ff9f5a]"
                      : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
                  )
                }
              >
                <Icon aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </nav>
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
      <footer className="border-t bg-black/15">
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-8 text-sm sm:grid-cols-3 sm:px-8">
          <div><p className="flex items-center gap-2 text-lg font-bold"><BrandMark className="size-7" /><BrandName /></p><p className="mt-2 max-w-xs text-muted-foreground">Đặt vé xem phim trực tuyến: chọn suất, chọn ghế, thanh toán và nhận vé điện tử qua email.</p></div>
          <nav aria-label="Liên kết cuối trang"><p className="flex items-center gap-2 font-semibold"><Clapperboard aria-hidden="true" className="size-4 text-primary" />Khám phá</p><ul className="mt-2"><li><Link className="inline-flex min-h-11 items-center underline-offset-2 hover:underline" to="/movies">Danh sách phim</Link></li><li><Link className="inline-flex min-h-11 items-center underline-offset-2 hover:underline" to="/showtimes">Lịch chiếu và đặt vé</Link></li><li><Link className="inline-flex min-h-11 items-center underline-offset-2 hover:underline" to="/guest-bookings">Tra cứu và hủy vé</Link></li></ul></nav>
          <div><p className="flex items-center gap-2 font-semibold"><MapPin aria-hidden="true" className="size-4 text-primary" />Cụm rạp</p>{cinemas.data?.data?.length ? <><ul className="mt-2 space-y-3">{cinemas.data.data.slice(0, 3).map((cinema) => <li key={cinema.id} className="text-muted-foreground"><span className="block font-medium text-foreground">{cinema.name}</span><span className="block">{cinema.address}, {cinema.city}</span>{cinema.phone && <a className="inline-flex min-h-11 items-center gap-1.5 underline underline-offset-2" href={`tel:${cinema.phone}`}><Phone aria-hidden="true" className="size-3.5" />{cinema.phone}</a>}</li>)}</ul><Link className="mt-2 inline-flex min-h-11 items-center underline underline-offset-2" to="/showtimes">Xem tất cả cụm rạp</Link></> : <p className="mt-2 text-muted-foreground">Xem cụm rạp trên trang lịch chiếu.</p>}</div>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
