import { ChevronRight } from "lucide-react";
import { Link, useMatches } from "react-router";
import { adminPath } from "@/app/admin-navigation";

export function AdminBreadcrumb() {
	const crumbs = [
		{ pathname: adminPath, label: "Quản trị" },
		...useMatches().flatMap(({ pathname, handle }) =>
			handle?.breadcrumb ? [{ pathname, label: handle.breadcrumb }] : [],
		),
	];

	return (
		<nav aria-label="Đường dẫn trang" className="text-sm text-muted-foreground">
			<ol className="flex flex-wrap items-center gap-x-2">
				{crumbs.map(({ pathname, label }, index) => (
					<li key={`${pathname}-${label}`} className="flex items-center gap-2">
						{index > 0 && <ChevronRight aria-hidden="true" className="size-3.5" />}
						{index === crumbs.length - 1 ? (
							<span aria-current="page" className="font-medium text-foreground">{label}</span>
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
