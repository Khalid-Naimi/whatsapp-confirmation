import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionWatch } from '../src/services/session-watch.js';
import { createAlerts } from '../src/services/alerts.js';
import { WasenderClient } from '../src/services/wasender-client.js';

const quiet = { log() {}, warn() {}, error() {} };

function setup(statuses, delivered = true) {
  const calls = [];
  const queue = [...statuses];
  const wasenderClient = {
    async getSessionStatus() {
      const next = queue.shift();
      if (next instanceof Error) {
        throw next;
      }
      return next;
    }
  };
  const alert = async (payload) => {
    calls.push(payload);
    return { delivered, deduped: false };
  };
  return { watch: new SessionWatch({ wasenderClient, alert, logger: quiet }), calls };
}

test('connected: no alert', async () => {
  const { watch, calls } = setup(['connected', 'connected']);
  await watch.check();
  await watch.check();
  assert.equal(calls.length, 0);
});

test('one non-connected check alone (a short reconnect) sends nothing', async () => {
  const { watch, calls } = setup(['connecting', 'connected', 'disconnected', 'connected']);
  for (let i = 0; i < 4; i += 1) {
    await watch.check();
  }
  assert.equal(calls.length, 0);
});

test('disconnected twice in a row: one email-only critical alert; back online: one notice', async () => {
  const { watch, calls } = setup(['disconnected', 'disconnected', 'connected', 'connected']);
  await watch.check();
  assert.equal(calls.length, 0);
  await watch.check();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, 'wasender-session-down');
  assert.equal(calls[0].emailOnly, true);
  assert.equal(calls[0].level, 'critical');
  await watch.check();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].key, 'wasender-session-back');
  await watch.check();
  assert.equal(calls.length, 2);
});

test('any status other than connected counts as down (need_scan, logged_out)', async () => {
  const { watch, calls } = setup(['need_scan', 'need_scan']);
  await watch.check();
  await watch.check();
  assert.equal(calls.length, 1);
  assert.match(calls[0].text, /need_scan/u);
});

test('no answer: alert only after 3 in a row, a good answer resets the count', async () => {
  const boom = new Error('timeout');
  const { watch, calls } = setup([boom, boom, 'connected', boom, boom, boom]);
  for (let i = 0; i < 5; i += 1) {
    await watch.check();
  }
  assert.equal(calls.length, 0);
  await watch.check();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, 'wasender-session-unknown');
});

test('an alert that could not be delivered gives no false "back online"', async () => {
  const { watch, calls } = setup(['disconnected', 'disconnected', 'connected'], false);
  await watch.check();
  await watch.check();
  await watch.check();
  assert.equal(calls.length, 1);
});

test('alerts emailOnly skips WhatsApp and uses the email', async () => {
  const whatsapp = [];
  const mails = [];
  const { alert } = createAlerts({
    wasenderClient: { async sendMessage(p) { whatsapp.push(p); } },
    phones: ['+212600000001'],
    mailService: { async send(m) { mails.push(m); } },
    mailTo: 'team@example.com',
    logger: quiet
  });
  const outcome = await alert({ key: 'k', text: 'down', emailOnly: true });
  assert.equal(whatsapp.length, 0);
  assert.equal(mails.length, 1);
  assert.equal(outcome.via, 'email');
});

test('WasenderClient.getSessionStatus reads the status, lower case, with the bearer token', async () => {
  let seen;
  const client = new WasenderClient({
    baseUrl: 'https://example.com/api',
    apiToken: 'tok',
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return { ok: true, status: 200, async json() { return { status: 'DISCONNECTED' }; } };
    }
  });
  assert.equal(await client.getSessionStatus(), 'disconnected');
  assert.equal(seen.url, 'https://example.com/api/status');
  assert.equal(seen.init.headers.Authorization, 'Bearer tok');
});

test('WasenderClient.getSessionStatus throws when Wasender refuses', async () => {
  const client = new WasenderClient({
    baseUrl: 'https://example.com/api',
    apiToken: 'tok',
    fetchImpl: async () => ({ ok: false, status: 401, async json() { return { message: 'bad token' }; } })
  });
  await assert.rejects(() => client.getSessionStatus());
});
