import { HttpError } from '../../../packages/wire-node/src/index.mjs';

export const directoryLabels = Object.freeze({ external: 'External directory', workspace: 'Workspace accounts' });

export function directories(ctx, modules = ctx.modules) {
  const available = {};
  if (ctx.turnstileDirectory) available.external = ctx.turnstileDirectory;
  if (modules.row('gate-turnstile')?.dependencies.some(dep => dep.id === 'authentication' && dep.kind === 'optional' && dep.status === 'enabled')) {
    available.workspace = { key: 'workspace', active(id) {
      const account = ctx.auth.account(id);
      return account?.status === 'active' && account.emailVerifiedAt != null && !account.invited;
    } };
  }
  return available;
}

export function gateRecord(data, id) {
  const gate = data.gate(id);
  if (!gate) throw new HttpError(404, 'Access point not found');
  return gate;
}
