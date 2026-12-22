import nodemailer from 'nodemailer';

/** SMTP transport. In development this points at Mailpit (no auth, no TLS). */
export function createTransport(env) {
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
}

/**
 * Thin wrapper so the rest of the service depends on `mailer.send()` only
 * and tests can pass a fake.
 */
export function createMailer({ transport, from }) {
  return {
    async send({ to, subject, html, text, attachments }) {
      const info = await transport.sendMail({ from, to, subject, html, text, attachments });
      return { messageId: info.messageId };
    },
  };
}
