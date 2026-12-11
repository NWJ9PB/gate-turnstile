import { randomUUID } from 'node:crypto';

const repeatDelay = 15_000;

export function turnstileScans(db, now, transaction, { scanPoint, passes, canIssue }) {
  const linked = db.prepare('SELECT 1 FROM turnstile_pass_points WHERE pass_id = ? AND point_id = ?');
  const previous = db.prepare(`SELECT outcome, coalesce(completed_at, scanned_at) AS at FROM turnstile_scan_log
    WHERE pass_id = ? AND point_id = ? AND device_id IS NOT NULL ORDER BY scanned_at DESC, rowid DESC LIMIT 1`);
  const record = db.prepare(`INSERT INTO turnstile_scan_log (id, point_id, operator_id, pass_id, scanned_at, device_id, outcome)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const finish = db.prepare("UPDATE turnstile_scan_log SET outcome = ?, completed_at = ? WHERE id = ? AND outcome = 'pending'");
  const recent = db.prepare(`SELECT l.id, l.scanned_at AS scannedAt, l.outcome, p.name, p.kind, u.name AS operator
    FROM turnstile_scan_log l LEFT JOIN turnstile_passes p ON p.id = l.pass_id LEFT JOIN users u ON u.id = l.operator_id
    WHERE point_id = ? ORDER BY scanned_at DESC, l.rowid DESC LIMIT 50`);

  function inspect(actor, pointId, code, deviceReady) {
    const point = scanPoint(actor, pointId), at = now();
    const pass = passes.findByCode(code);
    if (!pass) return { point, at, outcome: 'invalid-pass' };
    if (!linked.get(pass.id, pointId)) return { point, at, outcome: 'wrong-point' };
    const check = outcome => ({ point, pass, at, outcome });
    if (pass.revokedAt != null) return check('revoked');
    if (pass.expiresAt <= at) return check('expired');
    if (!pass.issuer || !canIssue(pass.issuer, pointId)) return check('issuer-unavailable');
    if (!deviceReady || !point.deviceId) return check('point-unavailable');
    const prior = previous.get(pass.id, pointId);
    if (prior) {
      if (prior.outcome === 'pending' || prior.outcome === 'unconfirmed') return check('previous-unconfirmed');
      if (!pass.reusable) return check('already-used');
      if (at - prior.at < repeatDelay) return check('too-soon');
    }
    return check(null);
  }

  return {
    inspect,
    reserve(actor, pointId, code, { deviceReady, expectedDevice, identity }) {
      return transaction(() => {
        const { point, pass, at, outcome: denied } = inspect(actor, pointId, code, deviceReady);
        let outcome = denied;
        if (!outcome && point.deviceId !== expectedDevice) outcome = 'point-unavailable';
        if (!outcome && pass.directory) {
          if (identity.key !== pass.directory || identity.id !== pass.subjectId || identity.active == null) outcome = 'identity-unavailable';
          else if (identity.active !== true) outcome = 'identity-inactive';
        }
        const id = randomUUID(), deviceId = outcome ? null : point.deviceId;
        outcome ??= 'pending';
        record.run(id, pointId, actor, pass?.id ?? null, at, deviceId, outcome);
        return { id, deviceId, outcome };
      });
    },
    finish(id, outcome) {
      if (!['accepted', 'declined', 'unconfirmed'].includes(outcome) || !finish.run(outcome, now(), id).changes) {
        throw new Error('Could not finalize the reserved turnstile command');
      }
    },
    recent: pointId => recent.all(pointId),
  };
}
