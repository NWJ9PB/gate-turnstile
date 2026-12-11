import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { act, workspace } from '../Support/workspace.mjs';
import { accessPoint, deskPath, has, issue, pointId, scannerPath } from '../Support/condo.mjs';
import { controller } from '../Support/controller.mjs';

const clock = () => Date.UTC(2030, 0, 1);
const result = (packet, outcome) => has(packet.html, `data-turnstile-result="${outcome}"`);

async function reader(fixture, point, user = fixture.member) {
  const page = await fixture.visit(scannerPath(point), user);
  assert.equal(page.response.status, 200);
  return code => act(fixture.base, page, 'scan', { code });
}

test('only a current pass for the scanning point sends its mapped device a command and logs the response', async t => {
  const device = await controller(t);
  const fixture = await workspace(t, { clock, gateTurnstile: device.config });
  const { member, filename, visit } = fixture;
  const entrance = await accessPoint(fixture, 'Main entrance', 'lobby-in');
  const gym = await accessPoint(fixture, 'Gym access', 'gym-door');
  const garage = await accessPoint(fixture, 'Garage access', 'garage-in');
  const { code } = await issue(fixture, [entrance, gym]);
  const scanEntrance = await reader(fixture, entrance), scanGym = await reader(fixture, gym), scanGarage = await reader(fixture, garage);
  result(await scanEntrance('not-a-pass'), 'invalid-pass');
  result(await scanGarage(code), 'wrong-point');
  assert.equal(device.control.requests.length, 0);
  result(await scanEntrance(code), 'accepted');
  result(await scanEntrance(code), 'already-used');
  result(await scanGym(code), 'accepted');
  assert.deepEqual(device.control.requests.map(row => row.body.deviceId), ['lobby-in', 'gym-door']);
  for (const { body, key } of device.control.requests) {
    assert.equal(key, body.commandId);
    assert.deepEqual(Object.keys(body).sort(), ['commandId', 'deviceId']);
  }
  const logs = (await visit(scannerPath(entrance), member)).text;
  has(logs, 'data-turnstile-outcome="accepted"');
  has(logs, 'data-turnstile-outcome="already-used"');
  assert.equal(logs.includes(code), false);
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    const rows = db.prepare('SELECT id, point_id AS point, outcome FROM turnstile_scan_log ORDER BY rowid').all();
    assert.deepEqual(rows.map(row => [row.point, row.outcome]), [[pointId(entrance), 'invalid-pass'], [pointId(garage), 'wrong-point'],
      [pointId(entrance), 'accepted'], [pointId(entrance), 'already-used'], [pointId(gym), 'accepted']]);
    assert.deepEqual(rows.filter(row => row.outcome === 'accepted').map(row => row.id), device.control.requests.map(row => row.key));
  } finally { db.close(); }
});

test('revoked, expired and unmapped passes never dispatch an open command', async t => {
  let now = clock();
  const device = await controller(t);
  const fixture = await workspace(t, { clock: () => now, gateTurnstile: device.config });
  const configured = await accessPoint(fixture, 'Main entrance', 'lobby-in');
  const unmapped = await accessPoint(fixture, 'Side entrance', null);
  const scan = await reader(fixture, configured);
  const { code: expiring } = await issue(fixture, [configured], { expires: '2030-01-01T00:01' });
  const { code: revoked } = await issue(fixture, [configured], { name: 'Revoke this fixture' });
  const pass = fixture.store.gateTurnstile.passes.list(fixture.member.id).find(row => row.name === 'Revoke this fixture');
  has((await act(fixture.base, await fixture.visit(deskPath, fixture.member), 'revoke', {}, [pass.id])).html, 'Pass revoked.');
  result(await scan(revoked), 'revoked');
  now += 60_000;
  result(await scan(expiring), 'expired');
  const { code } = await issue(fixture, [unmapped]);
  result(await (await reader(fixture, unmapped))(code), 'point-unavailable');
  assert.equal(device.control.requests.length, 0);
});

test('overlapping scans and an unconfirmed command do not pulse the same point twice', { timeout: 10_000 }, async t => {
  const device = await controller(t);
  const fixture = await workspace(t, { clock, gateTurnstile: device.config });
  const point = await accessPoint(fixture, 'Main entrance', 'lobby-in');
  const { code } = await issue(fixture, [point], { kind: 'worker', reusable: true });
  const first = await reader(fixture, point), second = await reader(fixture, point);
  const arrived = Promise.withResolvers(), unblock = Promise.withResolvers();
  device.control.respond = async req => { arrived.resolve(); await unblock.promise; req.socket.destroy(); };
  const pending = first(code);
  try {
    assert.equal(await Promise.race([arrived.promise.then(() => 'sent'), pending.then(() => 'finished')]), 'sent');
    result(await second(code), 'previous-unconfirmed');
  } finally { unblock.resolve(); }
  result(await pending, 'unconfirmed');
  result(await second(code), 'previous-unconfirmed');
  assert.equal(device.control.requests.length, 1);
});

test('a reusable corporate pass can be presented again after the per-point cooldown', async t => {
  let now = clock();
  const device = await controller(t);
  const fixture = await workspace(t, { clock: () => now, gateTurnstile: device.config });
  const point = await accessPoint(fixture, 'Main entrance', 'lobby-in');
  const { code } = await issue(fixture, [point], { kind: 'corporate', reusable: true });
  const scan = await reader(fixture, point);
  result(await scan(code), 'accepted');
  result(await scan(code), 'too-soon');
  now += 15_000;
  result(await scan(code), 'accepted');
  assert.equal(device.control.requests.length, 2);
  assert.notEqual(device.control.requests[0].key, device.control.requests[1].key);
});
