-- Notifications du site (cloche de la barre de menu), lues une par une.
-- Le texte est figé à la création ; link est la vue du site à ouvrir (ex. 'gn-4').
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),   -- UTC
  read_at TEXT,
  sent_at TEXT   -- incluse dans le récapitulatif Discord du jour
);
CREATE INDEX notifications_user ON notifications(user_id, read_at);
