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
	movies: () => import("@/pages/admin/movies"),
	bookings: () => import("@/pages/admin/bookings"),
};

export const adminRoute = {
	path: adminPath,
	lazy: () => import("@/layouts/admin-layout"),
	ErrorBoundary: RouteError,
	HydrateFallback: LoadingPage,
	// Roles describe the intended access for integration with the shared auth module.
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
			path: "*",
			lazy: async () => {
				const { AdminNotFound } = await import("@/pages/admin/admin-placeholder");
				return { Component: AdminNotFound };
			},
			handle: { breadcrumb: "Không tìm thấy trang", roles: adminAreaRoles },
		},
	],
};
