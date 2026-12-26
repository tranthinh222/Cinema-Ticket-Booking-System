import { useState } from "react";
import { CinemaForm } from "./cinema-form";
import { useQuery } from "@tanstack/react-query";
import { Armchair, ArrowRight, Building2, MapPin, Monitor } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Pager } from "@/components/ui/pager";
import { api } from "@/lib/api-client";
import { SeatEditor } from "./seat-editor";

const fieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring";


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
				<title>{`${title} | StarReel Quản trị`}</title>
				<h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
				{description && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>}
			</div>
			{action}
		</header>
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

function CardActions({ href, label, name, editor }) {
	return (
		<div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3">
			<Button asChild variant="link" className="-ml-2 px-2">
				<Link to={href} aria-label={`${label} – ${name}`}>{label} <ArrowRight aria-hidden="true" /></Link>
			</Button>
			{editor}
		</div>
	);
}

const CINEMAS_PER_PAGE = 6;

function matchesCinema(cinema, search) {
	const needle = search.trim().toLocaleLowerCase("vi");
	return !needle || [cinema.name, cinema.city, cinema.address].some((value) => value?.toLocaleLowerCase("vi").includes(needle));
}

export function CinemasPage() {
	const [notice, setNotice] = useState("");
	const [search, setSearch] = useState("");
	const [page, setPage] = useState(1);
	const cinemas = useCinemaList("/cinemas");
	const matches = (cinemas.data ?? []).filter((cinema) => matchesCinema(cinema, search));
	const totalPages = Math.max(1, Math.ceil(matches.length / CINEMAS_PER_PAGE));
	// Clamped here, so "go to the last page" can be asked for with Infinity.
	const current = Math.min(page, totalPages);
	const visible = matches.slice((current - 1) * CINEMAS_PER_PAGE, current * CINEMAS_PER_PAGE);
	// The API lists cinemas by id, so a new cinema is on the last page.
	const created = (message) => { setNotice(message); setSearch(""); setPage(Infinity); };
	const saved = (message) => setNotice(message);
	return (
		<div className="mt-3 space-y-3">
			<PageHeading title="Cụm rạp" description="Chọn cụm rạp để xem các phòng chiếu trực thuộc." action={<CinemaForm onSaved={created} path="/cinemas" />} />
			<p role="status">{notice}</p>
			<LoadState query={cinemas} resource="cụm rạp" empty={!cinemas.data?.length && "Chưa có cụm rạp."} />
			{cinemas.isSuccess && cinemas.data.length > 0 && (
				<div className="flex flex-wrap items-end justify-between gap-3">
					<label className="grid w-full max-w-sm gap-1.5 text-sm font-medium">
						Tìm cụm rạp
						<input type="search" value={search} placeholder="Tên rạp, thành phố hoặc địa chỉ" className={fieldClass}
							onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
					</label>
					<Pager label="Phân trang cụm rạp" page={current} totalPages={totalPages} total={matches.length} onChange={setPage} />
				</div>
			)}
			{cinemas.isSuccess && cinemas.data.length > 0 && matches.length === 0 && (
				<p className="rounded-xl border bg-card p-5 text-sm">Không có cụm rạp khớp “{search.trim()}”.</p>
			)}
			{cinemas.isSuccess && (
				<div className="grid gap-4 lg:grid-cols-2">
					{visible.map((cinema) => (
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
							<CardActions href={adminLink("rooms", cinema.id)} label="Xem phòng chiếu" name={cinema.name} editor={<CinemaForm onSaved={saved} path="/cinemas" row={cinema} />} />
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
	const [notice, setNotice] = useState("");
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
			<p role="status">{notice}</p>
			{!cinema && <p role="status">Không tìm thấy cụm rạp trong đường dẫn. Hãy chọn một cụm rạp.</p>}
			{cinema && <LoadState query={rooms} resource="phòng chiếu" empty={!rooms.data?.length && "Cụm rạp này chưa có phòng chiếu."} />}
			{!seats && cinema && <CinemaForm onSaved={setNotice} key={roomPath} room path={roomPath} />}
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
							<CardActions href={adminLink("seat-maps", cinema.id, item.id)} label="Xem sơ đồ ghế" name={item.name} editor={<CinemaForm onSaved={setNotice} room path={roomPath} row={item} />} />
						</article>
					))}
				</div>
			)}
			{seats && rooms.isSuccess && rooms.data.length > 0 && !room && (
				<p role="status">Phòng trong đường dẫn không thuộc cụm rạp này. Hãy chọn một phòng chiếu.</p>
			)}
			{seats && room && <LoadState query={layout} resource="sơ đồ ghế" />}
			{seats && room && layout.isSuccess && (
				<SeatEditor key={room.id} room={room} seats={layout.data} path={roomPath + "/" + room.id + "/seats"} reload={() => layout.refetch()} />
			)}
		</>
	);
}

export function RoomsPage() {
	return (
		<div className="mt-3 space-y-3">
			<PageHeading title="Phòng chiếu" description="Xem phòng chiếu và sơ đồ ghế theo từng cụm rạp." />
			<RoomsWorkspace />
		</div>
	);
}

export function SeatMapsPage() {
	return (
		<div className="mt-3 space-y-3">
			<PageHeading title="Sơ đồ ghế" />
			<RoomsWorkspace seats />
		</div>
	);
}
