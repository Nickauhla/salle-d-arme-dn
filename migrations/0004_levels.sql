-- Lot 4 : niveau global (1 à 5), armes configurables, maîtrises par arme (à partir du niveau 3).

ALTER TABLE users ADD COLUMN level INTEGER CHECK (level BETWEEN 1 AND 5);   -- NULL = pas encore évalué

CREATE TABLE weapons (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  position INTEGER NOT NULL DEFAULT 0
);
INSERT INTO weapons (name, position) VALUES
  ('Épée', 1), ('Épée et bouclier', 2), ('Arme d’hast', 3), ('Deux armes', 4), ('Arme à deux mains', 5), ('Arc', 6);

CREATE TABLE user_masteries (
  user_id TEXT NOT NULL REFERENCES users(id),
  weapon_id INTEGER NOT NULL REFERENCES weapons(id),
  tier INTEGER NOT NULL CHECK (tier BETWEEN 1 AND 3),   -- 1 initié, 2 confirmé, 3 maître
  PRIMARY KEY (user_id, weapon_id)
);

-- Commentaire facultatif du référent sur un changement (niveau, maîtrise).
ALTER TABLE audit_log ADD COLUMN comment TEXT;
