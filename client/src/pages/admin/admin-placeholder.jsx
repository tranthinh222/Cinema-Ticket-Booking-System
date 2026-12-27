import { Hammer } from "lucide-react";
import { Link, useMatches } from "react-router";
import { adminPath } from "@/app/admin-navigation";
import { Button } from "@/components/ui/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/components/ui/empty";

export function Component() {
	const { breadcrumb: label } = useMatches().at(-1).handle;

	return (
		<>
			<title>{`${label} | StarReel Quản trị`}</title>
			<h1 className="mt-4 text-3xl font-bold tracking-tight">{label}</h1>
			<Empty className="mt-5 min-h-60 border bg-card">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<Hammer aria-hidden="true" />
					</EmptyMedia>
					<EmptyTitle>Chưa triển khai</EmptyTitle>
					<EmptyDescription>
						Trang giữ chỗ cho module {label}. Nội dung sẽ xuất hiện khi module được tích hợp.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		</>
	);
}

export function AdminNotFound() {
	return (
		<>
			<title>Không tìm thấy trang | StarReel Quản trị</title>
			<h1 className="mt-4 text-3xl font-bold tracking-tight">
				Không tìm thấy trang quản trị
			</h1>
			<p className="mt-2 mb-5 text-muted-foreground">
				Đường dẫn này không tồn tại trong khu vực quản trị.
			</p>
			<Button asChild>
				<Link to={adminPath}>Về tổng quan</Link>
			</Button>
		</>
	);
}
