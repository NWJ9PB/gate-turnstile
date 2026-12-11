import { randomUUID } from 'node:crypto';
import { HttpError } from '../../../packages/wire-node/src/index.mjs';
import { normalizeEmail, validEmail } from '../../../app/Services/Credentials.mjs';
import { buildingPassData } from './PassStore.mjs';
import { turnstileScans } from './ScanStore.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const permissions = new Set(['issuer', 'scanner']);
export const validDirectoryId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:@+-]{0,127}$/.test(id);

function label(value, field) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean || clean.length > 80 || /[\u0000-\u001f\u007f]/.test(clean)) throw new HttpError(422, `Enter ${field} (up to 80 characters).`);
  return clean;
}

export function gateTurnstileData(db, now, transaction) {
  const gates = db.prepare('SELECT id, name, area FROM turnstile_gates ORDER BY area, name');
  const insert = db.prepare('INSERT INTO turnstile_gates (id, name, area) VALUES (?, ?, ?) ON CONFLICT(area, name) DO NOTHING');
  const gate = db.prepare('SELECT id, name, area, device_id AS deviceId FROM turnstile_gates WHERE id = ?');
  const setDevice = db.prepare(`UPDATE turnstile_gates SET device_id = ? WHERE id = ? AND NOT EXISTS
    (SELECT 1 FROM turnstile_gates AS other WHERE other.id <> ? AND other.device_id = ?)`);
  const activeUser = db.prepare("SELECT id FROM users WHERE email = ? AND status = 'active' AND verified_at IS NOT NULL AND invited_at IS NULL");
  const addStaff = db.prepare('INSERT INTO turnstile_staff(point_id, user_id, permission) VALUES (?, ?, ?) ON CONFLICT DO NOTHING');
  const removeStaff = db.prepare('DELETE FROM turnstile_staff WHERE point_id = ? AND user_id = ? AND permission = ?');
  const staff = db.prepare(`SELECT u.id, u.name, u.email, s.permission FROM turnstile_staff s JOIN users u ON u.id = s.user_id
    WHERE s.point_id = ? ORDER BY u.name, u.email, s.permission`);
  const access = db.prepare(`SELECT 1 FROM turnstile_staff s JOIN users u ON u.id = s.user_id
    WHERE s.user_id = ? AND s.point_id = ? AND s.permission = ? AND u.status = 'active' AND u.verified_at IS NOT NULL AND u.invited_at IS NULL`);
  const userPoints = db.prepare(`SELECT g.id, g.name, g.area, max(s.permission = 'issuer') AS canIssue, max(s.permission = 'scanner') AS canScan
    FROM turnstile_staff s JOIN turnstile_gates g ON g.id = s.point_id WHERE s.user_id = ? GROUP BY g.id ORDER BY g.area, g.name`);

  const canIssue = (actor, pointId) => Boolean(access.get(actor, pointId, 'issuer'));
  const passes = buildingPassData(db, now, transaction, canIssue);
  function scanPoint(actor, id) {
    const point = gate.get(id);
    if (!point) throw new HttpError(404, 'Access point not found');
    if (!access.get(actor, id, 'scanner')) throw new HttpError(403, 'Scanner access is not assigned at this point');
    return point;
  }
  return {
    passes, scanPoint, scans: turnstileScans(db, now, transaction, { scanPoint, passes, canIssue }),
    gates: () => gates.all(),
    gate: id => gate.get(id),
    setDevice(pointId, id) {
      if (id !== '' && !validDirectoryId(id)) throw new HttpError(422, 'Enter the exact controller device ID.');
      const deviceId = id || null;
      if (!setDevice.run(deviceId, pointId, pointId, deviceId).changes) throw new HttpError(409, 'That device is already assigned to another point.');
    },
    assignStaff(pointId, email, permission) {
      const address = normalizeEmail(email);
      if (!permissions.has(permission) || !validEmail(address)) throw new HttpError(422, 'Enter a verified account email and a valid permission.');
      const user = activeUser.get(address);
      if (!user) throw new HttpError(422, 'Use an active, verified workspace account.');
      addStaff.run(pointId, user.id, permission);
    },
    revokeStaff(pointId, id, permission) {
      if (typeof id !== 'string' || !uuid.test(id) || !permissions.has(permission)) throw new HttpError(422, 'Select a valid staff assignment.');
      removeStaff.run(pointId, id, permission);
    },
    staff: pointId => staff.all(pointId),
    pointsFor: actor => userPoints.all(actor),
    create({ name, area }) {
      const id = randomUUID();
      if (!insert.run(id, label(name, 'a gate name'), label(area, 'an area')).changes) {
        throw new HttpError(409, 'A gate with that name already exists in this area.');
      }
      return id;
    },

  };
}
