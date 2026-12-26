import { useSession } from "@/lib/session";
import { NavLink } from "react-router";
import { groupsForRole, adminOverview } from "@/app/admin-navigation";
import { cn } from "@/lib/utils";

function AdminNavLink({ entry, collapsed, end }) {
	const { label, to, icon: Icon, tone } = entry;

	return (
		<NavLink
			to={to}
			end={end}
			title={collapsed ? label : undefined}
			className={({ isActive }) =>
				cn(
					"group/nav flex min-h-11 items-center gap-3 rounded-xl px-2 text-sm font-medium transition-colors",
					collapsed && "md:justify-center md:px-1",
					isActive
						? "active bg-gradient-to-r from-[#5940b5] to-[#9b3fbf] font-semibold text-white shadow-md shadow-violet-500/25"
						: "text-slate-600 hover:bg-violet-50 hover:text-slate-900",
				)
			}
		>
			<span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-lg transition-colors group-[.active]/nav:bg-white/20 group-[.active]/nav:text-white", tone)}>
				<Icon className="size-[1.1rem]" />
			</span>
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
				"max-h-[65svh] overflow-y-auto overscroll-contain border-b bg-white/80 backdrop-blur md:sticky md:top-16 md:block md:max-h-[calc(100svh-4rem)] md:min-h-[calc(100svh-4rem)] md:shrink-0 md:self-start md:border-e md:border-b-0",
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
								"px-3 pt-1 pb-2 text-[0.7rem] font-bold uppercase tracking-wider text-slate-500",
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
