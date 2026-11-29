import { emailConfigProblem, sendEmailWithResult } from './email.ts';
import { getUsersWithEmailOnSignal } from './notificationPrefs.ts';
import { getUserEmail } from './notifications.ts';
import { getSupabaseClient } from './supabaseClient.ts';

/** What one ticker's attempt in the daily sweep came to. */
export interface TickerOutcome {
  ticker: string;
  ok: boolean;
  stage?: string;
  reason?: string;
  /** First line of the underlying error, trimmed; enough to recognize an
   * auth or billing problem at a glance. */
  error?: string;
}

export interface SweepFailure {
  ticker: string;
  stage: string;
  reason: string;
  error: string;
}

export interface SweepSummary {
  total: number;
  ok: number;
  failed: number;
  failures: SweepFailure[];
}

/** A sweep is "broken" when at least this fraction of its tickers failed.
 * One or two flaky captures (which the capture retry mostly absorbs) are
 * normal and shouldn't page anyone; a systemic problem (a bad API key, a
 * logged-out TradingView session, an under-resourced host) fails nearly
 * everything at once. */
export const ALERT_FAILURE_FRACTION = 0.5;

export function summarizeSweep(outcomes: readonly TickerOutcome[]): SweepSummary {
  const failures: SweepFailure[] = outcomes
    .filter((o) => !o.ok)
    .map((o) => ({ ticker: o.ticker, stage: o.stage ?? 'unknown', reason: o.reason ?? 'unknown', error: o.error ?? '' }));
  return { total: outcomes.length, ok: outcomes.length - failures.length, failed: failures.length, failures };
}

export function shouldAlert(summary: SweepSummary): boolean {
  return summary.total > 0 && summary.failed / summary.total >= ALERT_FAILURE_FRACTION;
}

/** A plain-language pointer for the failure signatures we've actually hit,
 * so the alert says what to fix, not just that something broke. */
export function hintFor(failure: Pick<SweepFailure, 'stage' | 'reason' | 'error'>): string | null {
  const text = `${failure.reason} ${failure.error}`.toLowerCase();
  if (/authentication_error|invalid x-api-key|\b401\b/.test(text)) {
    return 'The Claude API key (VLM_API_KEY on Render) looks invalid or revoked. Set a valid key and redeploy.';
  }
  if (/credit balance|billing|insufficient/.test(text)) {
    return 'The Anthropic account looks out of credit. Check billing in the Anthropic console.';
  }
  if (failure.reason === 'not-authenticated') {
    return 'The TradingView session has expired. Log in again and update the saved session.';
  }
  if (failure.reason === 'chart-not-found') {
    return 'The chart loaded without the expected indicators: a missing layout, a logged-out session, or an under-resourced host.';
  }
  if (failure.reason === 'provider-unavailable') {
    return 'Anthropic appears to be having an outage. Check status.claude.com.';
  }
  return null;
}

export interface FailureAlert {
  subject: string;
  text: string;
  html: string;
}

/** Groups the failures by (stage, reason, error) so a systemic problem reads
 * as one line ("11 x analysis/provider-error: 401 invalid x-api-key"), not
 * eleven. Pure; the caller supplies the recipient. */
