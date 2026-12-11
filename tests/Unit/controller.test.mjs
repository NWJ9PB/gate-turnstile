import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createTurnstileController } from '../../integrations/TurnstileController.mjs';
import { controller } from '../Support/controller.mjs';

const settings = { controllerUrl: 'http://127.0.0.1:3000/open', controllerToken: 'fixture-token' };

test('controller configuration requires both settings and HTTPS outside local development', () => {
  assert.equal(createTurnstileController(), null);
  assert.throws(() => createTurnstileController(settings, { production: true }), /HTTPS/);
  assert.throws(() => createTurnstileController({ ...settings, controllerUrl: 'https://device.example.test/open?id=1' }), /fixed HTTPS/);
  assert.throws(() => createTurnstileController({ controllerUrl: 'https://device.example.test/open' }), /GATE_TURNSTILE_CONTROLLER_TOKEN/);
  assert.ok(createTurnstileController({ ...settings, controllerUrl: 'https://device.example.test/open' }, { production: true }));
});

test('only a matching controller acknowledgment confirms the outcome', async t => {
  const { config, control } = await controller(t);
  const adapter = createTurnstileController(config), id = randomUUID();
  const reply = body => (_req, res) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  control.respond = reply({ commandId: id, accepted: false });
  assert.equal(await adapter.open('device-1', id), 'declined');
  control.respond = reply({ commandId: randomUUID(), accepted: true });
  assert.equal(await adapter.open('device-1', id), 'unconfirmed');
  control.respond = reply({ commandId: id, accepted: 'true' });
  assert.equal(await adapter.open('device-1', id), 'unconfirmed');
  control.respond = (_req, res) => res.writeHead(307, { Location: '/open' }).end();
  assert.equal(await adapter.open('device-1', id), 'unconfirmed');
  assert.equal(control.requests.length, 4);
});

test('a command deadline covers a controller that stalls while sending its reply', { timeout: 8000 }, async t => {
  const { config, control } = await controller(t);
  control.respond = (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('{"accepted": true');
  };
  assert.equal(await createTurnstileController(config).open('device-1', randomUUID()), 'unconfirmed');
  assert.equal(control.requests.length, 1);
});
