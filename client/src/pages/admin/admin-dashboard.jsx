import { useSession } from "@/lib/session";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { groupsForRole } from "@/app/admin-navigation";

export function Component() {
	const groups = groupsForRole(useSession()?.user.role);
	return (
		<>
			<title>Tổng quan quản trị | StarReel</title>
			<section className="mt-4 rounded-2xl border bg-secondary p-5 text-secondary-foreground sm:p-8">
				<h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Tổng quan quản trị</h1>
				<p className="mt-2 max-w-xl leading-relaxed">
					Chọn một mục để mở trang quản trị tương ứng.
				</p>
			</section>
			<section aria-labelledby="admin-modules" className="mt-7">
				<h2 id="admin-modules" className="mb-3 text-xl font-semibold">Khu vực quản trị</h2>
				<div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
					{groups.map(({ label, description, entries }) => (
						<article key={label} className="rounded-xl border bg-card p-4 sm:p-5">
							<h3 className="text-base font-semibold">{label}</h3>
							<p className="mt-1 mb-3 text-sm leading-relaxed text-muted-foreground">
								{description}
							</p>
							<ul className="divide-y">
								{entries.map(({ to, label: entryLabel, icon: Icon }) => (
									<li key={to}>
										<Link
											to={to}
											className="flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium hover:text-primary hover:underline"
										>
											<Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
											{entryLabel}
											<ArrowRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-muted-foreground" />
										</Link>
									</li>
								))}
							</ul>
						</article>
					))}
				</div>
			</section>
		</>
	);
}
