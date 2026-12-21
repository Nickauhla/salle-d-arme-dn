-- Mots-clés des GN, comme ceux des exercices (séparés par des virgules).
-- La liste des suggestions est l'union des mots-clés des GN et des exercices : commune à tous.
ALTER TABLE larps ADD COLUMN tags TEXT NOT NULL DEFAULT '';
