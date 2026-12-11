import { useSession } from "@/lib/session";
import { NavLink } from "react-router";
import { groupsForRole, adminOverview } from "@/app/admin-navigation";
import { cn } from "@/lib/utils";

function AdminNavLink({ entry, collapsed, end }) {
	const { label, to, icon: Icon } = entry;

	return (
		<NavLink
			to={to}
			end={end}
			title={collapsed ? label : undefined}
			className={({ isActive }) =>
				cn(
					"flex min-h-11 items-center gap-3 rounded-lg border-s-2 px-3 text-sm font-medium",
					collapsed && "md:justify-center md:px-1",
					isActive
						? "border-primary bg-secondary font-semibold text-secondary-foreground"
						: "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
				)
			}
		>
			<Icon aria-hidden="true" className="size-5 shrink-0" />
			<span className={cn(collapsed && "md:sr-only")}>{label}</span>
		</NavLink>
	);
}

export function AdminSidebar({ collapsed, mobileOpen }) {
	const groups = groupsForRole(useSession()?.user.role);
	return (
		<aside
			id="admin-sidebar"
			className={cn(
				"max-h-[65svh] overflow-y-auto overscroll-contain border-b bg-card md:sticky md:top-16 md:block md:max-h-[calc(100svh-4rem)] md:min-h-[calc(100svh-4rem)] md:shrink-0 md:self-start md:border-e md:border-b-0",
				mobileOpen ? "block" : "hidden",
				collapsed ? "md:w-[4.5rem]" : "md:w-60",
			)}
		>
			<nav aria-label="Điều hướng quản trị" className="space-y-4 p-3">
				<AdminNavLink entry={adminOverview} collapsed={collapsed} end />
				{groups.map(({ label, entries }) => (
					<div key={label} className="border-t pt-2">
						<p
							className={cn(
								"px-3 pt-1 pb-2 text-xs font-semibold text-muted-foreground",
								collapsed && "md:sr-only",
							)}
						>
							{label}
						</p>
						<ul className="space-y-0.5">
							{entries.map((entry) => (
								<li key={entry.path}>
									<AdminNavLink entry={entry} collapsed={collapsed} />
								</li>
							))}
						</ul>
					</div>
				))}
			</nav>
		</aside>
	);
}
