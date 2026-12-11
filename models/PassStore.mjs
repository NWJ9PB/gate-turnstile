import { createHash, randomUUID } from 'node:crypto';
import { opaqueToken, cleanName, validName } from '../../../app/Services/Credentials.mjs';
import { HttpError } from '../../../packages/wire-node/src/index.mjs';

export const passKinds = Object.freeze({ visitor: 'Visitor', worker: 'Worker', corporate: 'Corporate' });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const codePattern = /^GT1\.[A-Za-z0-9_-]{43}$/;
const digest = code => createHash('sha256').update(code).digest('hex');

function expiry(value, now) {
  const time = typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ? Date.parse(`${value}:00Z`) : NaN;
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 16) !== value || time <= now || time - now > 90 * 86_400_000) {
    throw new HttpError(422, 'Choose a future UTC expiration within 90 days.');
  }
  return time;
}

export function buildingPassData(db, now, transaction, canIssue) {
  const insert = db.prepare(`INSERT INTO turnstile_passes(id, code_digest, kind, name, issued_by, issued_at, expires_at, reusable, directory, subject_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const link = db.prepare('INSERT INTO turnstile_pass_points(pass_id, point_id) VALUES (?, ?)');
  const list = db.prepare(`SELECT id, kind, name, expires_at AS expiresAt, reusable,
    CASE WHEN revoked_at IS NOT NULL THEN 'Revoked' WHEN expires_at <= ? THEN 'Expired' ELSE 'Active' END AS status,
    (SELECT count(*) FROM turnstile_pass_points pp WHERE pp.pass_id = p.id) AS points
    FROM turnstile_passes p WHERE issued_by = ? ORDER BY issued_at DESC, rowid DESC LIMIT 100`);
  const revoke = db.prepare('UPDATE turnstile_passes SET revoked_at = coalesce(revoked_at, ?) WHERE id = ? AND issued_by = ?');
  const lookup = db.prepare(`SELECT id, name, kind, reusable, directory, subject_id AS subjectId, issued_by AS issuer,
    expires_at AS expiresAt, revoked_at AS revokedAt FROM turnstile_passes WHERE code_digest = ?`);
  function assertIssuer(actor, points) {
    if (!Array.isArray(points) || !points.length || points.length > 32 || points.some(id => typeof id !== 'string' || !uuid.test(id)) || new Set(points).size !== points.length) {
      throw new HttpError(422, 'Select between 1 and 32 different access points.');
    }
    if (points.some(id => !canIssue(actor, id))) throw new HttpError(403, 'Issuer access is not assigned at every selected point');
  }
  return {
    assertIssuer,
    list: actor => list.all(now(), actor),
    issue(actor, { kind, name, expires, reusable, pointIds }, identity) {
      return transaction(() => {
        assertIssuer(actor, pointIds);
        const issuedAt = now(), expiresAt = expiry(expires, issuedAt);
        name = cleanName(name);
        if (!validName(name)) throw new HttpError(422, 'Enter a pass holder name (up to 80 characters).');
        if (!Object.hasOwn(passKinds, kind) || typeof reusable !== 'boolean' || (kind === 'visitor' && reusable)) {
          throw new HttpError(422, 'Choose a valid pass type. Visitor passes cannot be reusable.');
        }
        const id = randomUUID(), code = `GT1.${opaqueToken()}`;
        insert.run(id, digest(code), kind, name, actor, issuedAt, expiresAt, Number(reusable), identity?.key ?? null, identity?.id ?? null);
        for (const point of pointIds) link.run(id, point);
        return { id, code, kind, name, expiresAt };
      });
    },
    revoke(actor, id) {
      if (typeof id !== 'string' || !uuid.test(id) || !revoke.run(now(), id, actor).changes) throw new HttpError(404, 'Pass not found');
    },
    findByCode: code => typeof code === 'string' && codePattern.test(code) ? lookup.get(digest(code)) : undefined,
  };
}
