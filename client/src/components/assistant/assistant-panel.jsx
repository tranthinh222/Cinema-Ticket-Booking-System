import { Fragment, useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router";
import { Bot, SendHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { MAX_MESSAGE_LENGTH, errorMessage, historyForRequest, replySegments } from "./assistant-chat";
import { cn } from "@/lib/utils";

const SUGGESTIONS = ["Tối nay có phim gì?", "Giá vé cuối tuần bao nhiêu?", "Chính sách hủy vé thế nào?"];
const WELCOME = "Xin chào! Mình là Trợ lý StarReel. Bạn muốn tìm phim, suất chiếu, giá vé hay hỏi về chính sách hủy vé?";
/** Renders the reply as text; only **bold** and booking paths get markup (no HTML from the model). */
export function ReplyText({ text }) {
  return replySegments(text).map((segment, index) => {
    if (segment.type === "bold") return <strong key={index} className="font-semibold text-foreground">{segment.value}</strong>;
    if (segment.type === "link") {
      return <Link key={index} to={segment.value} className="font-medium text-primary underline underline-offset-2">Đặt vé suất này</Link>;
    }
    return <Fragment key={index}>{segment.value}</Fragment>;
  });
}

export default function AssistantPanel({ onClose }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const inputRef = useRef(null);
  const logRef = useRef(null);

  const chat = useMutation({
    mutationFn: (history) => api("/assistant/chat", {
      method: "POST",
      body: { messages: historyForRequest(history) },
    }),
    onSuccess: (data) => setMessages((current) => [...current, { role: "assistant", content: data.reply }]),
  });

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    logRef.current?.scrollTo?.({ top: logRef.current.scrollHeight });
  }, [messages, chat.isPending, chat.isError]);

  function send(text) {
    const content = text.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!content || chat.isPending) return;
    const history = [...messages, { role: "user", content }];
    setMessages(history);
    setDraft("");
    chat.mutate(history);
  }

  return (
    <section
      role="dialog"
      aria-label="Trợ lý ảo StarReel"
      onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}
      className="fixed right-3 bottom-20 left-3 z-50 flex max-h-[min(36rem,calc(100svh-7rem))] flex-col overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-2xl shadow-black/50 sm:left-auto sm:w-96"
    >
      <header className="flex items-center gap-2 border-b px-4 py-2">
        <Bot aria-hidden="true" className="size-5 text-primary" />
        <h2 className="flex-1 text-base font-semibold">Trợ lý StarReel</h2>
        <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Đóng trợ lý"><X aria-hidden="true" /></Button>
      </header>

      <div ref={logRef} role="log" aria-live="polite" aria-label="Hội thoại với trợ lý" className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        <p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-3 py-2">{WELCOME}</p>
        {messages.map((message, index) => (
          <p
            key={index}
            className={cn(
              "max-w-[85%] whitespace-pre-line break-words rounded-2xl px-3 py-2",
              message.role === "user"
                ? "ml-auto rounded-tr-sm bg-primary text-primary-foreground"
                : "rounded-tl-sm bg-muted",
            )}
          >
            <span className="sr-only">{message.role === "user" ? "Bạn: " : "Trợ lý: "}</span>
            {message.role === "assistant" ? <ReplyText text={message.content} /> : message.content}
          </p>
        ))}
        {chat.isPending && (
          <div role="status" className="flex w-fit items-center gap-2 rounded-2xl rounded-tl-sm bg-muted px-3 py-2.5 text-muted-foreground">
            <span aria-hidden="true" className="flex items-center gap-1">
              {[0, 150, 300].map((delay) => (
                <span key={delay} style={{ animationDelay: `${delay}ms` }} className="size-2 rounded-full bg-current motion-safe:animate-bounce" />
              ))}
            </span>
            <span className="text-xs">Trợ lý đang soạn tin nhắn…</span>
          </div>
        )}
        {chat.isError && (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">{errorMessage(chat.error)}</p>
        )}
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-2" aria-label="Câu hỏi gợi ý">
            {SUGGESTIONS.map((suggestion) => (
              <button key={suggestion} type="button" onClick={() => send(suggestion)}
                className="min-h-11 cursor-pointer rounded-full border px-3 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                {suggestion}
              </button>
            ))}
          </div>
        )}
      </div>

      <form
        className="flex items-end gap-2 border-t p-3"
        onSubmit={(event) => { event.preventDefault(); send(draft); }}
      >
        <label htmlFor="assistant-input" className="sr-only">Câu hỏi cho trợ lý</label>
        <textarea
          id="assistant-input"
          ref={inputRef}
          rows={1}
          value={draft}
          maxLength={MAX_MESSAGE_LENGTH}
          placeholder="Hỏi về phim, suất chiếu, giá vé…"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send(draft);
            }
          }}
          className="max-h-32 min-h-11 flex-1 resize-none rounded-lg border bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <Button type="submit" size="icon" disabled={!draft.trim() || chat.isPending} aria-label="Gửi câu hỏi">
          <SendHorizontal aria-hidden="true" />
        </Button>
      </form>
      <p className="px-4 pb-2 text-xs text-muted-foreground">Trợ lý dùng AI nên có thể nhầm; hãy kiểm tra lại suất chiếu trước khi đặt vé.</p>
    </section>
  );
}
