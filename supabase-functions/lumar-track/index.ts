// LUMAR – track & trace via Ship24. Alleen voor ingelogde leden. Sleutel: SHIP24_API_KEY (Supabase Secrets).
import { cors, json, requireMember, HttpError } from '../_shared/common.ts';

const API = 'https://api.ship24.com/public/v1';
let couriers: { courierCode: string; courierName: string }[] | null = null;

async function s24(path: string, init: RequestInit = {}) {
  const key = Deno.env.get('SHIP24_API_KEY');
  if (!key) throw new HttpError(400, 'De Ship24-sleutel ontbreekt. Zet SHIP24_API_KEY in Supabase bij Edge Functions → Secrets.');
  const r = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json; charset=utf-8', ...(init.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j?.errors?.[0]?.message || j?.message || `Ship24 gaf fout ${r.status}`;
    if (r.status === 401 || r.status === 403) throw new HttpError(400, 'Ship24 accepteert de sleutel niet. Controleer SHIP24_API_KEY en of je een Tracking API-abonnement hebt.');
    if (r.status === 429) throw new HttpError(429, 'Te veel verzoeken of het gratis maximum bij Ship24 is bereikt. Probeer het later opnieuw.');
    throw new HttpError(400, msg);
  }
  return j;
}

// Gekozen vervoerder (bijv. "PostNL") → Ship24-codes. Leeg = automatisch herkennen.
async function courierCodes(name: string) {
  if (!name) return undefined;
  if (!couriers) { const j = await s24('/couriers'); couriers = j?.data?.couriers || []; }
  const norm = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const n = norm(name);
  const codes = couriers!.filter(c => norm(c.courierName).startsWith(n) || norm(c.courierCode).startsWith(n)).map(c => c.courierCode);
  return codes.length ? codes.slice(0, 10) : undefined;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    await requireMember(req);
    const body = await req.json().catch(() => ({}));
    if (body.action !== 'track') throw new HttpError(400, 'Onbekende actie');
    const number = String(body.number || '').replace(/\s+/g, '').toUpperCase();
    if (number.length < 5) throw new HttpError(400, 'Vul een geldig trackingnummer in');
    const payload: Record<string, unknown> = { trackingNumber: number };
    const codes = await courierCodes(String(body.carrier || ''));
    if (codes) payload.courierCode = codes;
    if (body.postcode) payload.destinationPostCode = String(body.postcode).replace(/\s+/g, '').toUpperCase();
    const j = await s24('/trackers/track', { method: 'POST', body: JSON.stringify(payload) });
    const t = j?.data?.trackings?.[0] || {};
    const sh = t.shipment || {};
    const events = (t.events || []).map((e: any) => ({ date: e.occurrenceDatetime || e.datetime || null, status: e.status || '', location: e.location || '', milestone: e.statusMilestone || '', courier: e.courierCode || '' }))
      .sort((a: any, b: any) => String(b.date).localeCompare(String(a.date)));
    return json({
      number,
      trackerId: t.tracker?.trackerId || null,
      milestone: sh.statusMilestone || (events[0]?.milestone) || 'pending',
      eta: sh.delivery?.estimatedDeliveryDate || null,
      delivered: t.statistics?.timestamps?.deliveredDatetime || null,
      courier: (t.tracker?.courierCode || [])[0] || events[0]?.courier || null,
      events: events.slice(0, 40),
    });
  } catch (e: any) {
    const status = e instanceof HttpError ? e.status : 500;
    console.error(e);
    return json({ error: e?.message || String(e) }, status);
  }
});
