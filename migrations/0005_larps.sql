-- Lot 5 : GN, participants, entraînements de préparation, covoiturage, matériel.

CREATE TABLE larps (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',          -- site ou page de l'organisation
  description TEXT NOT NULL DEFAULT '',  -- Markdown simple
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX larps_start ON larps(start_date);

CREATE TABLE larp_participants (
  larp_id INTEGER NOT NULL REFERENCES larps(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('interested', 'registered', 'confirmed')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (larp_id, user_id)
);

ALTER TABLE trainings ADD COLUMN larp_id INTEGER REFERENCES larps(id);

CREATE TABLE carpools (
  id INTEGER PRIMARY KEY,
  larp_id INTEGER NOT NULL REFERENCES larps(id),
  driver_id TEXT NOT NULL REFERENCES users(id),
  from_city TEXT NOT NULL,
  seats INTEGER NOT NULL CHECK (seats BETWEEN 1 AND 8),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE carpool_passengers (
  carpool_id INTEGER NOT NULL REFERENCES carpools(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (carpool_id, user_id)
);

CREATE TABLE gear_offers (
  id INTEGER PRIMARY KEY,
  larp_id INTEGER NOT NULL REFERENCES larps(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('lend', 'need')),
  description TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
