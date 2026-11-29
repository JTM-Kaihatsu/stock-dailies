import { getSupabaseClient } from './supabaseClient.ts';

export type NotificationOutcome = 'sent' | 'failed' | 'no-events' | 'no-email' | 'not-configured';

export interface NotificationLogEntry {
  /** The sweep's New York calendar date; null for a manual test. */
  runDate: string | null;
  userId: string;
  kind: 'daily' | 'test';
  outcome: NotificationOutcome;
  events?: number;
  tickers?: string[];
  error?: string | null;
}

/** Records what happened to one user's digest, so "why didn't the email
 * arrive" is a database query, not a search through Render's log text.
 * Best-effort like every other write here: a logging failure must never
 * break (or be mistaken for) the send it describes. */
export async function logNotification(entry: NotificationLogEntry): Promise<void> {
  const db = getSupabaseClient();
  if (!db) return;

  try {
    await db.from('notification_log').insert({
      run_date: entry.runDate,
      user_id: entry.userId,
      kind: entry.kind,
      outcome: entry.outcome,
      events: entry.events ?? 0,
      tickers: entry.tickers ?? [],
      error: entry.error ? entry.error.slice(0, 500) : null,
    });
  } catch {
    // Best-effort.
  }
}
