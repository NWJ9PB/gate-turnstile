export function up(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS turnstile_gates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 80),
      area TEXT NOT NULL COLLATE NOCASE CHECK(length(area) BETWEEN 1 AND 80),
      UNIQUE (area, name)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS turnstile_grants (
      id TEXT PRIMARY KEY,
      gate_id TEXT NOT NULL REFERENCES turnstile_gates(id) ON DELETE CASCADE,
      directory TEXT NOT NULL,
      subject_id TEXT NOT NULL CHECK(length(subject_id) BETWEEN 1 AND 128),
      UNIQUE (gate_id, directory, subject_id)
    ) STRICT;
  `);
}
