export function up(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS turnstile_scan_log (
      id TEXT PRIMARY KEY,
      point_id TEXT NOT NULL REFERENCES turnstile_gates(id),
      operator_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      pass_id TEXT REFERENCES turnstile_passes(id) ON DELETE SET NULL,
      scanned_at INTEGER NOT NULL,
      device_id TEXT,
      outcome TEXT NOT NULL,
      completed_at INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS turnstile_recent_scans ON turnstile_scan_log(point_id, scanned_at DESC);
    CREATE INDEX IF NOT EXISTS turnstile_commands ON turnstile_scan_log(pass_id, point_id, scanned_at DESC) WHERE device_id IS NOT NULL;
  `);
}
