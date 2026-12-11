import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openAccounts } from '../../../../app/Models/AccountStore.mjs';
import { up as createAccounts } from '../../../../database/migrations/001_create_accounts.mjs';
import { freshDatabase } from '../../../../tests/Support/fresh-database.mjs';
import { up as createManualGates } from '../../migrations/017_create_gate_turnstile.mjs';

test('the condo workflow preserves old access points, manual records and accounts across migrations', async t => {
  const { filename, cleanup } = await freshDatabase();
  t.after(cleanup);
  const id = randomUUID(), point = randomUUID();
  const existing = new DatabaseSync(filename);
  try {
    createAccounts(existing);
    createManualGates(existing);
    existing.prepare('INSERT INTO users(id, name, email, hash, verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, 'Existing person', 'existing@example.test', 'fixture-hash', 1, 1);
    existing.prepare('INSERT INTO turnstile_gates(id, name, area) VALUES (?, ?, ?)').run(point, 'Side entrance', 'Workshop');
    existing.prepare('INSERT INTO turnstile_grants(id, gate_id, directory, subject_id) VALUES (?, ?, ?, ?)').run(randomUUID(), point, 'workspace', id);
  } finally { existing.close(); }
  const options = { filename, now: () => Date.UTC(2030, 0, 1) };
  const store = openAccounts(options);
  try {
    assert.equal(store.byId(id).name, 'Existing person');
    assert.equal(store.gateTurnstile.gate(point).deviceId, null);
    assert.deepEqual(store.gateTurnstile.pointsFor(id), []);
    store.gateTurnstile.setDevice(point, 'workshop-1');
    store.gateTurnstile.assignStaff(point, 'existing@example.test', 'issuer');
    store.gateTurnstile.passes.issue(id, { kind: 'visitor', name: 'Fixture visitor', expires: '2030-01-02T12:00',
      reusable: false, pointIds: [point] }, null);
  } finally { store.close(); }
  const reopened = openAccounts(options), read = new DatabaseSync(filename, { readOnly: true });
  try {
    assert.equal(reopened.byId(id).name, 'Existing person');
    assert.equal(reopened.gateTurnstile.gate(point).deviceId, 'workshop-1');
    assert.equal(reopened.gateTurnstile.passes.list(id)[0].name, 'Fixture visitor');
    assert.equal(read.prepare('SELECT subject_id FROM turnstile_grants WHERE gate_id = ?').get(point).subject_id, id);
  } finally { reopened.close(); read.close(); }
});
