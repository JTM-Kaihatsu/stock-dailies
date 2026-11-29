import type {
  DayRangeResponse,
  LotMutationResponse,
  WatchlistMutationResponse,
  TestDigestResponse,
  WatchlistNotificationResponse,
  WatchlistRefreshResponse,
  WatchlistReportResponse,
  WatchlistResponse,
  WatchlistSettings,
} from '@/types/watchlist';
import { apiUrl } from './api.ts';

/** Single-shot; the dashboard reads pre-computed data (populated by the
 * 7am ET sweep or a prior ad-hoc add), no job/poll needed. */
export async function fetchWatchlist(accessToken: string): Promise<WatchlistResponse> {
  const res = await fetch(apiUrl('/api/watchlist'), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.json();
}

/** Returns immediately; the server fires a one-off capture in the
 * background rather than making the caller wait. Poll fetchWatchlist to
 * see it resolve. `settings` seeds the ticker's sensitivity override at
 * add time; omit (or pass app defaults) to use app defaults. */
export async function addTicker(
  accessToken: string,
  ticker: string,
  settings?: WatchlistSettings,
): Promise<WatchlistMutationResponse> {
  const res = await fetch(apiUrl('/api/watchlist'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ ticker, settings }),
  });
  return res.json();
}

export async function removeTicker(accessToken: string, ticker: string): Promise<WatchlistMutationResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}`), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.json();
}

/** Updates an existing watchlist entry's sensitivity override. */
export async function updateWatchlistSettings(
  accessToken: string,
  ticker: string,
  settings: WatchlistSettings,
): Promise<WatchlistMutationResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ settings }),
  });
  return res.json();
}

/** Persists this ticker's last-run scenario/custom Historical Testing
 * settings, so revisiting the ticker's page can restore and auto-rerun it.
 * Independent of the live sensitivity override above (a separate column). */
export async function updateScenarioSettings(
  accessToken: string,
  ticker: string,
  scenarioSettings: Record<string, unknown>,
): Promise<WatchlistMutationResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ scenarioSettings }),
  });
  return res.json();
}

export interface LotInput {
  action: 'buy' | 'sell';
  tradeDate: string;
  shares: number;
  price: number;
}

/** Records a new buy or sell lot for this ticker. */
export async function addPositionLot(accessToken: string, ticker: string, lot: LotInput): Promise<LotMutationResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}/positions`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(lot),
  });
  return res.json();
}

/** Edits an existing lot's fields in place. */
export async function updatePositionLot(
  accessToken: string,
  ticker: string,
  lotId: string,
  lot: LotInput,
): Promise<LotMutationResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}/positions/${encodeURIComponent(lotId)}`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(lot),
  });
  return res.json();
}

export async function deletePositionLot(accessToken: string, ticker: string, lotId: string): Promise<LotMutationResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}/positions/${encodeURIComponent(lotId)}`), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.json();
}

/** Deletes every recorded lot for this ticker. */
export async function clearPositionLots(accessToken: string, ticker: string): Promise<WatchlistMutationResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}/positions`), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.json();
}

/** This day's trading range for the entry-price tooltip. */
export async function fetchDayRange(accessToken: string, ticker: string, date: string): Promise<DayRangeResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}/day-range?date=${encodeURIComponent(date)}`), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.json();
}

/** The full recomputed report for one watchlisted ticker, using that
 * ticker's stored sensitivity override. Powers the single-stock result
 * page. Also doubles as the retry mechanism: a call here that finds no
 * fresh cache attempts a new run itself (rate-limited), so simply loading
 * this ticker's page is what "retrying it" means. */
export async function fetchWatchlistTickerReport(accessToken: string, ticker: string): Promise<WatchlistReportResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}/report`), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.json();
}

/** Triggers a manual, forced re-capture for one watchlisted ticker.
 * Returns immediately; poll `fetchWatchlistTickerReport` until its
 * `retrievedAt` advances. `ok: false` with `reason: 'cooldown'` means the
 * 1h window since the last attempt hasn't elapsed (`refreshAvailableAt`
 * says when it will). */
export async function refreshWatchlistTicker(
  accessToken: string,
  ticker: string,
): Promise<WatchlistRefreshResponse> {
  const res = await fetch(apiUrl(`/api/watchlist/${encodeURIComponent(ticker)}/refresh`), {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.json();
}

/** Whether this account has the whole-watchlist BUY/SELL email digest
 * turned on. One value per user, independent of which tickers are on the
 * list. */
export async function fetchNotificationPrefs(accessToken: string): Promise<WatchlistNotificationResponse> {
  const res = await fetch(apiUrl('/api/watchlist/notifications'), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return res.json();
}

/** Turns the whole-watchlist BUY/SELL email digest on or off. */
export async function setNotificationPrefs(accessToken: string, emailOnSignal: boolean): Promise<WatchlistNotificationResponse> {
  const res = await fetch(apiUrl('/api/watchlist/notifications'), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ emailOnSignal }),
  });
  return res.json();
}

/** Emails the signed-in user a test digest of the watchlist's current
 * BUY/SELL tickers (see sendTestDigest in apps/api/src/notifications.ts);
 * the failure reason says exactly what's wrong when sending isn't set up. */
export async function sendTestDigest(accessToken: string): Promise<TestDigestResponse> {
  try {
    const res = await fetch(apiUrl('/api/watchlist/notifications/test'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return await res.json();
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'Network error' };
  }
}

/** Persists a drag-reordered watchlist: `tickers` is the full desired
 * order. */
export async function reorderWatchlist(accessToken: string, tickers: string[]): Promise<WatchlistMutationResponse> {
  const res = await fetch(apiUrl('/api/watchlist/order'), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ tickers }),
  });
  return res.json();
}
