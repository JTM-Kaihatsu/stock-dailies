import test from 'node:test';
import assert from 'node:assert/strict';

import { emailConfigProblem, sendEmailWithResult } from '../src/email.ts';

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const saved = { RESEND_API_KEY: process.env.RESEND_API_KEY, NOTIFICATION_EMAIL_FROM: process.env.NOTIFICATION_EMAIL_FROM };
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return Promise.resolve(fn()).finally(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

test('no problem reported when both settings are present', () =>
  withEnv({ RESEND_API_KEY: 'k', NOTIFICATION_EMAIL_FROM: 'a@b.c' }, () => {
    assert.equal(emailConfigProblem(), null);
  }));

test('names the missing sender address when only the key is set (the Render situation)', () =>
  withEnv({ RESEND_API_KEY: 'k', NOTIFICATION_EMAIL_FROM: undefined }, () => {
    const problem = emailConfigProblem();
    assert.match(problem ?? '', /NOTIFICATION_EMAIL_FROM/);
    assert.doesNotMatch(problem ?? '', /RESEND_API_KEY/);
  }));

test('names both when neither is set, and never includes a value', () =>
  withEnv({ RESEND_API_KEY: undefined, NOTIFICATION_EMAIL_FROM: undefined }, () => {
    assert.match(emailConfigProblem() ?? '', /RESEND_API_KEY and NOTIFICATION_EMAIL_FROM/);
  }));

test('sendEmailWithResult explains a missing config instead of failing silently', () =>
  withEnv({ RESEND_API_KEY: undefined, NOTIFICATION_EMAIL_FROM: undefined }, async () => {
    const result = await sendEmailWithResult({ to: 'x@y.z', subject: 's', html: 'h', text: 't' });
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.reason, /isn't configured/);
  }));
