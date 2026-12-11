export function up(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS turnstile_passes (
      id TEXT PRIMARY KEY,
      code_digest TEXT NOT NULL UNIQUE CHECK(length(code_digest) = 64),
      kind TEXT NOT NULL CHECK(kind IN ('visitor', 'worker', 'corporate')),
      name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
      issued_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      issued_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL CHECK(expires_at > issued_at),
      revoked_at INTEGER,
      reusable INTEGER NOT NULL CHECK(reusable IN (0, 1) AND (kind <> 'visitor' OR reusable = 0)),
      directory TEXT,
      subject_id TEXT,
      CHECK((directory IS NULL) = (subject_id IS NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS turnstile_issuer_passes ON turnstile_passes(issued_by, issued_at DESC);
    CREATE TABLE IF NOT EXISTS turnstile_pass_points (
      pass_id TEXT NOT NULL REFERENCES turnstile_passes(id) ON DELETE CASCADE,
      point_id TEXT NOT NULL REFERENCES turnstile_gates(id) ON DELETE CASCADE,
      PRIMARY KEY (pass_id, point_id)
    ) STRICT;
  `);
}