export function buildFailureAlert(summary: SweepSummary, runDate: string, appUrl?: string | null): FailureAlert {
  const groups = new Map<string, { failure: SweepFailure; tickers: string[] }>();
  for (const f of summary.failures) {
    const key = `${f.stage}|${f.reason}|${f.error}`;
    const group = groups.get(key) ?? { failure: f, tickers: [] };
    group.tickers.push(f.ticker);
    groups.set(key, group);
  }

  const lines = [...groups.values()]
    .sort((a, b) => b.tickers.length - a.tickers.length)
    .map(({ failure, tickers }) => {
      const hint = hintFor(failure);
      const detail = failure.error ? `: ${failure.error}` : '';
      return {
        text: `- ${tickers.length}x ${failure.stage}/${failure.reason}${detail} (${tickers.join(', ')})${hint ? `\n  What to do: ${hint}` : ''}`,
        html: `<li><b>${tickers.length}&times; ${failure.stage}/${failure.reason}</b>${detail ? ` &mdash; ${escapeHtml(detail.slice(2))}` : ''}<br><span style="color:#666">${tickers.join(', ')}</span>${hint ? `<br><i>What to do:</i> ${escapeHtml(hint)}` : ''}</li>`,
      };
    });

  const headline = `${summary.failed} of ${summary.total} tickers failed in the ${runDate} sweep.`;
  const footer = 'The watchlist is showing older data until this is fixed. You get this alert once per failing sweep.';
  const link = appUrl ? `${appUrl.replace(/\/$/, '')}/watchlist` : null;

  return {
    subject: `[ALERT] Stock Analysis Dailies: ${summary.failed} of ${summary.total} tickers failed (${runDate})`,
    text: [headline, '', ...lines.map((l) => l.text), '', footer, ...(link ? [link] : [])].join('\n'),
    html: `<p>${headline}</p><ul>${lines.map((l) => l.html).join('')}</ul><p style="color:#888;font-size:12px">${footer}</p>${link ? `<p><a href="${link}">Open the watchlist</a></p>` : ''}`,
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Who gets the alert: ALERT_EMAIL_TO (comma-separated) when set; otherwise
 * the accounts that opted into the watchlist digest, so the alert works with
 * no extra setup (another missing setting is exactly how the digest failed
 * silently before). Single-owner app today; set ALERT_EMAIL_TO if that
 * changes, so ops alerts don't reach ordinary users. */
async function alertRecipients(): Promise<string[]> {
  const explicit = (process.env.ALERT_EMAIL_TO ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (explicit.length > 0) return explicit;

  const userIds = await getUsersWithEmailOnSignal();
  const emails = await Promise.all(userIds.map((id) => getUserEmail(id)));
  return emails.filter((e): e is string => e !== null);
}

/**
 * Called once at the end of a daily sweep: records how it went
 * (sweep_results) and, if most tickers failed, emails an alert. Never
 * throws: reporting on the sweep must not be able to break it.
 */
export async function reportSweep(runDate: string, startedAt: Date, outcomes: readonly TickerOutcome[]): Promise<void> {
  const summary = summarizeSweep(outcomes);
  console.log(`[sweep] ${runDate}: ${summary.ok}/${summary.total} tickers ok${summary.failed > 0 ? `, ${summary.failed} failed` : ''}`);

  let alertSent = false;
  let alertNote: string | null = null;
  try {
    if (shouldAlert(summary)) {
      const configProblem = emailConfigProblem();
      if (configProblem) {
        alertNote = `Alert not sent: ${configProblem}`;
      } else {
        const recipients = await alertRecipients();
        if (recipients.length === 0) {
          alertNote = 'Alert not sent: no recipient (set ALERT_EMAIL_TO, or enable the digest on an account).';
        } else {
          const alert = buildFailureAlert(summary, runDate, process.env.APP_URL);
          const results = await Promise.all(
            recipients.map((to) => sendEmailWithResult({ to, subject: alert.subject, text: alert.text, html: alert.html })),
          );
          alertSent = results.some((r) => r.ok);
          const firstError = results.find((r) => !r.ok);
          alertNote = alertSent ? null : `Alert send failed: ${firstError && !firstError.ok ? firstError.reason : 'unknown'}`;
        }
      }
      if (alertNote) console.error(`[sweep] ${alertNote}`);
    }
  } catch (err) {
    alertNote = `Alert step threw: ${err instanceof Error ? err.message : String(err)}`;
    console.error(`[sweep] ${alertNote}`);
  }

  const db = getSupabaseClient();
  if (!db) return;
  try {
    await db.from('sweep_results').upsert({
      run_date: runDate,
      started_at: startedAt.toISOString(),
      finished_at: new Date().toISOString(),
      tickers_total: summary.total,
      tickers_ok: summary.ok,
      failures: summary.failures,
      alert_sent: alertSent,
      alert_note: alertNote ? alertNote.slice(0, 500) : null,
    });
  } catch {
    // Best-effort.
  }
}
