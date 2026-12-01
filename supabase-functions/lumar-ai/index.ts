// LUMAR – AI-hulp: een bon of bestelbevestiging lezen en omzetten naar een inkoop; teksten vertalen. Alleen voor ingelogde leden.
import { admin, cors, json, requireMember, HttpError, BUCKET } from '../_shared/common.ts';

// Gratis: Google Gemini (GEMINI_API_KEY). Optioneel betaald: Anthropic (ANTHROPIC_API_KEY).
// Meerdere gratis modellen: is er één overvol, dan probeert de app automatisch de volgende
const GEMINI_MODELS = [...new Set([Deno.env.get('AI_MODEL'), 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'].filter(Boolean))] as string[];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Roept Gemini aan met herhaalpogingen; geeft de tekst van het antwoord terug
async function callGemini(payload: unknown) {
  const body = JSON.stringify(payload);
  const errors: string[] = [];
  for (const model of GEMINI_MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response, out: any;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': Deno.env.get('GEMINI_API_KEY')!, 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(45000) });
        out = await res.json().catch(() => ({}));
      } catch (e: any) { errors.push(`${model}: ${e?.name === 'TimeoutError' ? 'te traag' : e?.message}`); break; }
      if (res.ok) {
        const text = out?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '';
        if (text) return text;
        errors.push(`${model}: leeg antwoord (${out?.candidates?.[0]?.finishReason || out?.promptFeedback?.blockReason || '?'})`); break;
      }
      const msg = out?.error?.message || res.statusText;
      if (res.status === 400 && /api key|API_KEY/i.test(msg)) throw new HttpError(400, 'De GEMINI_API_KEY in Supabase klopt niet. Maak een nieuwe sleutel in Google AI Studio.');
      errors.push(`${model}: ${res.status} ${msg}`);
      // overvol of tijdelijk mislukt: kort wachten en nog één keer; anders meteen het volgende model
      if ((res.status === 503 || res.status === 500 || /high demand|overloaded|unavailable/i.test(msg)) && attempt === 0) { await sleep(1500); continue; }
      break;
    }
  }
  console.error('Gemini mislukt', errors);
  const busy = errors.every(e => /503|500|429|high demand|overloaded|quota|te traag/i.test(e));
  throw new HttpError(busy ? 503 : 400, busy ? 'Google Gemini is op dit moment overvol (gratis versie). Probeer het over een minuutje opnieuw.' : 'AI: ' + errors.slice(-1)[0]);
}

const ORDER_TOOL = {
  name: 'record_order',
  description: 'Leg de gegevens van een inkoopbon of bestelbevestiging van horloges vast.',
  input_schema: {
    type: 'object',
    properties: {
      supplier: { type: 'string', description: 'Naam van de winkel, leverancier of verkoper (bijv. TicDistribution.eu, Vinted-gebruikersnaam)' },
      platform: { type: 'string', description: 'Platform als het via een marktplaats ging: Vinted, Marktplaats, Chrono24, Catawiki, eBay. Anders leeg.' },
      order_number: { type: 'string' },
      order_date: { type: 'string', description: 'Besteldatum als YYYY-MM-DD, leeg als onbekend' },
      currency: { type: 'string', description: 'ISO-valuta, bijv. EUR' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            brand: { type: 'string', description: 'Horlogemerk, bijv. Tissot. Leid af uit referentie of omschrijving als het er niet letterlijk staat.' },
            model: { type: 'string', description: 'Modellijn, kort, bijv. PRX, Seastar, Seamaster 300M. Leid af uit de referentie als je die herkent.' },
            reference: { type: 'string', description: 'Referentienummer precies zoals op de bon' },
            description: { type: 'string' },
            quantity: { type: 'integer', minimum: 1 },
            unit_price: { type: 'number', description: 'Prijs per stuk vóór de orderkorting, zoals op de bon' },
          },
          required: ['brand', 'model', 'quantity', 'unit_price'],
        },
      },
      discount: { type: 'number', description: 'Totale korting op de producten (positief getal). Verzendkorting hoort hier NIET bij.' },
      shipping: { type: 'number', description: 'Verzendkosten NA verzendkorting (gratis verzending = 0)' },
      buyer_protection: { type: 'number', description: 'Garantie, kopersbescherming, verzekering' },
      other_costs: { type: 'number', description: 'Overige kosten: invoerrechten, duty paid delivery, douane, servicekosten, transactiekosten' },
      total: { type: 'number', description: 'Eindbedrag dat betaald moet worden' },
      notes: { type: 'string', description: 'Korte opmerking in het Nederlands als iets onzeker is, anders leeg' },
    },
    required: ['items', 'total'],
  },
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    await requireMember(req);
    const body = await req.json().catch(() => ({}));
    if (!['scan-receipt', 'translate', 'link'].includes(body.action)) throw new HttpError(400, 'Onbekende actie');
    if (body.action === 'link') return json(await readListing(String(body.url || '')));
    if (!Deno.env.get('GEMINI_API_KEY') && !Deno.env.get('ANTHROPIC_API_KEY')) throw new HttpError(400, 'De AI is nog niet ingesteld: zet GEMINI_API_KEY in de Supabase-secrets.');
    if (body.action === 'translate') {
      const text = String(body.text || '').slice(0, 4000).trim();
      if (!text) return json({ text: '' });
      const prompt = `Translate this Dutch description of a pre-owned watch into natural British English for a watch shop website. Keep it short, keep model names and numbers unchanged, do not add anything. Reply with the translation only.\n\n${text}`;
      const out = Deno.env.get('GEMINI_API_KEY') ? await geminiText(prompt) : await claudeText(prompt);
      return json({ text: out.trim() });
    }
    const db = admin();
    let path = body.path as string | undefined, mime = body.mime as string | undefined, extraText = '';
    if (body.mail_id) {
      const { data: it } = await db.from('items').select('data').eq('id', body.mail_id).maybeSingle();
      if (!it) throw new HttpError(404, 'Mail niet gevonden');
      const m = it.data as any;
      const att = (m.attachments || []).find((a: any) => /pdf|image/.test(a.mime));
      if (att) { path = att.path; mime = att.mime; }
      else if (m.body_path) { path = m.body_path; mime = 'text/plain'; }
      extraText = `Mail van: ${m.from || ''}\nOnderwerp: ${m.subject || ''}\nDatum: ${m.date || ''}`;
    }
    if (!path) throw new HttpError(400, 'Geen bon gevonden om te lezen');
    const { data: file, error } = await db.storage.from(BUCKET).download(path);
    if (error) throw error;
    const bytes = new Uint8Array(await file.arrayBuffer());
    mime = (mime || file.type || '').split(';')[0] || (path.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
    const prompt = `${extraText}\n\nDit is een bon of bestelbevestiging van een horloge-inkoop voor LUMAR Watches. Lees alle horloges uit (één regel per referentie, met aantal), de orderkorting, verzendkosten na verzendkorting, garantie/kopersbescherming, overige kosten zoals invoerrechten, en het eindbedrag. Controleer dat som(aantal × prijs) − korting + verzending + garantie + overige = eindbedrag; zet anders een opmerking in notes.`;
    const isText = !(mime === 'application/pdf' || mime.startsWith('image/'));
    const order = Deno.env.get('GEMINI_API_KEY') ? await gemini(bytes, mime, isText, prompt) : await claude(bytes, mime, isText, prompt);
    return json({ order, source_path: path });
  } catch (e: any) {
    console.error(e);
    return json({ error: e?.message || String(e) }, e instanceof HttpError ? e.status : 500);
  }
});

