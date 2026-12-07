import "server-only";
import { serverEnv } from "@/lib/env";

export type OutgoingEmail = {
  /** One address, or several: a client's addresses all get the same email, in one send. */
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
};

export type EmailOutcome =
  | { status: "sent" }
  /** Email is not configured (no API key), so nothing was sent. */
  | { status: "skipped" }
  | { status: "failed"; reason: string };

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;
/** Resend accepts up to 50 addresses in one email. */
const MAX_RECIPIENTS = 50;

/** The addresses an email goes to: trimmed, lowercased, without repeats or blanks. */
export function recipientList(to: string | string[]): string[] {
  const seen = new Set<string>();
  for (const address of Array.isArray(to) ? to : [to]) {
    const clean = address.trim().toLowerCase();
    if (clean) seen.add(clean);
  }
  return [...seen].slice(0, MAX_RECIPIENTS);
}

/**
 * Sends one email through Resend. Never throws: callers get an outcome to log,
 * because a mail outage must not break the request that triggered the email.
 */
export async function sendEmail(email: OutgoingEmail): Promise<EmailOutcome> {
  const { RESEND_API_KEY, EMAIL_FROM } = serverEnv();
  const to = recipientList(email.to);
  if (to.length === 0) return { status: "failed", reason: "No recipient address." };
  if (!RESEND_API_KEY || !EMAIL_FROM) {
    console.info(`[email] Not configured. Skipped "${email.subject}" to ${to.join(", ")}.`);
    return { status: "skipped" };
  }

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        reply_to: email.replyTo,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return { status: "sent" };

    const detail = (await response.text()).slice(0, 300);
    return { status: "failed", reason: `Resend responded ${response.status}: ${detail}` };
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
}
