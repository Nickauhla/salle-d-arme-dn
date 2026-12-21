-- Bibliothèque : chaque fiche est un exercice, un jeu ou une référence.
ALTER TABLE exercises ADD COLUMN kind TEXT NOT NULL DEFAULT 'exercise' CHECK (kind IN ('exercise', 'game', 'reference'));
-- Motif du dernier refus, visible par l'auteur ; effacé à la validation.
ALTER TABLE exercises ADD COLUMN review_comment TEXT;

-- Google Agenda : 1 = à pousser vers l'agenda de l'association (toutes les séances existantes au départ).
ALTER TABLE trainings ADD COLUMN gcal_dirty INTEGER NOT NULL DEFAULT 1;