function b64(bytes: Uint8Array) {
  let s = ''; const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

// Gemini (gratis laag via Google AI Studio)
function toGemini(x: any): any {
  if (Array.isArray(x)) return x.map(toGemini);
  if (!x || typeof x !== 'object') return x;
  const o: any = {};
  for (const [k, v] of Object.entries(x)) {
    if (k === 'minimum') continue;
    o[k] = k === 'type' ? String(v).toUpperCase() : toGemini(v);
  }
  return o;
}
async function gemini(bytes: Uint8Array, mime: string, isText: boolean, prompt: string) {
  const parts: unknown[] = isText ? [{ text: new TextDecoder().decode(bytes).slice(0, 40000) }] : [{ inline_data: { mime_type: mime === 'image/jpg' ? 'image/jpeg' : mime, data: b64(bytes) } }];
  parts.push({ text: prompt });
  const body = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: toGemini(ORDER_TOOL.input_schema) } });
  const text = await callGemini(JSON.parse(body));
  try { return JSON.parse(text.replace(/^```(?:json)?\s*|```\s*$/g, '')); } catch { throw new HttpError(400, 'De AI kon de bon niet lezen. Probeer een scherpere foto of de pdf.'); }
}

// Anthropic (alleen als je die sleutel zelf instelt; betaald)
async function claude(bytes: Uint8Array, mime: string, isText: boolean, prompt: string) {
  const content: unknown[] = [];
  if (mime === 'application/pdf') content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64(bytes) } });
  else if (!isText) content.push({ type: 'image', source: { type: 'base64', media_type: mime === 'image/jpg' ? 'image/jpeg' : mime, data: b64(bytes) } });
  else content.push({ type: 'text', text: new TextDecoder().decode(bytes).slice(0, 40000) });
  content.push({ type: 'text', text: prompt + ' Gebruik de tool record_order.' });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: Deno.env.get('CLAUDE_MODEL') || 'claude-sonnet-5-5', max_tokens: 2000, tools: [ORDER_TOOL], tool_choice: { type: 'tool', name: 'record_order' }, messages: [{ role: 'user', content }] }),
  });
  const out = await res.json();
  if (!res.ok) throw new HttpError(400, 'AI: ' + (out?.error?.message || res.statusText));
  const tool = (out.content || []).find((c: any) => c.type === 'tool_use');
  if (!tool) throw new HttpError(400, 'De AI kon de bon niet lezen');
  return tool.input;
}

