import { adminRequest } from "@/lib/session";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { ArrowLeft, ArrowRight, Plus, RotateCcw, Save, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminToast } from "@/components/ui/admin-toast";
import { cn } from "@/lib/utils";
import { generateSeats, rowLabel } from "./seat-layout";
import { SelectField } from "@/components/ui/select-field";

const seatTypes = {
	standard: { label: "Ghế thường", span: 1, style: "border-slate-300 bg-slate-100 text-slate-900" },
	vip: { label: "Ghế VIP", span: 1, style: "border-violet-300 bg-violet-100 text-violet-950" },
	couple: { label: "Ghế đôi", span: 2, style: "border-pink-300 bg-pink-100 text-pink-950" },
};
const rowLimit = 12;
const columnLimit = 24;
const control = "min-h-11 w-full rounded-lg border border-input bg-card px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-ring";

function rowNumber(label) {
	if (!/^[A-Z]{1,7}$/.test(label)) return 0;
	return [...label].reduce((row, letter) => row * 26 + letter.charCodeAt(0) - 64, 0);
}

function seatCode(seat) {
	return `${seat.row_label}${seat.column_number}`;
}

function fitsRoom(seat, room) {
	const row = rowNumber(seat.row_label);
	return row >= 1 && row <= room.total_rows && Number.isInteger(seat.column_number)
		&& seat.column_number >= 1 && seat.column_number + seat.span - 1 <= room.total_columns;
}

function overlaps(left, right) {
	return left.row_label === right.row_label
		&& left.column_number < right.column_number + right.span
		&& right.column_number < left.column_number + left.span;
}

function MapPaging({ label, first, last, total, onPrevious, onNext, display = String }) {
	if (first === 1 && last === total) return null;
	return (
		<div className="flex items-center gap-2 text-xs text-muted-foreground">
			<Button type="button" size="icon-sm" variant="outline" disabled={first === 1} aria-label={`${label} trước`} onClick={onPrevious}>
				<ArrowLeft aria-hidden="true" />
			</Button>
			<span>{label} {display(first)}–{display(last)}</span>
			<Button type="button" size="icon-sm" variant="outline" disabled={last === total} aria-label={`${label} tiếp theo`} onClick={onNext}>
				<ArrowRight aria-hidden="true" />
			</Button>
		</div>
	);
}

function LeaveDialog({ blocker }) {
	const dialog = useRef(null);
	useEffect(() => {
		const node = dialog.current;
		node.showModal();
		return () => node.close();
	}, []);
	return (
		<dialog ref={dialog} aria-labelledby="leave-title" onCancel={(event) => { event.preventDefault(); blocker.reset(); }}
			className="m-auto w-[min(24rem,90vw)] space-y-4 rounded-xl border bg-card p-5 text-foreground shadow-lg backdrop:bg-black/40">
			<h2 id="leave-title" className="text-lg font-semibold">Rời bản nháp?</h2>
			<p className="text-sm">Các thay đổi ghế của phòng này sẽ mất nếu bạn rời đi.</p>
			<div className="flex flex-wrap gap-2">
				<Button onClick={() => blocker.reset()}>Tiếp tục chỉnh</Button>
				<Button variant="outline" onClick={() => blocker.proceed()}>Bỏ bản nháp và rời đi</Button>
			</div>
		</dialog>
	);
}

