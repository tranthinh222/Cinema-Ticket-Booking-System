import { CustomerLayout } from "@/layouts/customer-layout";
import { RouteError } from "@/components/common/route-error";
import { LoadingPage } from "@/components/common/loading-page";
import { adminRoute } from "./admin-routes";

export const routes = [
  {
    path: "/",
    Component: CustomerLayout,
    ErrorBoundary: RouteError,
    HydrateFallback: LoadingPage,
    children: [
      { index: true, lazy: () => import("@/pages/home") },
      { path: "movies", lazy: () => import("@/pages/movies") },
      { path: "showtimes", lazy: () => import("@/pages/showtimes") },
      { path: "showtimes/:id/seats", lazy: () => import("@/pages/seat-selection") },
      { path: "guest-bookings", lazy: () => import("@/pages/guest-bookings") },
      { path: "tra-cuu-ve", lazy: () => import("@/pages/guest-bookings") },
      { path: "profile", lazy: () => import("@/pages/profile") },
      { path: "booking-history", handle: { roles: ["customer"] }, lazy: () => import("@/pages/booking-history") },
      {
        path: "movies/:slug",
        lazy: () => import("@/pages/movie-detail"),
      },
      { path: "login", lazy: () => import("@/pages/auth/login") },
      { path: "register", lazy: () => import("@/pages/auth/register") },
      { path: "verify-email", lazy: () => import("@/pages/auth/verify-email") },
      { path: "forgot-password", lazy: () => import("@/pages/auth/forgot-password") },
      { path: "reset-password", lazy: () => import("@/pages/auth/reset-password") },
      {
        path: "booking",
        lazy: () => import("@/pages/booking"),
      },
      {
        path: "booking/result",
        lazy: () => import("@/pages/booking-result"),
      },
      {
        path: "booking/:showtimeId",
        lazy: () => import("@/pages/booking"),
      },
      { path: "*", lazy: () => import("@/pages/not-found") },
    ],
  },
  adminRoute,
];
