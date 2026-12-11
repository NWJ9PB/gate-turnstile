import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { act, createGate, workspace } from '../Support/workspace.mjs';
import { payload } from '../../../../tests/Support/http.mjs';

const desk = '/gate-turnstile';
const pointId = gate => gate.path.split('/').at(-1);
const scanner = gate => `${desk}/points/${pointId(gate)}/scanner`;
const has = (markup, text) => assert.ok(markup?.includes(text), `missing ${text}`);
const lacks = (markup, text) => assert.equal(markup?.includes(text), false, `unexpected ${text}`);

async function assign({ base }, gate, user, permission) {
  const result = await act(base, gate, 'assignStaff', { email: user.email, permission });
  has(result.html, 'Access assigned.');
}

test('a non-admin sees only assigned scanners; revocation also blocks an already open scanner', async t => {
  const fixture = await workspace(t);
  const { base, member, visit } = fixture;
  const entrance = await createGate(fixture, 'Main entrance', 'Lobby');
  const gym = await createGate(fixture, 'Gym door', 'Amenities');
  const memberDesk = await visit(desk, member);
  assert.equal(memberDesk.response.status, 200);
  has(memberDesk.text, `href="${desk}"`);
  has(memberDesk.text, 'No access points assigned');
  assert.equal((await visit(scanner(entrance), member)).response.status, 403);
  await assign(fixture, entrance, member, 'scanner');
  const assigned = await visit(desk, member);
  has(assigned.text, `href="${scanner(entrance)}"`);
  lacks(assigned.text, `href="${scanner(gym)}"`);
  const live = await visit(scanner(entrance), member);
  assert.equal(live.response.status, 200);
  has(live.text, 'Main entrance');
  assert.equal((await visit(scanner(gym), member)).response.status, 403);
  has((await act(base, entrance, 'revokeStaff', {}, [member.id, 'scanner'])).html, 'Access removed.');
  assert.equal((await act(base, live, '$refresh')).error?.status, 403);
});

test('access points cannot both target the same controller device', async t => {
  const fixture = await workspace(t);
  const { base } = fixture;
  const entrance = await createGate(fixture, 'Main entrance', 'Lobby');
  const gym = await createGate(fixture, 'Gym door', 'Amenities');
  has((await act(base, entrance, 'saveDevice', { deviceId: 'lobby-in' })).html, 'Device mapping saved.');
  has((await act(base, gym, 'saveDevice', { deviceId: 'lobby-in' })).html, 'already assigned to another point');
});

test('an assigned non-admin can issue all three pass types and revoke their own pass', async t => {
  const fixture = await workspace(t, { clock: () => Date.UTC(2030, 0, 1) });
  const { base, member, filename, visit } = fixture;
  const entrance = await createGate(fixture, 'Main entrance', 'Lobby');
  const gym = await createGate(fixture, 'Gym door', 'Amenities');
  await assign(fixture, entrance, member, 'issuer');
  await assign(fixture, gym, member, 'issuer');
  const page = await visit(desk, member);
  for (const kind of ['visitor', 'worker', 'corporate']) {
    const issued = await act(base, page, 'issue', { kind, name: `${kind} fixture`, expires: '2030-01-02T12:00',
      pointIds: [pointId(entrance), pointId(gym)] });
    const code = issued.html?.match(/data-pass-code>([^<]+)</)?.[1];
    assert.ok(/^GT1\.[A-Za-z0-9_-]{43}$/.test(code ?? ''), 'expected an opaque pass credential');
    has(issued.html, '<svg');
    assert.equal(JSON.stringify(payload(issued.snapshot)).includes(code), false);
    const db = new DatabaseSync(filename, { readOnly: true });
    try {
      const pass = db.prepare('SELECT id, code_digest AS digest FROM turnstile_passes WHERE kind = ?').get(kind);
      assert.ok(pass && /^[0-9a-f]{64}$/.test(pass.digest) && pass.digest !== code);
      assert.equal(db.prepare('SELECT count(*) AS n FROM turnstile_pass_points WHERE pass_id = ?').get(pass.id).n, 2);
      const fresh = await visit(desk, member);
      lacks(fresh.text, code);
      has((await act(base, fresh, 'revoke', {}, [pass.id])).html, 'Pass revoked.');
    } finally { db.close(); }
  }
});

test('scanner assignments do not confer permission to issue a pass for another point', async t => {
  const fixture = await workspace(t, { clock: () => Date.UTC(2030, 0, 1) });
  const { base, member, visit } = fixture;
  const entrance = await createGate(fixture, 'Main entrance', 'Lobby');
  const gym = await createGate(fixture, 'Gym door', 'Amenities');
  await assign(fixture, entrance, member, 'issuer');
  await assign(fixture, gym, member, 'scanner');
  const page = await visit(desk, member);
  const result = await act(base, page, 'issue', { name: 'Guest fixture', expires: '2030-01-02T12:00',
    pointIds: [pointId(entrance), pointId(gym)] });
  assert.equal(result.error?.status, 403);
  lacks((await visit(desk, member)).text, 'Guest fixture');
});
