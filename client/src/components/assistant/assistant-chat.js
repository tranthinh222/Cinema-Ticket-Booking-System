import { ApiError } from "@/lib/api-client";

export const MAX_MESSAGE_LENGTH = 500;
export const MAX_HISTORY = 10;
export const MAX_REPLY_LENGTH = 4000;

/** The last MAX_HISTORY messages, with long assistant replies cut to what the API accepts. */
export function historyForRequest(messages) {
  return messages.slice(-MAX_HISTORY).map((message) => (
    message.role === "assistant" && message.content.length > MAX_REPLY_LENGTH
      ? { ...message, content: message.content.slice(0, MAX_REPLY_LENGTH) }
      : message
  ));
}

/** Text to show when a chat request fails; server messages for the assistant are safe Vietnamese text. */
export function errorMessage(error) {
  if (error instanceof ApiError && typeof error.data?.error === "string") {
    if (error.status === 400) return "Câu hỏi chưa hợp lệ, bạn thử hỏi ngắn gọn hơn nhé.";
    return error.data.error;
  }
  return "Không kết nối được trợ lý, vui lòng thử lại.";
}

// Only booking paths the assistant was given become links; everything else stays plain text.
const BOOKING_PATH = /(\/showtimes\/\d+\/seats)/g;

/**
 * Models often answer in Markdown even when asked not to. Turn the reply into plain
 * segments: **bold** stays bold, headings and list markers are tidied, booking paths
 * become links. The result is rendered as React text, so no HTML from the model is used.
 */
export function replySegments(text) {
  const tidy = String(text)
    .split("\n")
    .map((line) => line
      .replace(/^\s*#{1,6}\s+/, "")
      .replace(/^(\s*)[-*+]\s+/, "$1• "))
    .join("\n");
  const segments = [];
  tidy.split(/\*\*([^*\n]+?)\*\*/g).forEach((piece, index) => {
    if (index % 2 === 1) {
      segments.push({ type: "bold", value: piece });
      return;
    }
    const plain = piece.replace(/(^|[^*\w])\*([^*\n]+?)\*(?=[^*\w]|$)/g, "$1$2").replaceAll("**", "");
    plain.split(BOOKING_PATH).forEach((part, partIndex) => {
      if (partIndex % 2 === 1) segments.push({ type: "link", value: part });
      else if (part) segments.push({ type: "text", value: part });
    });
  });
  return segments;
}
