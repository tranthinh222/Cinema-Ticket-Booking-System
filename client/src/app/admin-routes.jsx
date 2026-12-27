import { LoadingPage } from "@/components/common/loading-page";
import { RouteError } from "@/components/common/route-error";
import {
	adminAreaRoles,
	adminGroups,
	adminOverview,
	adminPath,
} from "./admin-navigation";

const cinemaPages = {
	cinemas: "CinemasPage",
	rooms: "RoomsPage",
	"seat-maps": "SeatMapsPage",
};

const catalogRoutes = {
	"ticket-prices": async () => ({ Component: (await import("@/pages/admin/catalog")).TicketPricesPage }),
	combos: async () => ({ Component: (await import("@/pages/admin/catalog")).CombosPage }),
	genres: () => import("@/pages/admin/genres"),
	movies: () => import("@/pages/admin/movies"),
	showtimes: () => import("@/pages/admin/showtimes"),
	bookings: () => import("@/pages/admin/bookings"),
	attendees: () => import("@/pages/admin/attendees"),
	"check-in": () => import("@/pages/admin/check-in"),
	reports: () => import("@/pages/admin/reports"),
	users: () => import("@/pages/admin/users"),
};

export const adminRoute = {
	path: adminPath,
	lazy: () => import("@/layouts/admin-layout"),
	ErrorBoundary: RouteError,
	HydrateFallback: LoadingPage,
	// RequireRole in the admin layout enforces the roles of every matched route.
	handle: { roles: adminAreaRoles },
	children: [
		{
			index: true,
			lazy: () => import("@/pages/admin/admin-dashboard"),
			handle: { breadcrumb: adminOverview.label, roles: adminAreaRoles },
		},
		...adminGroups.flatMap(({ entries }) =>
			entries.map(({ path, label, roles }) => ({
				path,
				lazy: catalogRoutes[path] ?? (cinemaPages[path]
					? async () => {
							const pages = await import("@/pages/admin/cinema-setup");
							return { Component: pages[cinemaPages[path]] };
						}
					: () => import("@/pages/admin/admin-placeholder")),
				handle: { breadcrumb: label, roles },
			})),
		),
		{
			path: "movies/new",
			lazy: () => import("@/pages/admin/movie-editor-page"),
			handle: { breadcrumb: "Thêm phim", roles: ["admin"] },
		},
		{
			path: "movies/:slug/edit",
			lazy: () => import("@/pages/admin/movie-editor-page"),
			handle: { breadcrumb: "Sửa phim", roles: ["admin"] },
		},
		{
			path: "*",
			lazy: async () => {
				const { AdminNotFound } = await import("@/pages/admin/admin-placeholder");
				return { Component: AdminNotFound };
			},
			handle: { breadcrumb: "Không tìm thấy trang", roles: adminAreaRoles },
		},
	],
};
