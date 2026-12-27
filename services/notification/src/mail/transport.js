import nodemailer from 'nodemailer';

/** SMTP transport. In development this points at Mailpit (no auth, no TLS). */
export function createTransport(env) {
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    // A send must end well before its claim expires (see notificationRepository.js),
    // otherwise a retry could send the same email again. The defaults are 2 to 10 minutes.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
}

/**
 * Thin wrapper so the rest of the service depends on `mailer.send()` only
 * and tests can pass a fake.
 */
export function createMailer({ transport, from }) {
  const domain = /@([^\s>]+)/.exec(from)?.[1] ?? 'localhost';
  return {
    async send({ to, subject, html, text, attachments, dedupeId }) {
      // The same email keeps the same Message-ID, so a mailbox can drop a second copy.
      const messageId = dedupeId && `<${dedupeId}@${domain}>`;
      const info = await transport.sendMail({ from, to, subject, html, text, attachments, messageId });
      return { messageId: info.messageId };
    },
  };
}