function SeatBoard({ room, layout, draft, selected, start, setStart, onSeat, onCell, boardRef }) {
	const firstRow = Math.min(start.row, Math.floor((room.total_rows - 1) / rowLimit) * rowLimit + 1);
	const firstColumn = Math.min(start.column, Math.floor((room.total_columns - 1) / columnLimit) * columnLimit + 1);
	const lastRow = Math.min(firstRow + rowLimit - 1, room.total_rows);
	const lastColumn = Math.min(firstColumn + columnLimit - 1, room.total_columns);
	const columns = Array.from({ length: lastColumn - firstColumn + 1 }, (_, index) => firstColumn + index);
	const rows = Array.from({ length: lastRow - firstRow + 1 }, (_, index) => rowLabel(firstRow + index));
	const rowSet = new Set(rows);
	const visible = new Map();
	const offGrid = [];
	for (const seat of layout) {
		if (!fitsRoom(seat, room)) {
			offGrid.push(seat);
			continue;
		}
		if (!rowSet.has(seat.row_label)) continue;
		const end = Math.min(lastColumn, seat.column_number + seat.span - 1);
		for (let column = Math.max(firstColumn, seat.column_number); column <= end; column++) {
			visible.set(`${seat.row_label}${column}`, seat);
		}
	}
	const rowStyle = { gridTemplateColumns: `var(--seat-row-width) repeat(${columns.length}, var(--seat-width))` };

	const [cursor, setCursor] = useState(null);
	const pendingFocus = useRef(null);
	const cursorRow = cursor && rowNumber(cursor.row);
	const inWindow = cursor && cursorRow >= firstRow && cursorRow <= lastRow &&
		cursor.column >= firstColumn && cursor.column <= lastColumn;
	const active = inWindow ? cursor : { row: rows[0], column: firstColumn };
	const activeSeat = visible.get(active.row + active.column);
	const activeColumn = activeSeat ? Math.max(firstColumn, activeSeat.column_number) : active.column;
	useLayoutEffect(() => {
		if (pendingFocus.current) {
			boardRef.current?.querySelector('[tabindex="0"]')?.focus();
			pendingFocus.current = null;
		}
	});

	function cellProps(row, column, seat) {
		return {
			"data-position": row + column,
			tabIndex: active.row === row && activeColumn === column ? 0 : -1,
			onFocus: () => setCursor({ row, column }),
			onKeyDown: (event) => {
				let r = rowNumber(row);
				let c = column;
				switch (event.key) {
					case "ArrowLeft": c = (seat?.column_number ?? c) - 1; break;
					case "ArrowRight": c = seat ? seat.column_number + seat.span : c + 1; break;
					case "ArrowUp": r--; break;
					case "ArrowDown": r++; break;
					default: return;
				}
				event.preventDefault();
				if (r < 1 || r > room.total_rows || c < 1 || c > room.total_columns) return;
				setCursor({ row: rowLabel(r), column: c });
				pendingFocus.current = true;
				setStart({ row: Math.floor((r - 1) / rowLimit) * rowLimit + 1,
					column: Math.floor((c - 1) / columnLimit) * columnLimit + 1 });
			},
		};
	}

	return (
		<section aria-label="Lưới ghế" className="min-w-0 rounded-2xl border bg-card p-4 sm:p-5">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 className="text-lg font-semibold break-words">{room.name}</h2>
				<span className="text-sm text-muted-foreground">{room.total_rows} hàng × {room.total_columns} cột</span>
			</div>
			<ul aria-label="Chú giải sơ đồ ghế" className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
				{Object.entries(seatTypes).map(([type, { label, style }]) => (
					<li key={type} className="flex items-center gap-1.5">
						<span aria-hidden="true" className={cn("inline-block h-3 rounded-sm border", type === "couple" ? "w-5" : "w-3", style)} />
						{type === "vip" && <span aria-hidden="true">★</span>}{label}
					</li>
				))}
				<li className="flex items-center gap-1.5"><span aria-hidden="true" className="font-bold">⊘</span> Ngừng sử dụng</li>
			</ul>
			<div className="mt-4 rounded-xl border bg-muted/50 px-3 py-4 sm:px-4">
				<div className="mx-auto mb-4 max-w-xs rounded-t-[45%] border-t-4 border-primary bg-secondary py-2 text-center text-xs font-semibold text-secondary-foreground">
					Màn hình
				</div>
				<div className="flex flex-wrap gap-3">
					<MapPaging label="Hàng" first={firstRow} last={lastRow} total={room.total_rows} display={rowLabel}
						onPrevious={() => setStart({ row: firstRow - rowLimit, column: firstColumn })}
						onNext={() => setStart({ row: firstRow + rowLimit, column: firstColumn })} />
					<MapPaging label="Cột" first={firstColumn} last={lastColumn} total={room.total_columns}
						onPrevious={() => setStart({ row: firstRow, column: firstColumn - columnLimit })}
						onNext={() => setStart({ row: firstRow, column: firstColumn + columnLimit })} />
				</div>
				<p className="text-xs text-muted-foreground">Dùng phím mũi tên để di chuyển. Cuộn ngang để xem các cột ngoài khung.</p>
				<div ref={boardRef} role="region" aria-label="Cuộn sơ đồ ghế" className="overflow-x-auto rounded px-1 pt-2 pb-2 focus-visible:outline-2">
					<div className="mx-auto w-max space-y-1.5 [--seat-row-width:1.5rem] [--seat-width:2.2rem] sm:[--seat-row-width:2rem] sm:[--seat-width:2.75rem]">
						<div style={rowStyle} aria-hidden="true" className="grid items-center gap-1 text-center text-xs tabular-nums text-muted-foreground sm:gap-1.5">
							<span />{columns.map((column) => <span key={column}>{column}</span>)}
						</div>
						{rows.map((row) => (
							<div key={row} style={rowStyle} className="grid items-center gap-1 sm:gap-1.5">
								<span aria-hidden="true" className="sticky left-0 z-10 rounded bg-card py-2 text-center text-sm font-semibold">{row}</span>
								{columns.map((column) => {
									const cell = `${row}${column}`;
									const seat = visible.get(cell);
									if (!seat) {
										return (
											<button {...cellProps(row, column)} key={cell} type="button" aria-label={`Thêm ghế tại ${cell}`}
												className="h-11 rounded-lg border border-dashed text-muted-foreground hover:border-primary hover:bg-secondary"
												onClick={() => onCell(row, column)}>
												<span aria-hidden="true">+</span>
											</button>
										);
									}
									if (column !== Math.max(firstColumn, seat.column_number)) return null;
									const span = Math.min(lastColumn + 1, seat.column_number + seat.span) - column;
									const type = seatTypes[seat.seat_type];
									return (
										<button {...cellProps(row, column, seat)} key={seat.key} type="button" style={{ gridColumn: `span ${span}` }}
											aria-pressed={selected === seat.key}
											aria-label={`${seatCode(seat)} · ${type.label}${seat.is_active ? "" : " · Ngừng sử dụng"}${draft[seat.key] ? " · Bản nháp" : ""}`}
											className={cn("h-11 min-w-0 rounded-lg border text-xs font-semibold", type.style, !seat.is_active && "border-dashed",
												selected === seat.key && "ring-2 ring-primary ring-offset-1")}
											onClick={() => onSeat(seat)}>
											<span aria-hidden="true" className="block leading-none">{seat.seat_type === "vip" && "★"}{!seat.is_active && "⊘"}</span>
											{seatCode(seat)}{draft[seat.key] && <span aria-hidden="true"> *</span>}
										</button>
									);
								})}
							</div>
						))}
					</div>
				</div>
			</div>
			{offGrid.length > 0 && (
				<div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
					<span>Ghế ngoài lưới:</span>
					{offGrid.map((seat) => <Button key={seat.key} type="button" variant="outline" onClick={() => onSeat(seat)}>{seatCode(seat)}</Button>)}
				</div>
			)}
		</section>
	);
}

