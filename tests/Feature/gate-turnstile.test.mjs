import assert from 'node:assert/strict';
import test from 'node:test';
import { act, gatesPath, workspace } from '../Support/workspace.mjs';
import { update } from '../../../../tests/Support/http.mjs';

test('verified administrators can create an area gate that persists across requests', async t => {
  const { base, visit, member } = await workspace(t);
  const index = await visit();
  assert.equal(index.response.status, 200);
  assert.match(index.text, /No gates yet/);
  assert.match(index.text, /Access point setup/);
  const created = await act(base, index, 'create', { name: 'North <Gate>', area: 'Warehouse' });
  assert.equal(created.error, undefined);
  const reopened = await visit();
  assert.match(reopened.text, /North &lt;Gate&gt;/);
  assert.match(reopened.text, /Warehouse/);
  const duplicate = await act(base, reopened, 'create', { name: 'North <Gate>', area: 'Warehouse' });
  assert.match(duplicate.html, /already exists in this area/);

  assert.equal((await visit(gatesPath, null)).response.headers.get('location'), '/login');
  assert.equal((await visit(gatesPath, member)).response.status, 403);
  const denied = await update(base, { ...index, cookie: index.cookie.replace(/wire_auth=[^;]+/, `wire_auth=${member.token}`) },
    [{ snapshot: index.snapshot, updates: [['name', 'Unauthorized'], ['area', 'Warehouse']], calls: [{ method: 'create' }] }]);
  assert.equal(denied.status, 403);
  assert.doesNotMatch((await visit()).text, /Unauthorized/);
});
