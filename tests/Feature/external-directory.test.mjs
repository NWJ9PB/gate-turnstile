import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createModuleRegistry } from '../../../../app/Services/ModuleRegistry.mjs';
import { serve } from '../../../../tests/Support/http.mjs';
import { gateTurnstile } from '../../module.mjs';
import { act, workspace } from '../Support/workspace.mjs';
import { accessPoint, deskPath, has, issue, pointId, scannerPath } from '../Support/condo.mjs';
import { controller } from '../Support/controller.mjs';

const token = 'test-directory-read-token';

async function directory(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE people(id TEXT PRIMARY KEY, active INTEGER NOT NULL) STRICT');
  const read = db.prepare('SELECT id, active FROM people WHERE id = ?');
  const save = db.prepare('INSERT OR REPLACE INTO people VALUES (?, ?)');
  const remove = db.prepare('DELETE FROM people WHERE id = ?');
  const wire = { requests: [], fail: false, hold: null };
  const origin = await serve(t, async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const id = url.searchParams.get('id');
    wire.requests.push(id);
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end(); return; }
    if (req.method !== 'GET' || url.pathname !== '/person') { res.writeHead(404).end(); return; }
    const row = read.get(id);
    if (wire.hold) await wire.hold();
    if (wire.fail) { res.writeHead(503).end('fixture upstream message'); return; }
    if (!row) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: row.id, active: Boolean(row.active) }));
  });
  return { wire, save: (id, active) => save.run(id, Number(active)), remove: id => remove.run(id),
    config: { directoryUrl: origin + '/person', directoryToken: token } };
}

const clock = () => Date.UTC(2030, 0, 1);
const external = { source: 'external', subjectId: 'Staff-042', name: 'External fixture' };

test('external passes recheck a separate database without the Authentication integration', async t => {
  const remote = await directory(t);
  const device = await controller(t);
  remote.save('Staff-042', true);
  const fixture = await workspace(t, { clock, moduleRegistry: createModuleRegistry([gateTurnstile]), gateTurnstile: { ...remote.config, ...device.config } });
  const { base, member, visit } = fixture;
  const point = await accessPoint(fixture, 'Main entrance', 'front-door');
  const desk = await visit(deskPath, member);
  has(desk.text, 'value="external"');
  assert.equal(desk.text.includes('value="workspace"'), false);
  const local = await act(base, desk, 'issue', { name: 'Wrong source', expires: '2030-01-02T12:00', pointIds: [pointId(point)],
    source: 'workspace', subjectId: member.id });
  has(local.html, 'The selected identity source is unavailable.');
  assert.deepEqual(remote.wire.requests, []);
  const issued = await issue(fixture, [point], external);
  assert.equal(issued.page.html.includes(token), false);
  const scanner = await visit(scannerPath(point), member);
  const scan = () => act(base, scanner, 'scan', { code: issued.code });
  remote.save('Staff-042', false);
  has((await scan()).html, 'data-turnstile-result="identity-inactive"');
  remote.remove('Staff-042');
  has((await scan()).html, 'data-turnstile-result="identity-inactive"');
  remote.wire.fail = true;
  const failure = await scan();
  has(failure.html, 'data-turnstile-result="identity-unavailable"');
  assert.equal(failure.html.includes('fixture upstream message'), false);
  assert.equal(device.control.requests.length, 0);
  remote.wire.fail = false;
  remote.save('Staff-042', true);
  has((await scan()).html, 'data-turnstile-result="accepted"');
  assert.deepEqual(device.control.requests.map(row => row.body.deviceId), ['front-door']);
});

test('a same-ID workspace account cannot stand in for an unavailable external directory', async t => {
  const remote = await directory(t);
  const device = await controller(t);
  const fixture = await workspace(t, { clock, gateTurnstile: { ...remote.config, ...device.config } });
  const { base, member, visit } = fixture;
  const point = await accessPoint(fixture, 'Main entrance', 'front-door');
  remote.save(member.id, true);
  const first = await issue(fixture, [point], { ...external, subjectId: member.id });
  const second = await issue(fixture, [point], { source: 'workspace', subjectId: member.id });
  const reader = await visit(scannerPath(point), member);
  remote.wire.fail = true;
  has((await act(base, reader, 'scan', { code: first.code })).html, 'data-turnstile-result="identity-unavailable"');
  assert.equal(device.control.requests.length, 0);
  has((await act(base, reader, 'scan', { code: second.code })).html, 'data-turnstile-result="accepted"');
  assert.equal(device.control.requests.length, 1);
});

test('a pass revoked during external lookup sends no command', { timeout: 10_000 }, async t => {
  const remote = await directory(t);
  const device = await controller(t);
  remote.save('Staff-042', true);
  const fixture = await workspace(t, { clock, gateTurnstile: { ...remote.config, ...device.config } });
  const { base, visit, member, store } = fixture;
  const point = await accessPoint(fixture, 'Main entrance', 'front-door');
  const { code } = await issue(fixture, [point], external);
  const pass = store.gateTurnstile.passes.list(member.id)[0];
  const reader = await visit(scannerPath(point), member), desk = await visit(deskPath, member);
  const arrived = Promise.withResolvers(), unblock = Promise.withResolvers();
  remote.wire.hold = () => { arrived.resolve(); return unblock.promise; };
  const scan = act(base, reader, 'scan', { code });
  try {
    assert.equal(await Promise.race([arrived.promise.then(() => 'upstream'), scan.then(() => 'completed')]), 'upstream');
    has((await act(base, desk, 'revoke', {}, [pass.id])).html, 'Pass revoked.');
  } finally { unblock.resolve(); }
  has((await scan).html, 'data-turnstile-result="revoked"');
  assert.equal(device.control.requests.length, 0);
});