// Korte tekst (vertaling) zonder vast schema
async function geminiText(prompt: string) {
  return await callGemini({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } });
}
async function claudeText(prompt: string) {
  const res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: Deno.env.get('CLAUDE_MODEL') || 'claude-haiku-5-5', max_tokens: 800, messages: [{ role: 'user', content: prompt }] }) });
  const out = await res.json();
  if (!res.ok) throw new HttpError(400, 'AI: ' + (out?.error?.message || res.statusText));
  return (out.content || []).map((c: any) => c.text || '').join('');
}

// ───────── Advertentie-link uitlezen (wishlist): titel, prijs en foto's ─────────
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const decode = (t: string) => t.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&euro;/g, '€').replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d));
function metas(html: string) {
  const out: Record<string, string[]> = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = (tag.match(/(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i) || [])[1]?.toLowerCase();
    const val = (tag.match(/content\s*=\s*["']([^"']*)["']/i) || [])[1];
    if (key && val) (out[key] ||= []).push(decode(val));
  }
  return out;
}
function jsonLd(html: string) {
  const found: any[] = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1].trim()); const walk = (x: any) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (x['@graph']) walk(x['@graph']); found.push(x); } }; walk(j); } catch { /* ongeldig */ }
  }
  return found.find(x => /product|vehicle|offer/i.test(String(x['@type']))) || null;
}
const num = (v: any) => { if (v == null) return null; const s = String(v).replace(/[^\d,.\-]/g, ''); if (!s) return null; const t = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); const n = parseFloat(t); return isFinite(n) && n > 0 ? n : null; };

async function readListing(url: string) {
  if (!/^https?:\/\//i.test(url)) throw new HttpError(400, 'Plak een volledige link (https://…)');
  const host = new URL(url).hostname.replace(/^www\./, '');
  let html = '', status = 0;
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, 'accept': 'text/html,application/xhtml+xml', 'accept-language': 'nl-NL,nl;q=0.9,en;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    status = r.status; html = r.ok ? (await r.text()).slice(0, 2_000_000) : '';
  } catch { /* geblokkeerd of te traag */ }
  if (!html) throw new HttpError(400, `${host} laat de app de advertentie niet uitlezen${status ? ` (code ${status})` : ''}. Vul de gegevens zelf in; de link wordt wel bewaard.`);
  const m = metas(html), ld = jsonLd(html);
  const offer = Array.isArray(ld?.offers) ? ld.offers[0] : ld?.offers;
  const title = ld?.name || m['og:title']?.[0] || (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '';
  let price = num(offer?.price ?? offer?.lowPrice) ?? num(m['product:price:amount']?.[0] ?? m['og:price:amount']?.[0] ?? m['price']?.[0]);
  const currency = offer?.priceCurrency || m['product:price:currency']?.[0] || m['og:price:currency']?.[0] || 'EUR';
  const imgs = new Set<string>();
  const ldImg = ld?.image; for (const i of (Array.isArray(ldImg) ? ldImg : ldImg ? [ldImg] : [])) imgs.add(typeof i === 'string' ? i : i?.url || i?.contentUrl);
  for (const i of m['og:image'] || []) imgs.add(i);
  for (const i of m['twitter:image'] || []) imgs.add(i);
  const images = [...imgs].filter(Boolean).map(i => new URL(decode(i), url).href).filter(i => /^https?:/.test(i)).slice(0, 8);
  // merk/model/referentie (en prijs als die ontbrak) laten bepalen door de AI uit titel en beschrijving
  const desc = (ld?.description || m['og:description']?.[0] || '').slice(0, 1500);
  let info: any = {};
  if (Deno.env.get('GEMINI_API_KEY')) {
    try {
      const text = await callGemini({ contents: [{ role: 'user', parts: [{ text: `Dit is een advertentie van een horloge op ${host}.\nTitel: ${title}\nBeschrijving: ${desc}\nPrijs volgens de pagina: ${price ?? 'onbekend'} ${currency}\n\nGeef merk, model (kort, bijv. "PRX 40" of "Seamaster 300M"), referentienummer (alleen als het er echt staat) en de vraagprijs als getal.` }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: { type: 'OBJECT', properties: { brand: { type: 'STRING' }, model: { type: 'STRING' }, reference: { type: 'STRING' }, price: { type: 'NUMBER' } } } } });
      info = JSON.parse(text);
    } catch { /* AI niet beschikbaar: alleen de titel gebruiken */ }
  }
  if (!price && info.price > 0) price = info.price;
  // foto's opslaan in de app (advertenties verdwijnen vaak)
  const db = admin(), photos: string[] = [];
  for (const src of images.slice(0, 6)) {
    try {
      const r = await fetch(src, { headers: { 'user-agent': UA, referer: url }, signal: AbortSignal.timeout(15000) });
      const type = (r.headers.get('content-type') || '').split(';')[0];
      if (!r.ok || !type.startsWith('image/')) continue;
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.length < 3000 || bytes.length > 12e6) continue;
      const path = `wish/${crypto.randomUUID()}.${type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'}`;
      const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: type });
      if (!error) photos.push(path);
    } catch { /* foto overslaan */ }
  }
  return { url, host, title: decode(String(title)).trim(), brand: info.brand || '', model: info.model || '', reference: info.reference || '', price, currency, photos };
}
