import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminToast } from "@/components/ui/admin-toast";
import { adminRequest } from "@/lib/session";
import { SelectField } from "@/components/ui/select-field";

// Same rules as services/api/src/cinema/schemas.js.
const PHONE_PATTERN = /^(?:0\d{9,10}|1[89]00\d{4,6})$/;
const MAX_ROOM_ROWS = 26;
const MAX_ROOM_COLUMNS = 30;
const hints = {
	phone: "Ví dụ: 0901234567, 02838123456 hoặc 19001234.",
	total_rows: `Từ 1 đến ${MAX_ROOM_ROWS} hàng (A–Z).`,
	total_columns: `Từ 1 đến ${MAX_ROOM_COLUMNS} cột.`,
};

export function CinemaForm({ path, row, room = false, onSaved }) {
	const [mode, setMode] = useState(null);
	const [notice, setNotice] = useState("");
	const hintId = useId();
	const client = useQueryClient();
	const noun = room ? "phòng chiếu" : "cụm rạp";
	const fields = room ? [["name","Tên phòng"],["total_rows","Số hàng"],["total_columns","Số cột"]] :
		[["name","Tên rạp"],["slug","Slug"],["city","Thành phố"],["address","Địa chỉ"],["phone","Điện thoại"]];
	const mutation = useMutation({
		mutationFn: async data => {
			const target = row ? path + "/" + row.id : path;
			if (mode === "delete") return adminRequest(target,{method:"DELETE"});
			const body = {};
			for (const [field] of fields) {
				let value = data.get(field).trim();
				if (!value && field !== "phone") throw new Error("Vui lòng nhập đầy đủ các trường bắt buộc.");
				if (field === "phone" && value) {
					value = value.replace(/[\s.]/g, "");
					if (!PHONE_PATTERN.test(value)) throw new Error("Số điện thoại không hợp lệ. " + hints.phone);
				}
				body[field] = field.startsWith("total_") ? Number(value) : value || null;
			}
			body.is_active = data.has("is_active");
			if (room) {
				body.screen_type = data.get("screen_type");
				body.supports_3d = data.has("supports_3d");
			}
			if (row) for (const key of Object.keys(body)) if (body[key] === row[key]) delete body[key];
			if (!Object.keys(body).length) return false;
			await adminRequest(target,{method:row ? "PATCH":"POST",body});
		},
		onSuccess: async (changed, data) => {
			const action = mode === "delete" ? "Đã xóa" : row ? "Đã cập nhật" : "Đã thêm";
			const name = mode === "delete" ? row?.name : data?.get("name")?.trim();
			const nameIncludesResource = name && (room ? /^phòng(?:\s|$)/i : /^(?:cụm rạp|rạp)(?:\s|$)/i).test(name);
			const subject = name ? `${nameIncludesResource ? "" : `${noun} `}“${name}”` : noun;
			setMode(null);
			if (changed === false) adminToast.info(`Không có thay đổi ở ${noun}.`);
			else {
				adminToast.success(`${action} ${subject}.`);
				onSaved?.();
			}
			await Promise.all([client.invalidateQueries({queryKey:["cinema-setup"]}),client.invalidateQueries({queryKey:["catalog-cinema-names"]})]);
		},
		onError: error => {
			const message = ({400:"Dữ liệu chưa hợp lệ.",403:"Bạn không có quyền thực hiện.",404:"Bản ghi không còn tồn tại.",409:"Dữ liệu bị trùng hoặc đang được sử dụng.",422:"Kích thước phòng không phù hợp sơ đồ ghế (có ghế nằm ngoài số hàng/cột mới)."})[error.status] ?? error.message;
			if (error.status || error instanceof TypeError) adminToast.error(message);
			else setNotice(message);
		},
	});
	function open(next) {setNotice("");setMode(next);}
	if (!mode) return <div className="flex flex-wrap gap-1">
		{row ? <>
			<Button type="button" variant="ghost" aria-label={`Sửa ${row.name}`} onClick={() => open("edit")}><Pencil aria-hidden="true" />Sửa</Button>
			<Button type="button" variant="ghost" aria-label={`Xóa ${row.name}`} className="text-red-700 hover:bg-destructive/10 hover:text-red-800" onClick={() => open("delete")}><Trash2 aria-hidden="true" />Xóa</Button>
		</> : <Button type="button" onClick={() => open("edit")}><Plus aria-hidden="true" data-icon="inline-start" />Thêm {noun}</Button>}
	</div>;
	return <form className="w-full space-y-3 rounded border bg-card p-3" onSubmit={e=>{e.preventDefault();mutation.mutate(new FormData(e.currentTarget));}}>
		<h3 className="font-semibold">{mode==="delete" ? "Xóa "+row.name+"?" : (row ? "Chỉnh sửa " : "Thêm ")+noun}</h3>
		<fieldset disabled={mutation.isPending} className="grid gap-2">
		{mode!=="delete" && <>{fields.map(([key,label])=><label key={key}>{label}<input className="block w-full rounded border p-2" required={key!=="phone"} name={key} defaultValue={row?.[key] ?? ""}
			type={key.startsWith("total_") ? "number" : key === "phone" ? "tel" : "text"} inputMode={key === "phone" ? "tel" : undefined}
			min="1" max={key === "total_rows" ? MAX_ROOM_ROWS : key === "total_columns" ? MAX_ROOM_COLUMNS : undefined}
			pattern={key==="slug" ? "[a-z0-9]+(-[a-z0-9]+)*" : key === "phone" ? "[0-9 .]{8,15}" : undefined}
			title={hints[key]} aria-describedby={hints[key] ? `${hintId}-${key}` : undefined}/>
			{hints[key] && <span id={`${hintId}-${key}`} className="block text-xs text-muted-foreground">{hints[key]}</span>}</label>)}
		{room && <><label>Màn hình<SelectField className="mt-1" name="screen_type" defaultValue={row?.screen_type ?? "standard"}><option value="standard">Thường</option><option value="imax">IMAX</option></SelectField></label>
		<label><input type="checkbox" name="supports_3d" defaultChecked={row?.supports_3d}/> Hỗ trợ 3D</label></>}
		<label><input type="checkbox" name="is_active" defaultChecked={row?.is_active ?? true}/> Đang hoạt động</label></>}
		{notice && <p role="alert">{notice}</p>}
		<div className="flex gap-2"><Button variant={mode==="delete"?"destructive":"default"}>{mutation.isPending?"Đang xử lý…":mode==="delete"?"Xác nhận xóa":"Lưu"}</Button><Button type="button" variant="outline" onClick={()=>setMode(null)}>Hủy</Button></div>
		</fieldset></form>;
}
