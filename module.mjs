import { Gates } from './components/Gates.mjs';
import { PointSettings } from './components/PointSettings.mjs';
import { Desk } from './components/Desk.mjs';
import { Scanner } from './components/Scanner.mjs';
import { gatePath, gatesPath, scannerPath, turnstilePath } from './routes/TurnstilePaths.mjs';
import { up as addGateTurnstile } from './migrations/017_create_gate_turnstile.mjs';
import { up as addTurnstilePoints } from './migrations/018_add_turnstile_points.mjs';
import { up as addBuildingPasses } from './migrations/019_create_building_passes.mjs';
import { up as addScanLog } from './migrations/020_create_turnstile_scan_log.mjs';
import { gateTurnstileData } from './models/GateTurnstileStore.mjs';
import { createExternalDirectory, gateTurnstileConfiguration } from './integrations/ExternalDirectory.mjs';
import { createTurnstileController } from './integrations/TurnstileController.mjs';

export const gateTurnstile = {
  id: 'gate-turnstile', title: 'Gate Turnstile', area: 'workspace',
  optionalDependsOn: ['authentication'],
  description: 'Issue building passes and operate access points.',
  pages: [
    { path: turnstilePath, name: 'gate-turnstile', component: Desk, title: 'Gate Turnstile', access: 'verified' },
    { path: scannerPath(':id'), name: 'turnstile-scanner', component: Scanner, title: 'Gate scanner', access: 'verified' },
    { path: gatesPath, name: 'turnstile-settings', component: Gates, title: 'Access point setup', access: 'admin' },
    { path: gatePath(':id'), name: 'turnstile-point-settings', component: PointSettings, title: 'Access point settings', access: 'admin' },
  ],
  navigation: [{ path: turnstilePath, label: 'Gate Turnstile', icon: 'lock', match: 'prefix' }],
};

export default {
  id: 'gate-turnstile', title: 'Gate Turnstile', features: [gateTurnstile],
  migrations: { 17: addGateTurnstile, 18: addTurnstilePoints, 19: addBuildingPasses, 20: addScanLog },
  models: { gateTurnstile: ({ db, now, transaction }) => gateTurnstileData(db, now, transaction) },
  accountServices: { gateTurnstile: ({ store }) => store.gateTurnstile },
  configuration: { gateTurnstile: gateTurnstileConfiguration },
  integrations: {
    turnstileDirectory: ({ gateTurnstile, production }) => createExternalDirectory(gateTurnstile, { production }),
    turnstileController: ({ gateTurnstile, production }) => createTurnstileController(gateTurnstile, { production }),
  },
  runtime({ integrations: { turnstileDirectory, turnstileController } }) { return { context: { turnstileDirectory, turnstileController } }; },
  workerIdentity({ gateTurnstile } = {}) {
    const { directoryUrl, directoryToken, controllerUrl, controllerToken } = gateTurnstile ?? {};
    return [directoryUrl ?? '', directoryToken ?? '', controllerUrl ?? '', controllerToken ?? ''];
  },
};
