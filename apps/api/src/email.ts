/**
 * Thin wrapper over Resend's HTTP API (a single POST, no SDK needed;
 * consistent with this codebase's preference for a raw fetch over an extra
 * dependency for a one-call integration). The only caller today is
 * notifications.ts's daily digest; kept generic in case anything else here
 * ever needs to send an email.
 */

const RESEND_API_URL = 'https://api.resend.com/emails';

export interface EmailAttachment {
  filename: string;
  /** Base64-encoded content, no `data:` prefix. */
  content: string;
  /**
   * When set, the attachment is inline (referenced from the HTML via
   * `cid:<contentId>`) instead of shown as a downloadable attachment.
   * Deliberately not a `data:` URI in the HTML itself: several clients
   * (Gmail included) strip or distrust inline base64 images, since that's
   * also how spam/phishing mail commonly embeds images to dodge
   * URL-based scanning; a real CID attachment is the standard, trusted
   * mechanism.
   */
  contentId?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Extra email headers, e.g. List-Unsubscribe; mail providers weigh
   * these when deciding spam vs. inbox for recurring/digest-style mail. */
  headers?: Record<string, string>;
  attachments?: EmailAttachment[];
}

/** Names which of the two required settings are missing on this server, or
 * null when sending is configured. Never reveals a value. Lets a caller (the
 * "send me a test digest" action) say exactly what's wrong, where a real
 * sweep only logs a warning nobody sees. */
export function emailConfigProblem(): string | null {
  const missing = [
    !process.env.RESEND_API_KEY ? 'RESEND_API_KEY' : null,
    !process.env.NOTIFICATION_EMAIL_FROM ? 'NOTIFICATION_EMAIL_FROM' : null,
  ].filter((v): v is string => v !== null);
  return missing.length > 0 ? `Email isn't configured on the server: ${missing.join(' and ')} not set.` : null;
}

export type SendEmailResult = { ok: true } | { ok: false; reason: string };

/** Sends one email. `false` (not a throw) on any failure: misconfiguration,
 * a Resend-side error, or a network blip; so a caller sweeping many users
 * can log and move on to the next one rather than losing the whole run
 * over one bad send. Logs loudly either way, the same "best-effort but
 * never silent" posture cache.ts's cacheReport established. */
export async function sendEmail(message: EmailMessage): Promise<boolean> {
  return (await sendEmailWithResult(message)).ok;
}

/** Same as sendEmail, but says why it failed (Resend's own error text, or
 * the missing configuration) instead of collapsing to a boolean. */
export async function sendEmailWithResult(message: EmailMessage): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFICATION_EMAIL_FROM;
  if (!apiKey || !from) {
    console.warn('[email] RESEND_API_KEY / NOTIFICATION_EMAIL_FROM not configured; skipping send to', message.to);
    return { ok: false, reason: emailConfigProblem() ?? 'Email is not configured.' };
  }

  try {
    const res = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        headers: message.headers,
        attachments: message.attachments?.map((a) => ({
          filename: a.filename,
          content: a.content,
          content_id: a.contentId,
        })),
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error(`[email] send to ${message.to} failed: ${res.status} ${detail}`);
      return { ok: false, reason: `Resend rejected the send (HTTP ${res.status}): ${detail.slice(0, 300)}` };
    }
    return { ok: true };
  } catch (err) {
    console.error(`[email] send to ${message.to} threw`, err);
    return { ok: false, reason: `Could not reach Resend: ${err instanceof Error ? err.message : String(err)}` };
  }
}
