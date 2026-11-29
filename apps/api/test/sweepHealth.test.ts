import test from 'node:test';
import assert from 'node:assert/strict';

import { buildFailureAlert, hintFor, shouldAlert, summarizeSweep, type TickerOutcome } from '../src/sweepHealth.ts';
import { calendarDateInZone } from '../src/zonedTime.ts';

const ok = (ticker: string): TickerOutcome => ({ ticker, ok: true });
const bad = (ticker: string, stage = 'analysis', reason = 'provider-error', error = '401 invalid x-api-key'): TickerOutcome => ({
  ticker, ok: false, stage, reason, error,
});

// --- summarizeSweep / shouldAlert ---

test('summarizes counts and keeps each failure with its stage, reason and error', () => {
  const s = summarizeSweep([ok('NVDA'), bad('MU'), bad('GOOG', 'capture', 'chart-not-found', '')]);
  assert.equal(s.total, 3);
  assert.equal(s.ok, 1);
  assert.equal(s.failed, 2);
  assert.deepEqual(s.failures[0], { ticker: 'MU', stage: 'analysis', reason: 'provider-error', error: '401 invalid x-api-key' });
});

test('the Nov 20-28 outage (every ticker failing) alerts', () => {
  const s = summarizeSweep(Array.from({ length: 11 }, (_, i) => bad(`T${i}`)));
  assert.equal(shouldAlert(s), true);
});

test('one flaky ticker out of eleven does not alert', () => {
  assert.equal(shouldAlert(summarizeSweep([bad('MU', 'capture', 'studies-not-rendered', ''), ...Array.from({ length: 10 }, (_, i) => ok(`T${i}`))])), false);
});

test('the threshold is half: 5 of 11 is quiet, 6 of 11 alerts', () => {
  const mk = (failed: number) => summarizeSweep([...Array.from({ length: failed }, (_, i) => bad(`F${i}`)), ...Array.from({ length: 11 - failed }, (_, i) => ok(`G${i}`))]);
  assert.equal(shouldAlert(mk(5)), false);
  assert.equal(shouldAlert(mk(6)), true);
});

test('an empty sweep (nothing watchlisted) never alerts', () => {
  assert.equal(shouldAlert(summarizeSweep([])), false);
});

// --- hints ---

test('recognizes the invalid Claude key signature seen in production', () => {
  assert.match(hintFor({ stage: 'analysis', reason: 'provider-error', error: '401 {"type":"authentication_error","message":"invalid x-api-key"}' }) ?? '', /VLM_API_KEY/);
});

test('recognizes an expired TradingView session, missing studies, and out-of-credit', () => {
  assert.match(hintFor({ stage: 'capture', reason: 'not-authenticated', error: '' }) ?? '', /TradingView session/);
  assert.match(hintFor({ stage: 'capture', reason: 'chart-not-found', error: '' }) ?? '', /indicators/);
  assert.match(hintFor({ stage: 'analysis', reason: 'provider-error', error: 'Your credit balance is too low' }) ?? '', /credit/);
});

test('no hint for a failure it does not recognize', () => {
  assert.equal(hintFor({ stage: 'capture', reason: 'weird', error: 'something else' }), null);
});

// --- alert email ---

test('groups identical failures into one line with the ticker list and the fix', () => {
  const summary = summarizeSweep([...Array.from({ length: 3 }, (_, i) => bad(`T${i}`)), ok('X')]);
  const alert = buildFailureAlert(summary, '2026-11-24', 'https://app.example.com/');
  assert.equal(alert.subject, '[ALERT] Stock Analysis Dailies: 3 of 4 tickers failed (2026-11-24)');
  assert.match(alert.text, /3x analysis\/provider-error: 401 invalid x-api-key \(T0, T1, T2\)/);
  assert.match(alert.text, /VLM_API_KEY/);
  assert.match(alert.text, /https:\/\/app\.example\.com\/watchlist/);
  assert.equal((alert.text.match(/analysis\/provider-error/g) ?? []).length, 1, 'one grouped line, not three');
});

test('different failure kinds stay separate, most common first', () => {
  const summary = summarizeSweep([bad('A', 'capture', 'timeout', ''), bad('B'), bad('C'), ok('D')]);
  const alert = buildFailureAlert(summary, '2026-11-24');
  assert.ok(alert.text.indexOf('2x analysis/provider-error') < alert.text.indexOf('1x capture/timeout'));
});

test('escapes HTML in an error message', () => {
  const alert = buildFailureAlert(summarizeSweep([bad('A', 'capture', 'unknown', '<script>x</script>')]), '2026-11-24');
  assert.doesNotMatch(alert.html, /<script>/);
});

// --- calendarDateInZone ---

test('a sweep finishing just past midnight UTC is still the New York day it ran on', () => {
  // 2026-11-24 00:30 UTC is 2026-11-23 19:30 in New York (EST).
  assert.equal(calendarDateInZone(new Date('2026-11-24T00:30:00Z'), 'America/New_York'), '2026-11-23');
  assert.equal(calendarDateInZone(new Date('2026-11-24T12:00:00Z'), 'America/New_York'), '2026-11-24');
});
