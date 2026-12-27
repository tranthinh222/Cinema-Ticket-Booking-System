import { RequireRole } from "@/auth/require-role";
import { useAuth } from "@/lib/session";
import { useEffect, useRef, useState } from "react";
import {
	Outlet,
	ScrollRestoration,
	useLocation,
	useNavigation,
} from "react-router";
import { AdminBreadcrumb } from "@/components/admin/admin-breadcrumb";
import { AdminHeader } from "@/components/admin/admin-header";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { AdminToaster } from "@/components/ui/admin-toaster";

function AdminLayout() {
	const { signOut } = useAuth();
	const [collapsed, setCollapsed] = useState(false);
	const [mobileMenuLocation, setMobileMenuLocation] = useState(null);
	const location = useLocation();
	const navigation = useNavigation();
	const pending = navigation.state !== "idle";
	const mobileOpen = mobileMenuLocation === location;
	const mobileToggleRef = useRef(null);
	const mainRef = useRef(null);
	const previousLocation = useRef(location);

	useEffect(() => {
		if (previousLocation.current !== location) {
			mainRef.current?.focus();
			previousLocation.current = location;
		}
	}, [location]);

	function handleEscape(event) {
		if (
			event.key === "Escape" &&
			mobileOpen &&
			mobileToggleRef.current?.offsetWidth
		) {
			setMobileMenuLocation(null);
			mobileToggleRef.current.focus();
		}
	}

	return (
		<div className="theme-admin relative isolate min-h-svh bg-[#f6f4fc]" onKeyDown={handleEscape}>
			{/* Soft colour wash behind the admin pages. */}
			<div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(45%_35%_at_85%_0%,rgb(255_159_90/0.14),transparent),radial-gradient(40%_40%_at_20%_10%,rgb(139_92_246/0.14),transparent)]" />
			<a
				href="#admin-main"
				className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-30 focus:rounded-md focus:bg-card focus:p-3"
			>
				Đến nội dung chính
			</a>
			<AdminHeader
				collapsed={collapsed}
				mobileOpen={mobileOpen}
				mobileToggleRef={mobileToggleRef}
				onSignOut={signOut}
				onToggleSidebar={() => setCollapsed((current) => !current)}
				onToggleMobile={() => setMobileMenuLocation(mobileOpen ? null : location)}
			/>
			<div className="md:flex">
				<AdminSidebar collapsed={collapsed} mobileOpen={mobileOpen} />
				<main
					id="admin-main"
					ref={mainRef}
					tabIndex={-1}
					aria-busy={pending}
					className="min-w-0 flex-1 px-4 pt-3 pb-12 focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-ring sm:px-6 lg:px-8"
				>
					<div className="mx-auto max-w-6xl">
						<AdminBreadcrumb />
						<Outlet />
					</div>
				</main>
			</div>
			<ScrollRestoration />
			<AdminToaster />
		</div>
	);
}

export function Component() { return <RequireRole><AdminLayout /></RequireRole>; }