function DraftForm({ seat, apply, discard, remove, onDirty, returnToGrid }) {
	const [error, setError] = useState("");
	const [type, setType] = useState(seat.seat_type);
	const heading = useRef(null);
	useEffect(() => { heading.current?.focus(); }, []);

	function submit(event) {
		event.preventDefault();
		const fields = new FormData(event.currentTarget);
		setError(apply({
			...seat,
			row_label: fields.get("row").trim().toUpperCase(),
			column_number: Number(fields.get("column")),
			seat_type: type,
			span: seatTypes[type].span,
			is_active: fields.has("active"),
		}) ?? "");
	}

	return (
		<form onChange={(event) => {
			const fields = new FormData(event.currentTarget);
			onDirty(fields.get("row").trim().toUpperCase() !== seat.row_label ||
				Number(fields.get("column")) !== seat.column_number || fields.get("type") !== seat.seat_type ||
				fields.has("active") !== seat.is_active);
		}} onSubmit={submit} className="space-y-4">
			<h3 ref={heading} tabIndex={-1} className="rounded text-base font-semibold">{seat.key ? `Ghế ${seatCode(seat)}` : "Ghế mới"}</h3>
			<div className="grid grid-cols-2 gap-3">
				<label className="space-y-1 text-sm font-medium">Hàng
					<input name="row" required maxLength={7} defaultValue={seat.row_label} className={control} />
				</label>
				<label className="space-y-1 text-sm font-medium">Cột bắt đầu
					<input name="column" type="number" required min={1} step={1} defaultValue={seat.column_number} className={control} />
				</label>
			</div>
			<label className="block space-y-1 text-sm font-medium">Loại ghế
				<SelectField name="type" value={type} onChange={(event) => setType(event.target.value)} className={control}>
					{Object.entries(seatTypes).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
				</SelectField>
			</label>
			<p className="text-xs text-muted-foreground">{type === "couple" ? "Ghế đôi chiếm hai cột liền nhau." : "Ghế chiếm một cột."}</p>
			<label className="flex min-h-10 items-center gap-2 text-sm">
				<input type="checkbox" name="active" defaultChecked={seat.is_active} className="size-4 accent-primary" />
				Đang sử dụng
			</label>
			{error && <p role="alert" className="rounded-lg border border-destructive/50 p-2 text-sm">{error}</p>}
			<Button type="submit" className="w-full">Áp dụng vào bản nháp</Button>
			<Button type="button" onClick={returnToGrid} variant="outline" className="w-full">Quay lại lưới ghế</Button>
			{seat.id !== undefined && (
				<Button type="button" onClick={remove} variant="outline" className="w-full">Xóa ghế</Button>
			)}
			{seat.key && seat.id === undefined && (
				<Button type="button" onClick={discard} variant="outline" className="w-full">Bỏ ghế nháp</Button>
			)}
		</form>
	);
}

function AutoFillForm({ room, onGenerate, onClose }) {
	const heading = useRef(null);
	useEffect(() => { heading.current?.focus(); }, []);
	const field = (name, label, hint, max, defaultValue) => (
		<label className="space-y-1 text-sm font-medium">{label}
			<input name={name} type="number" min={0} max={max} step={1} defaultValue={defaultValue} aria-describedby={`${name}-hint`} className={control} />
			<span id={`${name}-hint`} className="block text-xs font-normal text-muted-foreground">{hint}</span>
		</label>
	);

	function submit(event) {
		event.preventDefault();
		const fields = new FormData(event.currentTarget);
		onGenerate({
			vipRows: Number(fields.get("vipRows")),
			coupleRows: Number(fields.get("coupleRows")),
			aisleAfter: Number(fields.get("aisleAfter")),
		});
	}

	return (
		<form onSubmit={submit} aria-labelledby="auto-fill-title" className="space-y-3 rounded-2xl border bg-card p-4">
			<h2 id="auto-fill-title" ref={heading} tabIndex={-1} className="rounded text-lg font-semibold">Tạo ghế tự động</h2>
			<p className="text-sm text-muted-foreground">
				Điền ghế vào mọi ô trống của {room.total_rows} × {room.total_columns} ô. Ghế đã có được giữ nguyên;
				sau đó bạn vẫn chỉnh từng ghế rồi bấm "Lưu sơ đồ".
			</p>
			<div className="grid gap-3 sm:grid-cols-3">
				{field("vipRows", "Số hàng VIP", "Đặt ở giữa phòng.", room.total_rows, Math.min(2, Math.max(room.total_rows - 2, 0)))}
				{field("coupleRows", "Số hàng ghế đôi", "Đặt ở cuối phòng, mỗi ghế chiếm 2 cột.", room.total_rows, room.total_rows > 3 ? 1 : 0)}
				{field("aisleAfter", "Lối đi sau cột", "Để 0 nếu không cần lối đi.", room.total_columns - 1, 0)}
			</div>
			<div className="flex flex-wrap gap-2">
				<Button type="submit"><WandSparkles aria-hidden="true" /> Thêm vào bản nháp</Button>
				<Button type="button" variant="outline" onClick={onClose}>Đóng</Button>
			</div>
		</form>
	);
}

export function SeatEditor({ room, seats, path, reload }) {
	const [draft, setDraft] = useState({});
	const [selection, setSelection] = useState(null);
	const [start, setStart] = useState({ row: 1, column: 1 });
	const [message, setMessage] = useState("");
	const [autoFill, setAutoFill] = useState(false);
	const nextKey = useRef(0);
	const saved = seats.map((seat) => ({ ...seat, key: `seat-${seat.id}` }));
	const changes = Object.values(draft);
	const layout = saved.map((seat) => draft[seat.key] ?? seat).concat(changes.filter((seat) => seat.id === undefined));
	const edited = selection?.key ? layout.find(({ key }) => key === selection.key) : selection;

	const boardRef = useRef(null);
	const [formDirty, setFormDirty] = useState(false);
	const dirty = changes.length > 0 || formDirty;
	const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty &&
		(currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));
	useEffect(() => {
		if (!dirty) return;
		function warn(event) {
			event.preventDefault();
			event.returnValue = "";
		}
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);

	const [busy, setBusy] = useState(false);
	async function persist(deleting) {
		if (busy || (deleting && !window.confirm("Xóa ghế " + seatCode(edited) + "?"))) return;
		setBusy(true);
		try {
			if (deleting) {
				await adminRequest(path + "/" + edited.id, { method: "DELETE" });
				discard(edited.key);
			} else {
				const payload = changes.map(({id,row_label,column_number,seat_type,is_active,span}) =>
					({id,row_label,column_number,seat_type,is_active,span}));
				await adminRequest(path, { method: "PATCH", body: { seats: payload } });
				setDraft({});
				setSelection(null);
				setFormDirty(false);
			}
			await reload();
			adminToast.success(deleting ? `Đã xóa ghế ${seatCode(edited)}.` : "Đã lưu sơ đồ ghế.");
		} catch (error) {
			adminToast.error(({403:"Bạn không có quyền.",409:"Ghế bị chồng lấn hoặc đang được sử dụng.",422:"Vị trí ghế vượt giới hạn phòng."})[error.status] ?? "Không thể cập nhật ghế. Vui lòng thử lại.");
		} finally { setBusy(false); }
	}
	function choose(next) {
		if (formDirty && !window.confirm("Bỏ các chỉnh sửa chưa áp dụng của ghế này?")) return;
		setFormDirty(false);
		setSelection(next);
	}

	function addAt(row, column) {
		choose({ row_label: row, column_number: column, seat_type: "standard", span: 1, is_active: true });
	}

	function apply(candidate) {
		if (!fitsRoom(candidate, room)) {
			return "Ghế vượt kích thước phòng. Kiểm tra hàng, cột bắt đầu và số ô của ghế.";
		}
		if (layout.some((seat) => seat.key !== candidate.key && overlaps(candidate, seat))) {
			return "Vị trí này chồng lên ghế khác, kể cả ghế đã ngừng sử dụng.";
		}
		const key = candidate.key ?? `draft-${++nextKey.current}`;
		const original = saved.find((seat) => seat.key === key);
		setDraft((previous) => {
			const updated = { ...previous };
			if (original && ["row_label", "column_number", "seat_type", "span", "is_active"].every((field) => original[field] === candidate[field])) {
				delete updated[key];
			} else {
				updated[key] = { ...candidate, key };
			}
			return updated;
		});
		setFormDirty(false);
		setSelection({ key });
		setStart({
			row: Math.floor((rowNumber(candidate.row_label) - 1) / rowLimit) * rowLimit + 1,
			column: Math.floor((candidate.column_number - 1) / columnLimit) * columnLimit + 1,
		});
		setMessage(`Đã cập nhật ghế ${seatCode(candidate)} trong bản nháp.`);
	}

	function generate(options) {
		const seats = generateSeats(room, layout, options);
		setAutoFill(false);
		if (!seats.length) {
			setMessage("Không còn ô trống để thêm ghế.");
			return;
		}
		setDraft((previous) => {
			const updated = { ...previous };
			for (const seat of seats) {
				const key = `draft-${++nextKey.current}`;
				updated[key] = { ...seat, key };
			}
			return updated;
		});
		setMessage(`Đã thêm ${seats.length} ghế vào bản nháp. Bấm "Lưu sơ đồ" để lưu.`);
	}

	function discard(key) {
		setDraft((previous) => {
			const updated = { ...previous };
			delete updated[key];
			return updated;
		});
		setFormDirty(false);
		setSelection(null);
		setMessage("Đã bỏ ghế nháp.");
	}

	return (
		<fieldset disabled={busy} className="min-w-0 space-y-2">
			{blocker.state === "blocked" && <LeaveDialog blocker={blocker} />}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<p className="text-sm text-muted-foreground" role="status">{layout.length} ghế · {changes.length} thay đổi nháp{formDirty && " · Đang chỉnh"}<span> {message}</span></p>
				<div className="flex flex-wrap gap-2">
					<Button type="button" variant="outline" aria-expanded={autoFill} onClick={() => setAutoFill((open) => !open)}>
						<WandSparkles aria-hidden="true" /> Tạo ghế tự động
					</Button>
					<Button type="button" variant="outline" onClick={() => addAt(rowLabel(start.row), start.column)}>
						<Plus aria-hidden="true" /> Thêm ghế nháp
					</Button>
					<Button type="button" variant="outline" disabled={!changes.length && !selection} onClick={() => {
						setDraft({});
						setFormDirty(false);
						setSelection(null);
						setMessage("Đã hủy bản nháp.");
					}}><RotateCcw aria-hidden="true" /> Hủy bản nháp</Button>
					<Button type="button" disabled={busy || !changes.length || formDirty} onClick={() => persist(false)} variant="outline"><Save aria-hidden="true" /> Lưu sơ đồ</Button>
				</div>
			</div>
			{autoFill && <AutoFillForm room={room} onGenerate={generate} onClose={() => setAutoFill(false)} />}
			<div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]">
				<SeatBoard room={room} layout={layout} draft={draft} selected={edited?.key} start={start} setStart={setStart}
					boardRef={boardRef} onSeat={({ key }) => { if (key !== edited?.key) choose({ key }); }} onCell={addAt} />
				<section aria-labelledby="seat-editor-title" className="space-y-3 rounded-2xl border bg-card p-4">
					<h2 id="seat-editor-title" className="text-lg font-semibold">Chỉnh bản nháp</h2>
					{edited
						? <DraftForm key={edited.key ?? seatCode(edited)} seat={edited} onDirty={setFormDirty} returnToGrid={() => {
							const target = boardRef.current.querySelector(`[data-position="${CSS.escape(seatCode(edited))}"]`);
							(target ?? boardRef.current.querySelector('[tabindex="0"]'))?.focus();
						}} apply={apply} discard={() => discard(edited.key)} remove={() => persist(true)} />
						: <p className="text-sm text-muted-foreground">Chọn một ghế để chỉnh hoặc chọn ô trống để thêm ghế.</p>}
					<p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
						Bản nháp chỉ nằm trên trang này và sẽ mất khi đổi phòng hoặc rời trang.
					</p>
				</section>
			</div>
		</fieldset>
	);
}
