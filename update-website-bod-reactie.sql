-- Uitgevoerd op 2026-12-04: verkoper kan ons bod op de website accepteren/afwijzen
alter table public.web_submissions add column if not exists seller_reply text, add column if not exists seller_replied_at timestamptz;
-- + functie public.web_offer_respond(p_ref, p_email, p_accept, p_note): alleen bij status 'offer_sent'
