-- Lot 2 : base d'exercices, images, liens depuis les programmes.

CREATE TABLE exercises (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  weapons TEXT NOT NULL DEFAULT '',        -- armes concernées, séparées par des virgules
  level INTEGER CHECK (level BETWEEN 1 AND 5),
  minutes INTEGER,
  participants TEXT NOT NULL DEFAULT '',   -- ex. « 2 », « 6 à 10 »
  tags TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'validated', 'rejected')),
  author_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX exercises_status ON exercises(status);

-- Contenu ordonné d'une fiche. text : Markdown simple ; image : id d'image ; video : id YouTube.
CREATE TABLE exercise_blocks (
  id INTEGER PRIMARY KEY,
  exercise_id INTEGER NOT NULL REFERENCES exercises(id),
  position INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('text', 'image', 'video')),
  content TEXT NOT NULL
);
CREATE INDEX exercise_blocks_ex ON exercise_blocks(exercise_id, position);

-- Images stockées dans D1, découpées en morceaux pour rester sous les limites de taille.
CREATE TABLE images (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  uploader_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE image_chunks (
  image_id TEXT NOT NULL REFERENCES images(id),
  n INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (image_id, n)
);

ALTER TABLE program_items ADD COLUMN exercise_id INTEGER REFERENCES exercises(id);
