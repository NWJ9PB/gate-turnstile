import { HttpError } from '../../../packages/wire-node/src/index.mjs';

export function requireTurnstileUser(ctx) {
  const user = ctx.auth.session(ctx.authToken)?.user;
  if (user?.emailVerifiedAt == null) throw new HttpError(403, 'A verified workspace session is required');
  const modules = ctx.moduleRegistry.view(ctx.auth.moduleFlags());
  if (!modules.isEnabled('gate-turnstile')) throw new HttpError(404, 'Module unavailable');
  return { user, modules };
}

export function requireGateOperator(ctx) {
  const { user, modules } = requireTurnstileUser(ctx);
  if (user.role !== 'admin') throw new HttpError(403, 'Administrator access required for point setup');
  return modules;
}
