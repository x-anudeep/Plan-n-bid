// sendEmail (README §3): one function, so SMTP or an email API can be added later.
// Development prints the email to the console (that's how you get sign-in links and
// codes locally). Tests collect emails in memory. Production never logs the body,
// because it holds sign-in links and codes.
export type Email = { to: string; subject: string; text: string };

const outbox: Email[] = [];

export async function sendEmail(email: Email): Promise<void> {
  const env = process.env.NODE_ENV;
  if (env === 'test') {
    outbox.push(email);
    return;
  }
  if (env === 'production') {
    // TODO(sprint 2): send through the email provider. Never log the body here.
    console.warn(`[email] no email provider configured; dropped "${email.subject}"`);
    return;
  }
  outbox.push(email);
  console.log(`\n[email] to=${email.to}\nsubject: ${email.subject}\n${email.text}\n`);
}

/** Tests: emails sent so far. */
export function sentEmails(): readonly Email[] {
  return outbox;
}
export function clearSentEmails() {
  outbox.length = 0;
}
