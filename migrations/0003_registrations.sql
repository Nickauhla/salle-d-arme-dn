-- Lot 3 : inscriptions, message Discord de chaque entraînement, rappel de la veille.

CREATE TABLE registrations (
  training_id INTEGER NOT NULL REFERENCES trainings(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (training_id, user_id)
);

ALTER TABLE trainings ADD COLUMN discord_message_id TEXT;   -- message publié par le bot
ALTER TABLE trainings ADD COLUMN reminded_at TEXT;          -- rappels de la veille envoyés
