export function up(db) {
  if (!db.prepare('PRAGMA table_info(turnstile_gates)').all().some(column => column.name === 'device_id')) {
    db.exec('ALTER TABLE turnstile_gates ADD COLUMN device_id TEXT');
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS turnstile_device ON turnstile_gates(device_id) WHERE device_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS turnstile_staff (
      point_id TEXT NOT NULL REFERENCES turnstile_gates(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      permission TEXT NOT NULL CHECK(permission IN ('issuer', 'scanner')),
      PRIMARY KEY (point_id, user_id, permission)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS turnstile_staff_user ON turnstile_staff(user_id, permission, point_id);
  `);
}
