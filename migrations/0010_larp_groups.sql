-- Groupes des GN : un référent (ou tout participant, selon le mode) organise les participants en groupes.
-- Mode : 'referent' (seuls les référents), 'join' (référents créent, chaque participant choisit son groupe), 'open' (tout participant).
ALTER TABLE larps ADD COLUMN group_mode TEXT NOT NULL DEFAULT 'join' CHECK (group_mode IN ('referent', 'join', 'open'));

CREATE TABLE larp_groups (
  id INTEGER PRIMARY KEY,
  larp_id INTEGER NOT NULL REFERENCES larps(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  leader_id TEXT REFERENCES users(id),       -- chef membre du site…
  leader_name TEXT NOT NULL DEFAULT '',      -- …ou saisi à la main (l'un exclut l'autre)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX larp_groups_larp ON larp_groups(larp_id);

-- Une personne est dans au plus un groupe par GN. user_id NULL : personne saisie à la main (name).
CREATE TABLE larp_group_members (
  id INTEGER PRIMARY KEY,
  larp_id INTEGER NOT NULL REFERENCES larps(id),
  group_id INTEGER NOT NULL REFERENCES larp_groups(id),
  user_id TEXT REFERENCES users(id),
  name TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX larp_group_members_user ON larp_group_members(larp_id, user_id);
CREATE INDEX larp_group_members_group ON larp_group_members(group_id);
