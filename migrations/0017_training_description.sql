-- Description libre d’un entraînement (Markdown), indépendante du programme.
ALTER TABLE trainings ADD COLUMN description TEXT NOT NULL DEFAULT '';
