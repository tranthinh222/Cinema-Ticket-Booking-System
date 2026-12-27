import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { adminToast } from "@/components/ui/admin-toast";
import { SelectField } from "@/components/ui/select-field";

const fieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3";
const labelClass = "grid min-w-0 gap-1 text-sm font-medium";

function CatalogSelectField({ label, name, options, value }) {
	return <label className={labelClass}>{label}
		<SelectField className={fieldClass} name={name} defaultValue={value}>
			{Object.entries(options).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
		</SelectField>
	</label>;
}

function readFields(form, prices) {
	const values = new FormData(form);
	const priceText = values.get("price");
	const price = Number(priceText);
	if (!priceText?.trim() || !Number.isInteger(price) || price < 0 || price > 2147483647) {
		throw new Error("Giá phải là số nguyên từ 0 đến 2.147.483.647 đồng.");
	}
	if (prices) return {
		cinema_id: values.get("cinema_id") === "global" ? null : Number(values.get("cinema_id")),
		format: values.get("format"), seat_type: values.get("seat_type"), day_type: values.get("day_type"), price,
	};
	const name = values.get("name").trim();
	if (!name) throw new Error("Vui lòng nhập tên combo.");
	const image_url = values.get("image_url").trim() || null;
	if (image_url && !/^https?:\/\//i.test(image_url)) throw new Error("Ảnh cần dùng địa chỉ HTTP hoặc HTTPS.");
	return { name, description: values.get("description").trim() || null, image_url, price, is_active: values.has("is_active") };
}

function message(error) {
	switch (error.status) {
		case 400: return "Dữ liệu chưa hợp lệ. Hãy kiểm tra các trường vừa nhập.";
		case 401: case 403: return "Phiên đăng nhập hoặc quyền quản trị không còn hiệu lực.";
		case 404: return "Bản ghi này không còn tồn tại.";
		case 409: return "Dữ liệu bị trùng hoặc có liên kết với bản ghi khác.";
		default: return error.status || error instanceof TypeError ? "Chưa thực hiện được thao tác. Hãy thử lại." : error.message;
	}
}

export function CatalogEditor({ selection, path, adminRequest, options, onClose, onDeleted, onSaved }) {
	const { action, row } = selection;
	const prices = path === "/ticket-prices";
	const remove = action === "delete";
	const resource = prices ? "mức giá" : "combo";
	const title = { create: "Thêm", edit: "Sửa", delete: "Xóa" }[action] + " " + resource;
	const heading = useRef(null);
	const queryClient = useQueryClient();
	useEffect(() => { heading.current?.focus(); }, []);
	const mutation = useMutation({
		mutationFn: async form => {
			const target = row ? path + "/" + row.id : path;
			if (remove) return adminRequest(target, { method: "DELETE" });
			let body = readFields(form, prices);
			if (row) {
				body = Object.fromEntries(Object.entries(body).filter(([field, value]) => value !== row[field]));
				if (!Object.keys(body).length) return false;
			}
			return adminRequest(target, { method: row ? "PATCH" : "POST", body });
		},
		onSuccess: async (changed) => {
			if (remove) onDeleted();
			if (changed === false) adminToast.info(`Không có thay đổi ở ${resource}.`);
			else onSaved?.();
			await queryClient.invalidateQueries({ queryKey: ["catalog", path] });
			onClose();
		},
		onError: (error) => { if (error.status || error instanceof TypeError) adminToast.error(message(error)); },
	});
	const scope = row?.cinema_id ?? "global";
	const scopeNames = { global: "Toàn chuỗi", ...options.cinemas };
	if (scope !== "global" && !scopeNames[scope]) scopeNames[scope] = "Cụm rạp #" + scope;
	return <form aria-labelledby="editor-heading" className="space-y-4 rounded-xl border bg-card p-4"
		onSubmit={event => { event.preventDefault(); if (!mutation.isPending) mutation.mutate(event.currentTarget); }}>
		<h2 id="editor-heading" tabIndex={-1} ref={heading} className="text-lg font-semibold">{title}</h2>
		{remove ? <p>Bạn muốn xóa {row.name ?? ("mức giá #" + row.id)}?</p> :
			<fieldset disabled={mutation.isPending} className="grid gap-3 sm:grid-cols-2">
				{prices ? <>
					<CatalogSelectField label="Áp dụng tại" name="cinema_id" options={scopeNames} value={scope} />
					<CatalogSelectField label="Định dạng phim" name="format" options={options.formats} value={row?.format ?? "2D"} />
					<CatalogSelectField label="Hạng ghế" name="seat_type" options={options.seatTypes} value={row?.seat_type ?? "standard"} />
					<CatalogSelectField label="Ngày áp dụng" name="day_type" options={options.dayTypes} value={row?.day_type ?? "weekday"} />
				</> : <>
					<label className={labelClass}>Tên combo<input required name="name" defaultValue={row?.name} className={fieldClass} /></label>
					<label className={labelClass}>Địa chỉ ảnh<input type="url" name="image_url" defaultValue={row?.image_url ?? ""} className={fieldClass} /></label>
					<label className={labelClass}>Mô tả<textarea name="description" defaultValue={row?.description ?? ""} className={fieldClass} /></label>
					<label className="flex items-center gap-2"><input name="is_active" type="checkbox" defaultChecked={row?.is_active ?? true} />Đang bán</label>
				</>}
				<label className={labelClass}>Giá (VND)<input type="number" name="price" required min="0" max="2147483647" step="1"
					defaultValue={row?.price ?? ""} className={fieldClass} /></label>
			</fieldset>}
		{mutation.isError && !mutation.error.status && !(mutation.error instanceof TypeError) && <p role="alert" className="text-sm text-destructive">{message(mutation.error)}</p>}
		<div className="flex flex-wrap gap-2">
			<Button type="submit" disabled={mutation.isPending} variant={remove ? "destructive" : "default"}>
				{mutation.isPending ? "Đang xử lý…" : remove ? "Xác nhận xóa" : "Lưu"}
			</Button>
			<Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>Hủy</Button>
		</div>
	</form>;
}
