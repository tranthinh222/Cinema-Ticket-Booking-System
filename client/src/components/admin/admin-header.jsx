import {
	ExternalLink,
	LogOut,
	Menu,
	PanelLeftClose,
	PanelLeftOpen,
	X,
} from "lucide-react";
import { Link } from "react-router";
import { adminPath } from "@/app/admin-navigation";
import { Button } from "@/components/ui/button";
import { BrandMark, BrandName } from "@/components/common/brand-mark";

export function AdminHeader({
	collapsed,
	mobileOpen,
	mobileToggleRef,
	onToggleSidebar,
	onToggleMobile,
	onSignOut,
}) {
	const desktopLabel = collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên";
	const mobileLabel = mobileOpen ? "Đóng menu quản trị" : "Mở menu quản trị";
	const DesktopIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
	const MobileIcon = mobileOpen ? X : Menu;

	return (
		<header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 bg-white/85 px-3 shadow-[0_1px_0_rgb(0_0_0/0.06)] backdrop-blur after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-gradient-to-r after:from-[#5940b5] after:via-[#ff6b9d] after:to-[#ff9f5a] sm:px-5">
			<div className="flex min-w-0 items-center gap-2 sm:gap-3">
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="md:hidden"
					ref={mobileToggleRef}
					aria-label={mobileLabel}
					aria-controls="admin-sidebar"
					aria-expanded={mobileOpen}
					onClick={onToggleMobile}
				>
					<MobileIcon aria-hidden="true" className="size-5" />
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="hidden md:inline-flex"
					aria-label={desktopLabel}
					title={desktopLabel}
					aria-controls="admin-sidebar"
					aria-expanded={!collapsed}
					onClick={onToggleSidebar}
				>
					<DesktopIcon aria-hidden="true" className="size-5" />
				</Button>
				<Link
					to={adminPath}
					className="inline-flex min-h-11 items-center gap-2 font-bold tracking-tight"
				>
					<BrandMark className="size-7" />
					<BrandName />
					<span className="hidden text-sm font-medium text-muted-foreground sm:inline">
						Quản trị
					</span>
				</Link>
			</div>
			<div className="flex items-center gap-1 sm:gap-2">
				<Button asChild variant="outline">
					<Link to="/">
						<ExternalLink aria-hidden="true" />
						<span className="hidden sm:inline">Trang khách</span>
						<span className="sr-only sm:hidden">Trang khách</span>
					</Link>
				</Button>
				<Button type="button" variant="ghost" onClick={onSignOut} aria-label="Đăng xuất" title="Đăng xuất"><LogOut aria-hidden="true" /><span className="hidden sm:inline">Đăng xuất</span></Button>
			</div>
		</header>
	);
}
