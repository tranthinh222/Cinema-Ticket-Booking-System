import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LockKeyhole, Popcorn, Plus } from "lucide-react";
import { api } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { CatalogEditor } from "./catalog-editor";

const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const formats = { "2D": "2D", "3D": "3D", IMAX: "IMAX" };
const seatTypes = { standard: "Ghế thường", vip: "Ghế VIP", couple: "Ghế đôi" };
const dayTypes = { weekday: "Ngày thường", weekend: "Cuối tuần", holiday: "Ngày lễ" };
const activeStates = { true: "Đang bán", false: "Ngừng bán" };

async function cinemaNames({ signal }) {
	const names = {};
	let page = 1;
	while (true) {
		const result = await api(`/cinemas?page=${page}&limit=100`, { signal });
		for (const cinema of result.data) names[cinema.id] = cinema.name;
		if (page >= result.pagination.totalPages) return names;
		page++;
	}
}

function Filter({ label, options, value = "", onChange }) {
	return <label className="grid min-w-0 gap-1 text-sm font-medium">
		{label}
		<select value={value} onChange={event => onChange(event.target.value)}
			className="h-11 min-w-0 rounded-lg border border-input bg-card px-3">
			<option value="">Tất cả</option>
			{Object.entries(options).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
		</select>
	</label>;
}

function RowActions({ name, row, onAction }) {
	return <div className="flex gap-1">
		{[["edit", "Sửa"], ["delete", "Xóa"]].map(([action, label]) => <Button key={action} variant="ghost" disabled={!onAction}
			onClick={() => onAction({ action, row })} aria-label={label + " " + name}>{label}</Button>)}
	</div>;
}

function Prices({ rows, names, onAction }) {
	return <ul aria-label="Các mức giá" className="divide-y rounded-xl border bg-card">
		{rows.map(row => {
			const scope = row.cinema_id === null ? "Toàn chuỗi" : names[row.cinema_id] ?? `Cụm rạp #${row.cinema_id}`;
			return <li key={row.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
				<div className="min-w-40 flex-1">
					<h2 className="font-semibold">{scope}</h2>
					<p className="text-sm text-muted-foreground">{row.format} · {seatTypes[row.seat_type]} · {dayTypes[row.day_type]}</p>
				</div>
				<strong className="whitespace-nowrap tabular-nums">{currency.format(row.price)}</strong>
				<RowActions row={row} onAction={onAction} name={`mức giá ${scope} ${row.format} ${seatTypes[row.seat_type]} ${dayTypes[row.day_type]}`} />
			</li>;
		})}
	</ul>;
}

function Combos({ rows, onAction }) {
	return <ul className="grid items-stretch gap-4 lg:grid-cols-2">
		{rows.map(combo => <li key={combo.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
			<div className="flex items-center gap-3">
				{combo.image_url && /^https?:\/\//i.test(combo.image_url)
					? <img src={combo.image_url} alt="" loading="lazy" className="size-14 rounded-lg object-cover" />
					: <Popcorn aria-hidden="true" className="size-12 shrink-0 rounded-lg bg-secondary p-2 text-secondary-foreground" />}
				<div className="min-w-0"><h2 className="break-words font-semibold">{combo.name}</h2>
					<span className="text-sm text-muted-foreground">{activeStates[combo.is_active]}</span></div>
			</div>
			{combo.description && <p className="break-words text-sm">{combo.description}</p>}
			<div className="mt-auto flex flex-wrap items-center justify-between border-t pt-2">
				<strong className="tabular-nums">{currency.format(combo.price)}</strong><RowActions row={combo} name={combo.name} onAction={onAction} />
			</div>
		</li>)}
	</ul>;
}

function CatalogPage({ prices, adminRequest }) {
	const title = prices ? "Bảng giá vé" : "Combo bắp nước";
	const path = prices ? "/ticket-prices" : "/combos";
	const [page, setPage] = useState(1);
	const [filters, setFilters] = useState({});
	const [selection, setSelection] = useState(null);
	const onAction = adminRequest && !selection ? setSelection : undefined;
	const names = useQuery({ queryKey: ["catalog-cinema-names"], queryFn: cinemaNames, enabled: prices });
	const query = useQuery({
		queryKey: ["catalog", path, filters, page],
		queryFn: ({ signal }) => api(path + "?" + new URLSearchParams({ ...filters, page, limit: 12 }), { signal }),
	});
	function select(key, value) {
		const next = { ...filters };
		if (value) next[key] = value;
		else delete next[key];
		setFilters(next);
		setPage(1);
	}
	const result = query.data;
	return <section className="mt-4 space-y-4">
		<title>{title + " | Quản trị Cinema"}</title>
		<header className="flex flex-wrap items-center justify-between gap-3">
			<h1 className="text-3xl font-bold tracking-tight">{title}</h1>
			<Button disabled={!onAction} variant="outline" aria-describedby={adminRequest ? undefined : "catalog-access"}
				onClick={() => onAction({ action: "create" })}><Plus aria-hidden="true" />{prices ? "Thêm mức giá" : "Thêm combo"}</Button>
		</header>
		{!adminRequest && <p id="catalog-access" className="flex items-center gap-2 rounded-lg bg-muted p-3 text-sm">
			<LockKeyhole aria-hidden="true" className="size-4 shrink-0" />Chỉ đọc. Thêm, sửa và xóa đang chờ tích hợp quyền quản trị.
		</p>}
		{adminRequest && selection && <CatalogEditor selection={selection} path={path} adminRequest={adminRequest}
			options={{ cinemas: names.data, formats, seatTypes, dayTypes }} onClose={() => setSelection(null)}
			onDeleted={() => setPage(1)} />}
		<div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
			{prices ? <>
				<Filter label="Phạm vi" options={{ global: "Toàn chuỗi", ...names.data }} value={filters.cinema_id} onChange={v => select("cinema_id", v)} />
				<Filter label="Định dạng" options={formats} value={filters.format} onChange={v => select("format", v)} />
				<Filter label="Loại ghế" options={seatTypes} value={filters.seat_type} onChange={v => select("seat_type", v)} />
				<Filter label="Loại ngày" options={dayTypes} value={filters.day_type} onChange={v => select("day_type", v)} />
			</> : <Filter label="Trạng thái" options={activeStates} value={filters.is_active} onChange={v => select("is_active", v)} />}
		</div>
		{prices && names.isError && <p role="alert">Chưa tải được tên cụm rạp. <Button variant="link" onClick={() => names.refetch()}>Tải lại danh sách rạp</Button></p>}
		{query.isPending && <div role="status"><span className="sr-only">Đang tải {title.toLowerCase()}</span><Skeleton className="h-24 rounded-xl" /></div>}
		{query.isError && <p role="alert">Không tải được dữ liệu. <Button variant="outline" onClick={() => query.refetch()}>Thử lại</Button></p>}
		{query.isSuccess && (result.data.length
			? (prices ? <Prices rows={result.data} names={names.data ?? {}} onAction={onAction} /> : <Combos rows={result.data} onAction={onAction} />)
			: <Empty className="border bg-card"><EmptyTitle>{prices ? "Chưa có mức giá phù hợp" : "Chưa có combo phù hợp"}</EmptyTitle>
				<EmptyDescription>{Object.keys(filters).length ? "Hãy thay đổi bộ lọc để xem dữ liệu khác." : "Danh mục hiện đang trống."}</EmptyDescription></Empty>)}
		{result && (result.pagination.totalPages > 1 || page > 1) && <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-end gap-3">
			<Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Trước</Button>
			<span className="text-sm">Trang {page} / {result.pagination.totalPages}</span>
			<Button variant="outline" disabled={page >= result.pagination.totalPages} onClick={() => setPage(page + 1)}>Sau</Button>
		</nav>}
	</section>;
}

export function TicketPricesPage({ adminRequest }) { return <CatalogPage prices adminRequest={adminRequest} />; }
export function CombosPage({ adminRequest }) { return <CatalogPage prices={false} adminRequest={adminRequest} />; }
