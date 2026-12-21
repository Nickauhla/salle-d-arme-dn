-- Réglages du site modifiables par les admins (ex. 'discord_channel' : salon des annonces du bot).
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- Salon où l'annonce a été publiée : elle reste modifiable après un changement de salon.
ALTER TABLE trainings ADD COLUMN discord_channel_id TEXT;
