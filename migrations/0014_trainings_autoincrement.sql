-- Une séance supprimée ne doit jamais rendre son id : l'historique, les notifications et les liens
-- pointeraient sinon vers la séance suivante. AUTOINCREMENT l'interdit (SQLite : table recréée).
-- Les lignes qui pointent vers trainings sont mises de côté : DROP TABLE échouerait sinon sur les clés étrangères.
CREATE TABLE tmp_registrations AS SELECT * FROM registrations;
CREATE TABLE tmp_training_leads AS SELECT * FROM training_leads;
CREATE TABLE tmp_program_items AS SELECT * FROM program_items;
DELETE FROM registrations;
DELETE FROM training_leads;
DELETE FROM program_items;
CREATE TABLE trainings_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  theme TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',
  level INTEGER CHECK (level BETWEEN 1 AND 5),   -- niveau visé, indicatif
  gear TEXT NOT NULL DEFAULT '',
  cancelled INTEGER NOT NULL DEFAULT 0,
  series_id INTEGER REFERENCES training_series(id),
  discord_message_id TEXT,
  reminded_at TEXT,
  larp_id INTEGER REFERENCES larps(id),
  lat REAL,
  lon REAL,
  discord_channel_id TEXT
);
INSERT INTO trainings_new (id, title, theme, date, start_time, end_time, place, level, gear, cancelled, series_id,
    discord_message_id, reminded_at, larp_id, lat, lon, discord_channel_id)
  SELECT id, title, theme, date, start_time, end_time, place, level, gear, cancelled, series_id,
    discord_message_id, reminded_at, larp_id, lat, lon, discord_channel_id FROM trainings;
DROP TABLE trainings;
ALTER TABLE trainings_new RENAME TO trainings;
CREATE INDEX trainings_date ON trainings(date);
INSERT INTO registrations SELECT * FROM tmp_registrations;
INSERT INTO training_leads SELECT * FROM tmp_training_leads;
INSERT INTO program_items SELECT * FROM tmp_program_items;
DROP TABLE tmp_registrations;
DROP TABLE tmp_training_leads;
DROP TABLE tmp_program_items;
-- Le compteur part au-delà de tout id déjà paru dans le journal, y compris d'une séance déjà supprimée.
INSERT INTO sqlite_sequence (name, seq) SELECT 'trainings', 0
  WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'trainings');
UPDATE sqlite_sequence SET seq = max(seq,
    coalesce((SELECT max(id) FROM trainings), 0),
    coalesce((SELECT max(CAST(object_id AS INTEGER)) FROM audit_log WHERE object_type = 'entraînement'), 0))
  WHERE name = 'trainings';
