import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';
import test from 'node:test';
import { openAccounts } from '../../../../app/Models/AccountStore.mjs';
import { sharedIdentity } from '../../../../app/Services/ShardLink.mjs';
import { loadConfiguration } from '../../../../config/app.mjs';
import { freshDatabase } from '../../../../tests/Support/fresh-database.mjs';
import { serve } from '../../../../tests/Support/http.mjs';
import { createExternalDirectory } from '../../integrations/ExternalDirectory.mjs';

const token = 'fixture-read-token';

test('directory settings allow only HTTPS in production and never accept inline credentials', () => {
  assert.equal(createExternalDirectory(), null);
  assert.throws(() => createExternalDirectory({ directoryUrl: 'https://directory.example.test/lookup' }), /GATE_TURNSTILE_DIRECTORY_TOKEN/);
  for (const url of ['http://directory.example.test/lookup', 'https://user:pass@directory.example.test/', 'https://directory.example.test/?id=1']) {
    assert.throws(() => createExternalDirectory({ directoryUrl: url, directoryToken: token }), /GATE_TURNSTILE_DIRECTORY_URL/);
  }
  assert.throws(() => createExternalDirectory({ directoryUrl: 'http://127.0.0.1:8000', directoryToken: token }, { production: true }), /HTTPS/);
  assert.ok(createExternalDirectory({ directoryUrl: 'https://directory.example.test/', directoryToken: token }, { production: true }));
});

test('the fixed external lookup rejects redirects, invalid replies, and oversized bodies', async t => {
  let followed = false;
  const origin = await serve(t, (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/redirected') { followed = true; res.writeHead(500).end(); return; }
    const id = url.searchParams.get('id');
    const json = { 'Content-Type': 'application/json' };
    if (id === 'redirect') { res.writeHead(302, { Location: '/redirected' }).end(); return; }
    if (id === 'wrong-id') { res.writeHead(200, json).end('{"id":"different","active":true}'); return; }
    if (id === 'malformed') { res.writeHead(200, json).end('{"active":'); return; }
    if (id === 'not-boolean') { res.writeHead(200, json).end('{"id":"not-boolean","active":"true"}'); return; }
    if (id === 'too-large') { res.writeHead(200, json).end(JSON.stringify({ id, active: true, unused: 'x'.repeat(8192) })); return; }
    res.writeHead(200, json).end(JSON.stringify({ id, active: true }));
  });
  const directory = createExternalDirectory({ directoryUrl: origin + '/lookup', directoryToken: token });
  assert.equal(await directory.active('eligible'), true);
  for (const id of ['redirect', 'wrong-id', 'malformed', 'not-boolean', 'too-large']) assert.equal(await directory.active(id), null, id);
  assert.equal(followed, false);
});

test('the lookup deadline covers both response headers and incomplete bodies', { timeout: 10_000 }, async t => {
  const origin = await serve(t, (req, res) => {
    if (new URL(req.url, 'http://localhost').searchParams.get('id') === 'body') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"id":"body","active":true');
    }
  });
  const directory = createExternalDirectory({ directoryUrl: origin + '/lookup', directoryToken: token });
  assert.deepEqual(await Promise.all([directory.active('headers'), directory.active('body')]), [null, null]);
});

test('linked workers and the main instance must use the same directory settings', async t => {
  const { filename, cleanup } = await freshDatabase();
  t.after(cleanup);
  openAccounts({ filename }).close();
  const secret = randomBytes(32).toString('base64url');
  const url = 'https://directory.example.test/lookup';
  const config = overrides => loadConfiguration({ root: dirname(filename), env: {
    WIRE_DATABASE: filename, WIRE_SECRET: secret, GATE_TURNSTILE_DIRECTORY_URL: url, GATE_TURNSTILE_DIRECTORY_TOKEN: token, ...overrides,
  } });
  const main = await config();
  assert.equal(main.gateTurnstile.directoryUrl, url);
  const expected = await sharedIdentity(main);
  assert.equal(await sharedIdentity(await config()), expected);
  assert.notEqual(await sharedIdentity(await config({ GATE_TURNSTILE_DIRECTORY_TOKEN: 'different-test-token' })), expected);
  assert.notEqual(await sharedIdentity(await config({ GATE_TURNSTILE_DIRECTORY_URL: url + '2' })), expected);
});
