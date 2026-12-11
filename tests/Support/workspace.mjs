import assert from 'node:assert/strict';
import { openAccounts } from '../../../../app/Models/AccountStore.mjs';
import { createStarterApp } from '../../../../bootstrap/app.mjs';
import { freshDatabase } from '../../../../tests/Support/fresh-database.mjs';
import { attr, serve, update } from '../../../../tests/Support/http.mjs';

export const gatesPath = '/admin/gate-turnstile';

export async function workspace(t, options = {}) {
  const { filename, cleanup } = await freshDatabase();
  let store, app;
  t.after(async () => { app?.close(); store?.close(); await cleanup(); });
  store = openAccounts({ filename, now: options.clock });
  function add(name, administrator = false) {
    const user = store.register({ name, email: `${name.toLowerCase()}@example.test`, hash: 'not-a-password' });
    store.verifyEmail(store.issueToken(user.id, 'verify'), user.id);
    if (administrator) store.grantAdmin(user.id, user.email);
    return { ...user, token: store.startSession(user.id).token };
  }
  const admin = add('Operator', true), member = add('Member');
  app = createStarterApp({ database: filename, ...options });
  const base = await serve(t, app.handler());
  return { base, filename, admin, member, store, add,
    async visit(path = gatesPath, user = admin) {
      const auth = user ? `wire_auth=${user.token}` : '';
      const response = await fetch(base + path, { headers: { cookie: auth }, redirect: 'manual' });
      const text = await response.text();
      return { response, text, cookie: [auth, ...response.headers.getSetCookie().map(value => value.split(';')[0])].filter(Boolean).join('; '),
        snapshot: attr(text, 'wire:snapshot'), csrf: attr(text, 'wire:csrf') };
    },
  };
}

export async function act(base, page, method, fields = {}, args = []) {
  assert.ok(page.snapshot && page.csrf, 'expected a rendered Wire Node component');
  const response = await update(base, page, [{ snapshot: page.snapshot, updates: Object.entries(fields), calls: [{ method, args }] }]);
  assert.equal(response.status, 200);
  const [result] = (await response.json()).components;
  return { ...result, csrf: page.csrf, cookie: page.cookie };
}

export async function createGate({ base, visit }, name = 'North gate', area = 'Warehouse') {
  const result = await act(base, await visit(), 'create', { name, area });
  assert.equal(result.error, undefined);
  const path = result.effects?.redirect?.url;
  assert.ok(path?.startsWith(`${gatesPath}/`), 'creating a gate should open its access controls');
  const gate = await visit(path);
  assert.equal(gate.response.status, 200);
  return { ...gate, path };
}
