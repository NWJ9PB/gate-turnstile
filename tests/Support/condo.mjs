import assert from 'node:assert/strict';
import { act, createGate } from './workspace.mjs';

export const deskPath = '/gate-turnstile';
export const pointId = setup => setup.path.split('/').at(-1);
export const scannerPath = setup => `${deskPath}/points/${pointId(setup)}/scanner`;
export const has = (markup, text) => assert.ok(markup?.includes(text), `missing ${text}`);

export async function assign({ base }, setup, user, permission) {
  const result = await act(base, setup, 'assignStaff', { email: user.email, permission });
  has(result.html, 'Access assigned.');
}

export async function accessPoint(fixture, name, deviceId, { issuer = fixture.member, reader = fixture.member } = {}) {
  const setup = await createGate(fixture, name, 'Building A');
  if (issuer) await assign(fixture, setup, issuer, 'issuer');
  if (reader) await assign(fixture, setup, reader, 'scanner');
  if (deviceId) has((await act(fixture.base, setup, 'saveDevice', { deviceId })).html, 'Device mapping saved.');
  return setup;
}

export async function issue({ base, visit, member }, points, values = {}, issuer = member) {
  const page = await visit(deskPath, issuer);
  assert.equal(page.response.status, 200);
  const result = await act(base, page, 'issue', { name: 'Pass holder fixture', expires: '2030-01-02T12:00', pointIds: points.map(pointId), ...values });
  const code = result.html?.match(/data-pass-code>([^<]+)</)?.[1];
  assert.ok(code, 'expected an issued QR code');
  return { code, page: result };
}
