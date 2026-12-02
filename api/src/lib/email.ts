// sendEmail (README §3): one function for every email (sign-in links, invites, codes).
//
//   SMTP_HOST set     → sent for real over SMTP (e.g. Gmail with an App Password)
//   test              → kept in memory for assertions
//   development       → printed to the console and kept for the desktop Mailbox
//   production, no SMTP → dropped with a warning (bodies hold sign-in links: never logged)
import nodemailer, { type Transporter } from 'nodemailer';

export type Email = { to: string; subject: string; text: string };
export type SentEmail = Email & { at: string };

const MAX_KEPT = 100;
const outbox: SentEmail[] = [];
let transport: Transporter | null | undefined;

function smtp(): Transporter | null {
  if (transport !== undefined) return transport;
  const host = process.env.SMTP_HOST;
  if (!host) return (transport = null);
  const port = Number(process.env.SMTP_PORT ?? 465);
  transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' } : undefined,
  });
  return transport;
}

export async function sendEmail(email: Email): Promise<void> {
  const env = process.env.NODE_ENV;
  if (env === 'test') {
    outbox.push({ ...email, at: new Date().toISOString() });
    return;
  }
  const t = smtp();
  if (t) {
    await t.sendMail({ from: process.env.EMAIL_FROM ?? process.env.SMTP_USER, to: email.to, subject: email.subject, text: email.text });
    return;
  }
  if (env === 'production') {
    console.warn(`[email] no email provider configured (set SMTP_HOST); dropped "${email.subject}"`);
    return;
  }
  outbox.push({ ...email, at: new Date().toISOString() });
  if (outbox.length > MAX_KEPT) outbox.splice(0, outbox.length - MAX_KEPT);
  console.log(`\n[email] to=${email.to}\nsubject: ${email.subject}\n${email.text}\n`);
}

/** Emails sent so far (tests, and the local desktop Mailbox). */
export function sentEmails(): readonly SentEmail[] {
  return outbox;
}
export function clearSentEmails() {
  outbox.length = 0;
}
