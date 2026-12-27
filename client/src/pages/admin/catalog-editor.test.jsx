// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CatalogEditor } from "./catalog-editor";
import { AdminToaster } from "@/components/ui/admin-toaster";
import { toast } from "sonner";

afterEach(() => { toast.dismiss(); cleanup(); });
function setup(path, selection, adminRequest = vi.fn().mockResolvedValue({})) {
	const onClose = vi.fn();
	const client = new QueryClient();
	render(<QueryClientProvider client={client}><CatalogEditor path={path} selection={selection}
		adminRequest={adminRequest} options={{ formats: { "2D": "2D" }, seatTypes: { vip: "VIP" },
			dayTypes: { weekend: "Cuối tuần" }, cinemas: { 7: "Rạp test" } }}
		onClose={onClose} onDeleted={() => {}} /><AdminToaster /></QueryClientProvider>);
	return { adminRequest, onClose };
}

it("creates a cinema price in integer VND using the selected dimensions", async () => {
	const { adminRequest } = setup("/ticket-prices", { action: "create" });
	fireEvent.change(screen.getByLabelText("Áp dụng tại").nextElementSibling, { target: { value: "7" } });
	fireEvent.change(screen.getByLabelText("Giá (VND)"), { target: { value: "80000" } });
	fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
	await waitFor(() => expect(adminRequest).toHaveBeenCalledWith("/ticket-prices", { method: "POST", body:
		{ cinema_id: 7, format: "2D", seat_type: "vip", day_type: "weekend", price: 80000 } }));
});

const combo = { id: 3, name: "Combo đôi", description: null, image_url: null, price: 50000, is_active: true };

it("rejects a blank combo name and patches only edited fields", async () => {
	const { adminRequest } = setup("/combos", { action: "edit", row: combo });
	fireEvent.change(screen.getByLabelText("Tên combo"), { target: { value: "   " } });
	fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
	expect((await screen.findByRole("alert")).textContent).toContain("nhập tên");
	expect(adminRequest).not.toHaveBeenCalled();
	fireEvent.change(screen.getByLabelText("Tên combo"), { target: { value: combo.name } });
	fireEvent.click(screen.getByRole("checkbox", { name: "Đang bán" }));
	fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
	await waitFor(() => expect(adminRequest).toHaveBeenCalledWith("/combos/3", { method: "PATCH", body: { is_active: false } }));
});

it("requires confirmation to delete and preserves the form on conflict", async () => {
	const request = vi.fn().mockRejectedValue({ status: 409 });
	const { onClose } = setup("/combos", { action: "delete", row: combo }, request);
	expect(request).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Xác nhận xóa" }));
	await screen.findByText(/Dữ liệu bị trùng hoặc có liên kết/);
	expect(request).toHaveBeenCalledWith("/combos/3", { method: "DELETE" });
	expect(onClose).not.toHaveBeenCalled();
});
