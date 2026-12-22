-- Avis des inscrits sur un entraînement : un fil par (séance, membre), lu par le membre et les référents.
CREATE TABLE feedback (
  id INTEGER PRIMARY KEY,
  training_id INTEGER NOT NULL REFERENCES trainings(id),
  member_id TEXT NOT NULL REFERENCES users(id),   -- le membre qui donne son avis : le fil est le sien
  author_id TEXT NOT NULL REFERENCES users(id),   -- qui a écrit ce message (le membre ou un référent)
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),   -- UTC
  edited_at TEXT
);
CREATE INDEX feedback_thread ON feedback(training_id, member_id, id);

ALTER TABLE trainings ADD COLUMN feedback_asked_at TEXT;   -- demandes d'avis du soir envoyées
ALTER TABLE users ADD COLUMN feedback_dm INTEGER NOT NULL DEFAULT 1;   -- 0 : ne pas me demander d'avis
