// STAND-IN for Person A's sendEmail (README §3): logs to the console in development.
export type Email = { to: string; subject: string; text: string };

const outbox: Email[] = [];

export async function sendEmail(email: Email): Promise<void> {
  outbox.push(email);
  if (process.env.NODE_ENV !== 'test') console.log(`\n[email] to=${email.to}\nsubject: ${email.subject}\n${email.text}\n`);
}

/** Tests: emails sent so far. */
export function sentEmails(): readonly Email[] {
  return outbox;
}
export function clearSentEmails() {
  outbox.length = 0;
}
