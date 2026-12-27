// Reads the emails the notification service delivered to Mailpit (docker-compose.yml).
const mailpitUrl = () => (process.env.E2E_MAILPIT_URL || "http://127.0.0.1:8025").replace(/\/+$/, "");

async function mailpit(path) {
  const response = await fetch(`${mailpitUrl()}/api/v1${path}`);
  if (!response.ok) throw new Error(`Mailpit answered ${response.status} for ${path}`);
  return response.json();
}

/** Summaries of the messages sent to `email`, newest first. */
export async function messagesTo(email) {
  const { messages } = await mailpit(`/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  return messages;
}

/**
 * Waits until `email` has received `count` messages and returns the newest one with
 * its HTML and text bodies. Emails are sent in the background, so this polls.
 */
export async function waitForEmail(email, { count = 1, timeout = 15_000 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const messages = await messagesTo(email);
    if (messages.length >= count) return mailpit(`/message/${messages[0].ID}`);
    if (Date.now() > deadline) {
      throw new Error(`Expected ${count} email(s) to ${email} within ${timeout} ms, got ${messages.length}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** The verification link of an email, as an absolute URL. */
export function verificationLink(message) {
  const match = /href="([^"]*\/verify-email\?token=[^"]+)"/.exec(message.HTML ?? "");
  if (!match) throw new Error(`No verification link in "${message.Subject}"`);
  return new URL(match[1].replaceAll("&amp;", "&"));
}
