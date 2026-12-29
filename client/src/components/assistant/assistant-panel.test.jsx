// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AssistantLauncher } from "./assistant-launcher";
import { MAX_MESSAGE_LENGTH, MAX_REPLY_LENGTH, historyForRequest, replySegments } from "./assistant-chat";
import AssistantPanel, { ReplyText } from "./assistant-panel";

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function renderWithProviders(ui) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => { vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("gửi câu hỏi kèm lịch sử và hiển thị câu trả lời có link đặt vé", async () => {
  fetch.mockResolvedValueOnce(jsonResponse(200, { reply: "Tối nay có Phim A lúc 19:30: /showtimes/42/seats" }));
  renderWithProviders(<AssistantPanel onClose={() => {}} />);

  const input = screen.getByRole("textbox", { name: "Câu hỏi cho trợ lý" });
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "  Tối nay có phim gì?  " } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi" }));

  const log = screen.getByRole("log", { name: "Hội thoại với trợ lý" });
  expect(within(log).getByText("Tối nay có phim gì?")).toBeTruthy();
  expect(within(log).getByRole("status").textContent).toContain("Trợ lý đang soạn tin nhắn…");
  expect(screen.getByRole("button", { name: "Gửi câu hỏi" }).disabled).toBe(true);
  const link = await within(log).findByRole("link", { name: "Đặt vé suất này" });
  expect(link.getAttribute("href")).toBe("/showtimes/42/seats");
  expect(input.value).toBe("");
  expect(within(log).queryByRole("status")).toBeNull();

  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe("/api/assistant/chat");
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body)).toEqual({ messages: [{ role: "user", content: "Tối nay có phim gì?" }] });
});

it("hiển thị thông báo lỗi của máy chủ khi trợ lý chưa bật hoặc quá tải", async () => {
  fetch.mockResolvedValueOnce(jsonResponse(503, { error: "Trợ lý ảo chưa được bật trên hệ thống.", code: "ASSISTANT_UNAVAILABLE" }));
  renderWithProviders(<AssistantPanel onClose={() => {}} />);

  fireEvent.click(screen.getByRole("button", { name: "Chính sách hủy vé thế nào?" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Trợ lý ảo chưa được bật trên hệ thống.");
  expect(JSON.parse(fetch.mock.calls[0][1].body).messages.at(-1).content).toBe("Chính sách hủy vé thế nào?");
});

it("không gửi câu hỏi rỗng, giới hạn độ dài và gửi bằng phím Enter", async () => {
  fetch.mockResolvedValue(jsonResponse(200, { reply: "Dạ có." }));
  renderWithProviders(<AssistantPanel onClose={() => {}} />);
  const input = screen.getByRole("textbox", { name: "Câu hỏi cho trợ lý" });

  expect(input.getAttribute("maxlength")).toBe(String(MAX_MESSAGE_LENGTH));
  expect(screen.getByRole("button", { name: "Gửi câu hỏi" }).disabled).toBe(true);
  fireEvent.change(input, { target: { value: "   " } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(fetch).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "Có ghế đôi không?" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(await screen.findByText("Dạ có.")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("chỉ biến đường dẫn đặt vé thành link, không render HTML từ mô hình", () => {
  const { container } = render(<MemoryRouter><p><ReplyText text={'<img src=x onerror=alert(1)> xem /movies hoặc /showtimes/7/seats'} /></p></MemoryRouter>);
  expect(container.querySelector("img")).toBeNull();
  expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
  const links = container.querySelectorAll("a");
  expect(links).toHaveLength(1);
  expect(links[0].getAttribute("href")).toBe("/showtimes/7/seats");
});

it("nút nổi mở và đóng khung trợ lý, phím Escape trả focus về nút", async () => {
  renderWithProviders(<AssistantLauncher />);
  const launcher = screen.getByRole("button", { name: "Mở trợ lý ảo" });
  expect(launcher.getAttribute("aria-expanded")).toBe("false");

  fireEvent.click(launcher);
  const dialog = await screen.findByRole("dialog", { name: "Trợ lý ảo StarReel" });
  expect(launcher.getAttribute("aria-expanded")).toBe("true");

  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(launcher);
  expect(launcher.getAttribute("aria-label")).toBe("Mở trợ lý ảo");
});

it("replySegments turns Markdown into bold text, bullets and booking links", () => {
  expect(replySegments("## Lịch chiếu\n- **Phim A** lúc 19:00 /showtimes/7/seats\n* *nghiêng* và ** lẻ")).toEqual([
    { type: "text", value: "Lịch chiếu\n• " },
    { type: "bold", value: "Phim A" },
    { type: "text", value: " lúc 19:00 " },
    { type: "link", value: "/showtimes/7/seats" },
    { type: "text", value: "\n• nghiêng và  lẻ" },
  ]);
  render(<MemoryRouter><p data-testid="reply"><ReplyText text={"**<b>x</b>** ok"} /></p></MemoryRouter>);
  const reply = screen.getByTestId("reply");
  expect(reply.querySelector("strong").textContent).toBe("<b>x</b>");
  expect(reply.querySelector("b")).toBeNull();
});

it("historyForRequest keeps the last messages and trims long replies", () => {
  const long = "a".repeat(MAX_REPLY_LENGTH + 50);
  const history = [
    ...Array.from({ length: 11 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` })),
    { role: "assistant", content: long },
    { role: "user", content: "100k xem được suất nào?" },
  ];
  const sent = historyForRequest(history);
  expect(sent).toHaveLength(10);
  expect(sent.at(-2).content).toHaveLength(MAX_REPLY_LENGTH);
  expect(sent.at(-1).content).toBe("100k xem được suất nào?");
});
