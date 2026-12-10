import { useQuery } from "@tanstack/react-query";
import { Armchair, ArrowRight, Building2, LockKeyhole, MapPin, Monitor, Plus } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { SeatEditor } from "./seat-editor";

const fieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring";
const lockNote = "cinema-write-access";

async function readList(path, signal) {
	const records = [];
	let totalPages;
	for (let page = 1; totalPages === undefined || page <= totalPages; page++) {
		const result = await api(`${path}?page=${page}&limit=100`, { signal });
		records.push(...result.data);
		totalPages = result.pagination.totalPages;
	}
	return records;
}

function useCinemaList(path) {
	return useQuery({
		queryKey: ["cinema-setup", path],
		queryFn: ({ signal }) => readList(path, signal),
		enabled: Boolean(path),
	});
}

function adminLink(page, cinemaId, roomId) {
	const params = new URLSearchParams({ cinemaId });
	if (roomId !== undefined) params.set("roomId", roomId);
	return `/admin/${page}?${params}`;
}

function PageHeading({ title, description, action }) {
	return (
		<header className="flex flex-wrap items-start justify-between gap-4">
			<div>
				<title>{`${title} | Quản trị Cinema`}</title>
				<h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
				{description && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>}
			</div>
			{action && (
				<Button type="button" disabled aria-describedby={lockNote} variant="outline">
					<Plus aria-hidden="true" /> {action}
				</Button>
			)}
		</header>
	);
}

function WriteNotice() {
	return (
		<div id={lockNote} className="flex items-start gap-3 rounded-xl border bg-muted/70 px-4 py-3 text-sm">
			<LockKeyhole aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
			<p><strong>Chỉ đọc.</strong> Lưu và xóa đang chờ tích hợp quyền quản trị.</p>
		</div>
	);
}

function LoadState({ query, resource, empty }) {
	if (query.isPending) {
		return <p role="status" className="rounded-xl border bg-card p-5 text-sm">Đang tải {resource}…</p>;
	}
	if (query.isError) {
		return (
			<div className="space-y-3 rounded-xl border bg-card p-5">
				<p role="alert">Không thể tải {resource}. Kiểm tra kết nối API rồi thử lại.</p>
				<Button type="button" variant="outline" onClick={() => query.refetch()}>Thử lại</Button>
			</div>
		);
	}
	return empty && <p className="rounded-xl border bg-card p-5 text-sm">{empty}</p>;
}

function ActiveStatus({ active }) {
	return (
		<span className={`w-fit rounded-full px-2.5 py-1 text-xs font-medium ${active ? "bg-secondary text-secondary-foreground" : "bg-muted text-muted-foreground"}`}>
			{active ? "Đang hoạt động" : "Ngừng hoạt động"}
		</span>
	);
}

function CardActions({ href, label, name }) {
	return (
		<div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3">
			<Button asChild variant="link" className="-ml-2 px-2">
				<Link to={href} aria-label={`${label} – ${name}`}>{label} <ArrowRight aria-hidden="true" /></Link>
			</Button>
			<Button type="button" disabled variant="ghost" aria-label={`Xóa ${name}`} aria-describedby={lockNote}>
				Xóa
			</Button>
		</div>
	);
}

export function CinemasPage() {
	const cinemas = useCinemaList("/cinemas");
	return (
		<div className="mt-3 space-y-3">
			<PageHeading title="Cụm rạp" description="Chọn cụm rạp để xem các phòng chiếu trực thuộc." action="Thêm cụm rạp" />
			<WriteNotice />
			<LoadState query={cinemas} resource="cụm rạp" empty={!cinemas.data?.length && "Chưa có cụm rạp."} />
			{cinemas.isSuccess && (
				<div className="grid gap-4 lg:grid-cols-2">
					{cinemas.data.map((cinema) => (
						<article key={cinema.id} className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-5">
							<div className="flex flex-wrap items-start justify-between gap-3">
								<div className="flex min-w-0 items-center gap-3">
									<span className="rounded-xl bg-secondary p-2.5 text-secondary-foreground"><Building2 aria-hidden="true" className="size-5" /></span>
									<h2 className="min-w-0 text-lg font-semibold break-words">{cinema.name}</h2>
								</div>
								<ActiveStatus active={cinema.is_active} />
							</div>
							<dl className="space-y-1 break-words text-sm text-muted-foreground">
								<div className="flex items-start gap-2"><dt className="sr-only">Địa chỉ</dt><MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" /><dd>{cinema.address}, {cinema.city}</dd></div>
								{cinema.phone && <div><dt className="inline">Điện thoại </dt><dd className="inline">{cinema.phone}</dd></div>}
							</dl>
							<CardActions href={adminLink("rooms", cinema.id)} label="Xem phòng chiếu" name={cinema.name} />
						</article>
					))}
				</div>
			)}
		</div>
	);
}

