import {
	Armchair,
	Building2,
	CalendarDays,
	ChartColumn,
	ClipboardCheck,
	Film,
	LayoutDashboard,
	List,
	Monitor,
	Popcorn,
	Tags,
	Ticket,
	Users,
	UsersRound,
} from "lucide-react";

export const adminPath = "/admin";

const administrators = ["admin"];
const managers = ["admin", "manager"];
export const adminAreaRoles = ["admin", "manager", "staff"];

export const adminOverview = {
	label: "Tổng quan",
	to: adminPath,
	icon: LayoutDashboard,
	tone: "bg-violet-100 text-violet-700",
};

export const adminGroups = [
	{
		label: "Thiết lập",
		description: "Thiết lập cụm rạp, phòng chiếu, ghế và danh mục bán vé.",
		entries: [
			{ path: "cinemas", label: "Cụm rạp", icon: Building2, tone: "bg-sky-100 text-sky-700" },
			{ path: "rooms", label: "Phòng chiếu", icon: Monitor, tone: "bg-indigo-100 text-indigo-700" },
			{ path: "seat-maps", label: "Sơ đồ ghế", icon: Armchair, tone: "bg-fuchsia-100 text-fuchsia-700" },
			{ path: "genres", label: "Thể loại", icon: List, tone: "bg-teal-100 text-teal-700" },
			{ path: "movies", label: "Phim", icon: Film, tone: "bg-rose-100 text-rose-700" },
			{ path: "ticket-prices", label: "Bảng giá vé", icon: Tags, tone: "bg-amber-100 text-amber-800" },
			{ path: "combos", label: "Combo", icon: Popcorn, tone: "bg-orange-100 text-orange-700" },
		],
		roles: administrators,
	},
	{
		label: "Vận hành",
		description: "Theo dõi suất chiếu, đặt chỗ, soát vé và báo cáo.",
		entries: [
			{
				path: "showtimes",
				label: "Suất chiếu",
				icon: CalendarDays,
				tone: "bg-violet-100 text-violet-700",
				roles: managers,
			},
			{
				path: "bookings",
				label: "Quản lý đặt chỗ",
				icon: Ticket,
				tone: "bg-pink-100 text-pink-700",
				roles: managers,
			},
			{ path: "attendees", label: "Danh sách khán giả", icon: UsersRound, tone: "bg-cyan-100 text-cyan-800" },
			{ path: "check-in", label: "Soát vé", icon: ClipboardCheck, tone: "bg-emerald-100 text-emerald-700" },
			{ path: "reports", label: "Báo cáo", icon: ChartColumn, tone: "bg-blue-100 text-blue-700", roles: managers },
		],
		roles: adminAreaRoles,
	},
	{
		label: "Hệ thống",
		description: "Quản lý tài khoản người dùng.",
		entries: [{ path: "users", label: "Người dùng", icon: Users, tone: "bg-slate-200 text-slate-700" }],
		roles: administrators,
	},
].map(({ label, description, entries, roles }) => ({
	label,
	description,
	entries: entries.map((entry) => ({
		roles,
		...entry,
		to: `${adminPath}/${entry.path}`,
	})),
}));

// The navigation entry a page belongs to, for its icon and colour.
export function entryForPath(pathname) {
	return adminGroups.flatMap(({ entries }) => entries)
		.find(({ to }) => pathname === to || pathname.startsWith(`${to}/`));
}

export function groupsForRole(role) {
	return adminGroups.map(group => ({
		...group, entries: group.entries.filter(entry => entry.roles.includes(role)),
	})).filter(group => group.entries.length);
}
