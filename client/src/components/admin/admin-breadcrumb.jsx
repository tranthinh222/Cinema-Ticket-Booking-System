import { ChevronRight } from "lucide-react";
import { Link, useLocation, useMatches } from "react-router";
import { adminPath, entryForPath } from "@/app/admin-navigation";
import { cn } from "@/lib/utils";

export function AdminBreadcrumb() {
	const crumbs = [
		{ pathname: adminPath, label: "Quản trị" },
		...useMatches().flatMap(({ pathname, handle }) =>
			handle?.breadcrumb ? [{ pathname, label: handle.breadcrumb }] : [],
		),
	];

	const entry = entryForPath(useLocation().pathname);
	return (
		<nav aria-label="Đường dẫn trang" className="text-sm text-muted-foreground">
			<ol className="flex flex-wrap items-center gap-x-2">
				{crumbs.map(({ pathname, label }, index) => (
					<li key={`${pathname}-${label}`} className="flex items-center gap-2">
						{index > 0 && <ChevronRight aria-hidden="true" className="size-3.5" />}
						{index === crumbs.length - 1 ? (
							<span aria-current="page" className="inline-flex items-center gap-2 font-medium text-foreground">
								{entry && <span aria-hidden="true" className={cn("grid size-6 place-items-center rounded-md", entry.tone)}><entry.icon className="size-3.5" /></span>}
								{label}
							</span>
						) : (
							<Link to={pathname} className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">
								{label}
							</Link>
						)}
					</li>
				))}
			</ol>
		</nav>
	);
}
