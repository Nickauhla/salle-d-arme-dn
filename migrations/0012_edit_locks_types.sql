-- Verrous d'édition étendus aux exercices et aux lieux (SQLite ne modifie pas un CHECK : table recréée).
CREATE TABLE edit_locks_new (
  object_type TEXT NOT NULL CHECK (object_type IN ('training', 'larp', 'exercise', 'place')),
  object_id INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  token TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now')),   -- UTC, dernière activité
  PRIMARY KEY (object_type, object_id)
);
INSERT INTO edit_locks_new SELECT object_type, object_id, user_id, token, at FROM edit_locks;
DROP TABLE edit_locks;
ALTER TABLE edit_locks_new RENAME TO edit_locks;