function Selection({ label, value, options, onChange }) {
	return (
		<label className="block min-w-0 space-y-1.5 text-sm font-medium">
			<span>{label}</span>
			<select className={fieldClass} value={value ?? ""} onChange={(event) => onChange(event.target.value)}>
				{!value && <option value="" disabled>Chọn {label.toLowerCase()}</option>}
				{options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
			</select>
		</label>
	);
}

function selectedRecord(records, id) {
	return id === null ? records[0] : records.find((item) => String(item.id) === id);
}

function RoomsWorkspace({ seats = false }) {
	const [params, setParams] = useSearchParams();
	const cinemas = useCinemaList("/cinemas");
	const cinema = selectedRecord(cinemas.data ?? [], params.get("cinemaId"));
	const roomPath = cinema && `/cinemas/${cinema.id}/rooms`;
	const rooms = useCinemaList(roomPath);
	const room = selectedRecord(rooms.data ?? [], params.get("roomId"));
	const layout = useCinemaList(seats && room ? `${roomPath}/${room.id}/seats` : undefined);

	if (!cinemas.isSuccess || cinemas.data.length === 0) {
		return <LoadState query={cinemas} resource="cụm rạp" empty="Chưa có cụm rạp." />;
	}

	return (
		<>
			<div className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-3">
				<Selection label="Cụm rạp" value={cinema?.id} options={cinemas.data}
					onChange={(id) => setParams({ cinemaId: id })} />
				{seats && rooms.isSuccess && rooms.data.length > 0 && (
					<Selection label="Phòng chiếu" value={room?.id} options={rooms.data}
						onChange={(id) => setParams({ cinemaId: cinema.id, roomId: id })} />
				)}
			</div>
			{!cinema && <p role="status">Không tìm thấy cụm rạp trong đường dẫn. Hãy chọn một cụm rạp.</p>}
			{cinema && <LoadState query={rooms} resource="phòng chiếu" empty={!rooms.data?.length && "Cụm rạp này chưa có phòng chiếu."} />}
			{!seats && rooms.isSuccess && (
				<div className="grid gap-4 lg:grid-cols-2">
					{rooms.data.map((item) => (
						<article key={item.id} className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-5">
							<div className="flex flex-wrap items-start justify-between gap-3">
								<div className="flex min-w-0 items-center gap-3">
									<span className="rounded-xl bg-secondary p-2.5 text-secondary-foreground"><Monitor aria-hidden="true" className="size-5" /></span>
									<h2 className="min-w-0 text-lg font-semibold break-words">{item.name}</h2>
								</div>
								<ActiveStatus active={item.is_active} />
							</div>
							<p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
								<span>{item.screen_type === "imax" ? "IMAX" : "Màn hình thường"}</span>
								<span>{item.supports_3d ? "Có hỗ trợ 3D" : "Không hỗ trợ 3D"}</span>
								<span className="inline-flex items-center gap-1"><Armchair aria-hidden="true" className="size-4" />{item.total_rows} hàng × {item.total_columns} cột</span>
							</p>
							<CardActions href={adminLink("seat-maps", cinema.id, item.id)} label="Xem sơ đồ ghế" name={item.name} />
						</article>
					))}
				</div>
			)}
			{seats && rooms.isSuccess && rooms.data.length > 0 && !room && (
				<p role="status">Phòng trong đường dẫn không thuộc cụm rạp này. Hãy chọn một phòng chiếu.</p>
			)}
			{seats && room && <LoadState query={layout} resource="sơ đồ ghế" />}
			{seats && room && layout.isSuccess && (
				<SeatEditor key={room.id} room={room} seats={layout.data} writeNoticeId={lockNote} />
			)}
		</>
	);
}

export function RoomsPage() {
	return (
		<div className="mt-3 space-y-3">
			<PageHeading title="Phòng chiếu" description="Xem phòng chiếu và sơ đồ ghế theo từng cụm rạp." action="Thêm phòng chiếu" />
			<WriteNotice />
			<RoomsWorkspace />
		</div>
	);
}

export function SeatMapsPage() {
	return (
		<div className="mt-3 space-y-3">
			<PageHeading title="Sơ đồ ghế" />
			<WriteNotice />
			<RoomsWorkspace seats />
		</div>
	);
}
