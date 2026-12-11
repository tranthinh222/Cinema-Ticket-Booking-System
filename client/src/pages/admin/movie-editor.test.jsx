// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MovieEditor } from "./movie-editor";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session", () => ({ adminRequest: request }));
afterEach(() => { cleanup(); request.mockReset(); });

function open(movie = null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onSaved = vi.fn();
  render(<QueryClientProvider client={queryClient}><MovieEditor movie={movie} genres={[{ id: 2, name: "Hành động" }]} onClose={vi.fn()} onSaved={onSaved} /></QueryClientProvider>);
  return onSaved;
}

describe("biểu mẫu quản trị phim", () => {
  it("yêu cầu chọn thể loại trước khi tạo và gửi đúng payload API", async () => {
    request.mockResolvedValue({ title: "Phim mới" });
    const onSaved = open();
    fireEvent.change(screen.getByLabelText("Tên phim *"), { target: { value: "Phim mới" } });
    fireEvent.change(screen.getByLabelText(/Mã phim/), { target: { value: "phim-moi" } });
    fireEvent.change(screen.getByLabelText("Thời lượng (phút) *"), { target: { value: "105" } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm phim" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Hãy chọn ít nhất một thể loại.");
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Hành động"));
    fireEvent.click(screen.getByRole("button", { name: "Thêm phim" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/movies", expect.objectContaining({ method: "POST", body: expect.objectContaining({ title: "Phim mới", slug: "phim-moi", duration_minutes: 105, genre_ids: [2] }) })));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it("sửa phim bằng PATCH và giữ thể loại đã chọn", async () => {
    request.mockResolvedValue({ title: "Phim cũ" });
    open({ id: 7, title: "Phim cũ", slug: "phim-cu", duration_minutes: 90, age_rating: "P", status: "now_showing", genres: [{ id: 2 }] });
    expect(screen.getByLabelText("Hành động").checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/movies/7", expect.objectContaining({ method: "PATCH", body: expect.objectContaining({ genre_ids: [2] }) })));
  });
});
