-- Verrous d'édition : une seule personne modifie un entraînement ou un GN à la fois.
-- Un verrou vaut 15 minutes après la dernière activité ; le jeton identifie l'onglet qui le détient.
CREATE TABLE edit_locks (
  object_type TEXT NOT NULL CHECK (object_type IN ('training', 'larp')),
  object_id INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  token TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now')),   -- UTC, dernière activité
  PRIMARY KEY (object_type, object_id)
);
