-- Lot 6 : lieux enregistrés. Les entraînements et GN gardent un lieu en texte libre ;
-- s'il correspond au nom d'un lieu enregistré, la fiche affiche son adresse, ses infos et la carte.

CREATE TABLE places (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL DEFAULT '',
  info TEXT NOT NULL DEFAULT '',
  lat REAL,   -- géocodé depuis l'adresse (OpenStreetMap Nominatim), NULL si introuvable
  lon REAL
);
