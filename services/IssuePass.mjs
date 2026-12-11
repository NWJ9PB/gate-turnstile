import { HttpError } from '../../../packages/wire-node/src/index.mjs';
import { validDirectoryId } from '../models/GateTurnstileStore.mjs';
import { directories } from './AccessPolicy.mjs';
import { requireTurnstileUser } from './Operator.mjs';

export async function issuePass(ctx, values) {
  const { user, modules } = requireTurnstileUser(ctx);
  const passes = ctx.auth.gateTurnstile.passes;
  passes.assertIssuer(user.id, values.pointIds);
  const { source, subjectId } = values;
  if (source === 'manual') {
    if (subjectId !== '') throw new HttpError(422, 'Leave the directory ID blank for a manually issued pass.');
    return passes.issue(user.id, values, null);
  }
  const available = directories(ctx, modules);
  const directory = Object.hasOwn(available, source) ? available[source] : null;
  if (!directory) throw new HttpError(422, 'The selected identity source is unavailable.');
  if (!validDirectoryId(subjectId)) throw new HttpError(422, 'Enter the exact person ID from the selected directory.');
  const active = await directory.active(subjectId);
  const current = requireTurnstileUser(ctx);
  if (directory.key !== directories(ctx, current.modules)[source]?.key || active == null) {
    throw new HttpError(422, 'The selected identity source is unavailable.');
  }
  if (active !== true) throw new HttpError(422, 'No active, eligible person has that ID in the selected directory.');
  return passes.issue(current.user.id, values, { key: directory.key, id: subjectId });
}
