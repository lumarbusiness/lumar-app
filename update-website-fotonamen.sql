-- Uitgevoerd op 2026-12-12: namen per websitefoto
alter table public.watches add column if not exists web_photo_captions jsonb not null default '[]'::jsonb;
-- web_catalog() geeft nu ook photo_captions terug (opnieuw aangemaakt, rechten voor anon/authenticated)
