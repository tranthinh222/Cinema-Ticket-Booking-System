import { adminRequest } from "@/lib/session";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Armchair, Briefcase, Building2, CircleCheck, CirclePause, Crown, Globe, PartyPopper, Pencil, Plus, Sofa, Sparkles, Trash2 } from "lucide-react";
import { ComboArt } from "@/components/booking/combo-art";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Pager } from "@/components/ui/pager";
import { Empty, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { CatalogEditor } from "./catalog-editor";
import { adminToast } from "@/components/ui/admin-toast";
import { SelectField } from "@/components/ui/select-field";

const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const formats = { "2D": "2D", "3D": "3D", IMAX: "IMAX" };
const seatTypes = { standard: "Ghế thường", vip: "Ghế VIP", couple: "Ghế đôi" };
const dayTypes = { weekday: "Ngày thường", weekend: "Cuối tuần", holiday: "Ngày lễ" };
const activeStates = { true: "Đang bán", false: "Ngừng bán" };
const formatTones = {
	"2D": "bg-teal-100 text-teal-800 ring-teal-200",
	"3D": "bg-blue-100 text-blue-800 ring-blue-200",
	IMAX: "bg-orange-100 text-orange-800 ring-orange-200",
};
const seatStyles = {
	standard: [Armchair, "bg-slate-100 text-slate-700"],
	vip: [Crown, "bg-violet-100 text-violet-800"],
	couple: [Sofa, "bg-pink-100 text-pink-800"],
};
const dayStyles = {
	weekday: [Briefcase, "bg-sky-100 text-sky-800"],
	weekend: [PartyPopper, "bg-amber-100 text-amber-800"],
	holiday: [Sparkles, "bg-rose-100 text-rose-800"],
};

function Chip({ icon: Icon, tone, children }) {
	return <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", tone)}>
		<Icon aria-hidden="true" className="size-3.5" />{children}
	</span>;
}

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
		<SelectField value={value} onChange={event => onChange(event.target.value)}
			className="h-11 min-w-0 rounded-lg border border-input bg-card px-3">
			<option value="">Tất cả</option>
			{Object.entries(options).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
		</SelectField>
	</label>;
}

function RowButtons({ row, label, onAction }) {
	return <div className="flex justify-end gap-1">
		{[["edit", "Sửa", Pencil, ""], ["delete", "Xóa", Trash2, "text-red-700 hover:bg-destructive/10 hover:text-red-800"]].map(([action, text, Icon, tone]) =>
			<Button key={action} variant="ghost" disabled={!onAction} className={tone}
				onClick={() => onAction({ action, row })} aria-label={text + " " + label}><Icon aria-hidden="true" />{text}</Button>)}
	</div>;
}

function Prices({ rows, names, onAction }) {
	return <div role="region" aria-label="Các mức giá" tabIndex={0} className="overflow-x-auto rounded-2xl border bg-card shadow-sm focus-visible:outline-2 focus-visible:outline-ring">
		<table className="w-full min-w-[44rem] text-sm">
			<caption className="sr-only">Các mức giá vé</caption>
			<thead><tr>
				{["Phạm vi", "Định dạng", "Ghế", "Ngày áp dụng"].map(text => <th key={text} scope="col" className="px-4 py-3 text-left">{text}</th>)}
				<th scope="col" className="px-4 py-3 text-right">Giá</th>
				<th scope="col" className="px-4 py-3 text-right">Thao tác</th>
			</tr></thead>
			<tbody>
				{rows.map(row => {
					const global = row.cinema_id === null;
					const scope = global ? "Toàn chuỗi" : names[row.cinema_id] ?? `Cụm rạp #${row.cinema_id}`;
					const [SeatIcon, seatTone] = seatStyles[row.seat_type] ?? seatStyles.standard;
					const [DayIcon, dayTone] = dayStyles[row.day_type] ?? dayStyles.weekday;
					return <tr key={row.id} className="border-t">
						<th scope="row" className="px-4 py-2 text-left font-medium">
							<span className="flex items-center gap-1.5">
								{global ? <Globe aria-hidden="true" className="size-4 shrink-0 text-violet-600" /> : <Building2 aria-hidden="true" className="size-4 shrink-0 text-sky-600" />}
								{scope}
							</span>
						</th>
						<td className="px-4 py-2"><span className={cn("inline-block rounded-md px-2 py-0.5 text-xs font-bold ring-1", formatTones[row.format] ?? formatTones["2D"])}>{row.format}</span></td>
						<td className="px-4 py-2"><Chip icon={SeatIcon} tone={seatTone}>{seatTypes[row.seat_type]}</Chip></td>
						<td className="px-4 py-2"><Chip icon={DayIcon} tone={dayTone}>{dayTypes[row.day_type]}</Chip></td>
						<td className="px-4 py-2 text-right font-semibold tabular-nums">{currency.format(row.price)}</td>
						<td className="px-4 py-1"><RowButtons row={row} onAction={onAction}
							label={`mức giá ${scope} ${row.format} ${seatTypes[row.seat_type]} ${dayTypes[row.day_type]}`} /></td>
					</tr>;
				})}
			</tbody>
		</table>
	</div>;
}

function Combos({ rows, onAction }) {
	return <ul className="grid items-stretch gap-4 lg:grid-cols-2">
		{rows.map(combo => <li key={combo.id} className={cn("flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm", !combo.is_active && "opacity-75")}>
			<div className="flex items-start gap-3">
				<div className="aspect-[16/10] w-24 shrink-0 overflow-hidden rounded-xl">
					{combo.image_url && /^https?:\/\//i.test(combo.image_url)
						? <img src={combo.image_url} alt="" loading="lazy" className="size-full object-cover" />
						: <ComboArt combo={combo} className="size-full" />}
				</div>
				<div className="min-w-0 flex-1">
					<div className="flex items-start justify-between gap-3">
						<h2 className="min-w-0 break-words font-semibold">{combo.name}</h2>
						<strong className="shrink-0 tabular-nums">{currency.format(combo.price)}</strong>
					</div>
					<span className={cn("mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
						combo.is_active ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700")}>
						{combo.is_active ? <CircleCheck aria-hidden="true" className="size-3.5" /> : <CirclePause aria-hidden="true" className="size-3.5" />}
						{activeStates[combo.is_active]}
					</span>
				</div>
			</div>
			{combo.description && <p className="break-words text-sm text-muted-foreground">{combo.description}</p>}
			<div className="mt-auto border-t pt-2"><RowButtons row={combo} label={combo.name} onAction={onAction} /></div>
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
		<title>{title + " | StarReel Quản trị"}</title>
		<header className="flex flex-wrap items-center justify-between gap-3">
			<h1 className="text-3xl font-bold tracking-tight">{title}</h1>
			<Button disabled={!onAction}
				onClick={() => onAction({ action: "create" })}><Plus aria-hidden="true" data-icon="inline-start" />{prices ? "Thêm mức giá" : "Thêm combo"}</Button>
		</header>

		{adminRequest && selection && <CatalogEditor selection={selection} path={path} adminRequest={adminRequest}
			onSaved={() => adminToast.success(`${selection.action === "delete" ? "Đã xóa" : selection.action === "create" ? "Đã thêm" : "Đã cập nhật"} ${prices ? "mức giá vé" : `combo${selection.row?.name ? ` “${selection.row.name}”` : ""}`}.`)} options={{ cinemas: names.data, formats, seatTypes, dayTypes }} onClose={() => setSelection(null)}
			onDeleted={() => setPage(1)} />}
		<div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
			{prices ? <>
				<Filter label="Phạm vi" options={{ global: "Toàn chuỗi", ...names.data }} value={filters.cinema_id} onChange={v => select("cinema_id", v)} />
				<Filter label="Định dạng" options={formats} value={filters.format} onChange={v => select("format", v)} />
				<Filter label="Loại ghế" options={seatTypes} value={filters.seat_type} onChange={v => select("seat_type", v)} />
				<Filter label="Loại ngày" options={dayTypes} value={filters.day_type} onChange={v => select("day_type", v)} />
			</> : <Filter label="Trạng thái" options={activeStates} value={filters.is_active} onChange={v => select("is_active", v)} />}
		</div>
		{result && <Pager label={prices ? "Phân trang bảng giá vé" : "Phân trang combo"} page={page}
			totalPages={Math.max(1, result.pagination.totalPages)} total={result.pagination.total}
			pending={query.isFetching} error={query.isError} force={page > 1} onChange={setPage} />}
		{prices && names.isError && <p role="alert">Chưa tải được tên cụm rạp. <Button variant="link" onClick={() => names.refetch()}>Tải lại danh sách rạp</Button></p>}
		{query.isPending && <div role="status"><span className="sr-only">Đang tải {title.toLowerCase()}</span><Skeleton className="h-24 rounded-xl" /></div>}
		{query.isError && <p role="alert">Không tải được dữ liệu. <Button variant="outline" onClick={() => query.refetch()}>Thử lại</Button></p>}
		{query.isSuccess && (result.data.length
			? (prices ? <Prices rows={result.data} names={names.data ?? {}} onAction={onAction} /> : <Combos rows={result.data} onAction={onAction} />)
			: <Empty className="border bg-card"><EmptyTitle>{prices ? "Chưa có mức giá phù hợp" : "Chưa có combo phù hợp"}</EmptyTitle>
				<EmptyDescription>{Object.keys(filters).length ? "Hãy thay đổi bộ lọc để xem dữ liệu khác." : "Danh mục hiện đang trống."}</EmptyDescription></Empty>)}
	</section>;
}

export function TicketPricesPage() { return <CatalogPage prices adminRequest={adminRequest} />; }
export function CombosPage() { return <CatalogPage prices={false} adminRequest={adminRequest} />; }
