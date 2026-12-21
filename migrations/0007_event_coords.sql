-- Lot 6 bis : coordonnées du lieu choisi parmi les suggestions d'adresses (Photon), pour le plan de la fiche.
-- NULL si le lieu est saisi à la main ; un lieu enregistré (places) garde ses propres coordonnées.
ALTER TABLE trainings ADD COLUMN lat REAL;
ALTER TABLE trainings ADD COLUMN lon REAL;
ALTER TABLE larps ADD COLUMN lat REAL;
ALTER TABLE larps ADD COLUMN lon REAL;
