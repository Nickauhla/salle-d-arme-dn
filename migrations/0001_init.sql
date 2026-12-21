-- Lot 1 : comptes, entraînements, séries, programme, journal.
-- Dates et heures en heure locale de l'association : date 'YYYY-MM-DD', heures 'HH:MM'.

CREATE TABLE users (
  id TEXT PRIMARY KEY,                -- id Discord
  name TEXT NOT NULL,
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'referent', 'admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE training_series (
  id INTEGER PRIMARY KEY,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),  -- 0 = lundi
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id)
);

CREATE TABLE trainings (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  theme TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',
  level INTEGER CHECK (level BETWEEN 1 AND 5),   -- niveau visé, indicatif
  gear TEXT NOT NULL DEFAULT '',
  cancelled INTEGER NOT NULL DEFAULT 0,
  series_id INTEGER REFERENCES training_series(id)
);
CREATE INDEX trainings_date ON trainings(date);

CREATE TABLE training_leads (
  training_id INTEGER NOT NULL REFERENCES trainings(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (training_id, user_id)
);

CREATE TABLE program_items (
  id INTEGER PRIMARY KEY,
  training_id INTEGER NOT NULL REFERENCES trainings(id),
  position INTEGER NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX program_training ON program_items(training_id, position);

-- Journal en ajout seul : la base refuse toute modification ou suppression.
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),   -- UTC
  actor_id TEXT NOT NULL REFERENCES users(id),
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  field TEXT NOT NULL,
  before TEXT,
  after TEXT
);
CREATE INDEX audit_object ON audit_log(object_type, object_id);
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit_log est en ajout seul'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit_log est en ajout seul'); END;
