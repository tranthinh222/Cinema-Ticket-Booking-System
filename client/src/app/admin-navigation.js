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
};

export const adminGroups = [
	{
		label: "Thiết lập",
		description: "Thiết lập cụm rạp, phòng chiếu, ghế và danh mục bán vé.",
		entries: [
			{ path: "cinemas", label: "Cụm rạp", icon: Building2 },
			{ path: "rooms", label: "Phòng chiếu", icon: Monitor },
			{ path: "seat-maps", label: "Sơ đồ ghế", icon: Armchair },
			{ path: "genres", label: "Thể loại", icon: List },
			{ path: "movies", label: "Phim", icon: Film },
			{ path: "ticket-prices", label: "Bảng giá vé", icon: Tags },
			{ path: "combos", label: "Combo", icon: Popcorn },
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
				roles: managers,
			},
			{
				path: "bookings",
				label: "Quản lý đặt chỗ",
				icon: Ticket,
				roles: managers,
			},
			{ path: "attendees", label: "Danh sách khán giả", icon: UsersRound },
			{ path: "check-in", label: "Soát vé", icon: ClipboardCheck },
			{ path: "reports", label: "Báo cáo", icon: ChartColumn, roles: managers },
		],
		roles: adminAreaRoles,
	},
	{
		label: "Hệ thống",
		description: "Quản lý tài khoản người dùng.",
		entries: [{ path: "users", label: "Người dùng", icon: Users }],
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

export function groupsForRole(role) {
	return adminGroups.map(group => ({
		...group, entries: group.entries.filter(entry => entry.roles.includes(role)),
	})).filter(group => group.entries.length);
}
