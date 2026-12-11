import { requireTurnstileUser } from './Operator.mjs';
import { directories } from './AccessPolicy.mjs';

export async function scanPass(ctx, pointId, code) {
  const { user, modules } = requireTurnstileUser(ctx);
  const controller = ctx.turnstileController;
  const scans = ctx.auth.gateTurnstile.scans;
  const before = scans.inspect(user.id, pointId, code, Boolean(controller));
  let identity = {};
  if (!before.outcome && before.pass.directory) {
    const source = Object.values(directories(ctx, modules)).find(row => row.key === before.pass.directory);
    if (source) identity = { key: source.key, id: before.pass.subjectId, active: await source.active(before.pass.subjectId) };
  }

  // Recheck permissions, the directory selection and point mapping after directory I/O.
  const current = requireTurnstileUser(ctx);
  if (identity.key && !Object.values(directories(ctx, current.modules)).some(row => row.key === identity.key)) identity = {};
  const claim = scans.reserve(current.user.id, pointId, code, {
    deviceReady: Boolean(controller), expectedDevice: before.point.deviceId, identity,
  });
  if (claim.outcome !== 'pending') return claim.outcome;
  // The claim is durable before sending. An unknown outcome must not be retried automatically.
  const outcome = await controller.open(claim.deviceId, claim.id);
  scans.finish(claim.id, outcome);
  return outcome;
}
