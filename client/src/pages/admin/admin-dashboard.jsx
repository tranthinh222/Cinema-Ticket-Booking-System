import { useSession } from "@/lib/session";
import { ArrowRight, Settings2, Sparkles, UserCog, Workflow } from "lucide-react";
import { Link } from "react-router";
import { groupsForRole } from "@/app/admin-navigation";
import { cn } from "@/lib/utils";

const groupStyles = {
	"Thiết lập": { icon: Settings2, accent: "from-sky-500 to-indigo-500" },
	"Vận hành": { icon: Workflow, accent: "from-[#5940b5] to-[#c2185b]" },
	"Hệ thống": { icon: UserCog, accent: "from-slate-500 to-slate-700" },
};
const roleLabels = { admin: "Quản trị viên", manager: "Quản lý rạp", staff: "Nhân viên soát vé" };

export function Component() {
	const user = useSession()?.user;
	const groups = groupsForRole(user?.role);
	const entryCount = groups.reduce((total, { entries }) => total + entries.length, 0);
	return (
		<>
			<title>Tổng quan quản trị | StarReel</title>
			<section className="relative mt-4 overflow-hidden rounded-3xl bg-gradient-to-br from-[#3b2a8a] via-[#5940b5] to-[#a0308c] p-6 text-white shadow-xl shadow-violet-900/20 sm:p-9">
				<div aria-hidden="true" className="pointer-events-none absolute -top-16 -right-10 size-64 rounded-full bg-[#ff9f5a]/35 blur-3xl" />
				<div aria-hidden="true" className="pointer-events-none absolute -bottom-20 left-1/3 size-56 rounded-full bg-[#ff6b9d]/30 blur-3xl" />
				<p className="relative flex w-fit items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-widest ring-1 ring-white/25">
					<Sparkles aria-hidden="true" className="size-3.5" /> {roleLabels[user?.role] ?? "Quản trị"}
				</p>
				<h1 className="relative mt-4 text-3xl font-bold tracking-tight sm:text-4xl">Tổng quan quản trị</h1>
				<p className="relative mt-2 max-w-xl leading-relaxed text-white/85">
					Xin chào{user?.full_name ? `, ${user.full_name}` : ""}. Chọn một mục để mở trang quản trị tương ứng.
				</p>
				<p className="relative mt-5 text-sm text-white/80"><strong className="text-2xl font-bold text-white">{entryCount}</strong> mục trong {groups.length} khu vực</p>
			</section>
			<section aria-labelledby="admin-modules" className="mt-8">
				<h2 id="admin-modules" className="mb-4 text-xl font-semibold">Khu vực quản trị</h2>
				<div className="grid items-start gap-5 lg:grid-cols-2 xl:grid-cols-3">
					{groups.map(({ label, description, entries }) => {
						const style = groupStyles[label] ?? groupStyles["Hệ thống"];
						return (
							<article key={label} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
								<div className={cn("flex items-center gap-3 bg-gradient-to-r px-5 py-4 text-white", style.accent)}>
									<span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-white/20"><style.icon className="size-5" /></span>
									<div>
										<h3 className="text-base font-semibold">{label}</h3>
										<p className="text-xs text-white/85">{entries.length} mục</p>
									</div>
								</div>
								<p className="px-5 pt-4 text-sm leading-relaxed text-muted-foreground">{description}</p>
								<ul className="grid gap-1 p-3">
									{entries.map(({ to, label: entryLabel, icon: Icon, tone }) => (
										<li key={to}>
											<Link
												to={to}
												className="group flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 text-sm font-medium transition-colors hover:bg-violet-50"
											>
												<span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-lg", tone)}><Icon className="size-4" /></span>
												{entryLabel}
												<ArrowRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
											</Link>
										</li>
									))}
								</ul>
							</article>
						);
					})}
				</div>
			</section>
		</>
	);
}
