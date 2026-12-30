import config from './config.js';
import { createStore } from './store.js';
import {
  n, round2, STATUS, ACTIVE, PLATFORMS, EXPENSE_CATEGORIES, BOX_PAPERS, BANK_TYPES, splitMoney, marginVat,
  watchProfit, calc, bankBalance, pendingPayments, partnerCapital, actionItems, daysBetween, monthlyResults,
  quarterlyVat, groupSold, linkedReturnCosts, toCsv, inPeriod, customerReturns, capitalizedSum, purchaseAmount,
  vatOwed, reconcile, receiptRecords, missingReceipts, MANUAL_BANK_TYPES,
  vatReturn, quarterOf, vatRef, incomeTax, taxPot, taxYear, hoursByPerson, isOfficial, vatOn, arrivedDate,
} from './logic.js';

// ───────────── Hulpjes ─────────────
let store;
let route = { mod: 'home', page: null };
const ui = { stockFilter: 'active', stockSearch: '', period: 'year', salesPeriod: 'year', expensePeriod: 'year', taskOwner: 'all', ideaFilter: 'open', wishFilter: 'searching', postFilter: 'open', calMonth: null, docFilter: 'all', receiptFilter: 'missing', vatYear: null, vatQ: null, taxYear: null, hoursPerson: 'all', mailFilter: 'new' };
const $ = (s, el = document) => el.querySelector(s);
const S = () => store.state;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
const euro = v => fmt.format(n(v));
const fdate = d => d ? new Date(d + 'T12:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const watchById = id => S().watches.find(w => w.id === id);
const wname = w => w ? `${w.brand} ${w.model}` : 'Onbekend horloge';
const partners = () => S().settings.partners || ['Luuk', 'Marijn'];
const signed = v => `<b class="${n(v) < 0 ? 'bad' : 'good'}">${euro(v)}</b>`;
const hist = (w, text, date = today()) => {
  const h = [...(w?.history || [])], by = store.user?.name || '', last = h[h.length - 1];
  if (last && last.text === text && last.date === date && (last.by || '') === by) { h[h.length - 1] = { ...last, n: (last.n || 1) + 1 }; return h; }
  return [...h, { date, text, by }];
};
// Geschiedenis rustig tonen: gelijke regels achter elkaar (zelfde dag, tekst en persoon) samenvoegen
const histGroups = list => list.reduce((out, h) => { const p = out[out.length - 1]; if (p && p.text === h.text && p.date === h.date && (p.by || '') === (h.by || '')) p.n += (h.n || 1); else out.push({ ...h, n: h.n || 1 }); return out; }, []);
const statusChip = s => `<span class="chip st-${s}">${STATUS[s] || s}</span>`;
const options = (list, sel) => list.map(o => {
  const [v, l] = Array.isArray(o) ? o : [o, o];
  return `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
}).join('');

function toast(msg, kind = '') {
  const t = $('#toast'); t.textContent = msg; t.className = `toast show ${kind}`;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast', 3200);
}

function periodRange(key) {
  const t = today(), y = +t.slice(0, 4), m = +t.slice(5, 7);
  if (key === 'year') return { from: `${y}-01-01`, to: `${y}-12-31`, label: `${y}` };
  if (key === 'lastyear') return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `${y - 1}` };
  if (key === 'quarter') { const q = Math.ceil(m / 3); return { from: `${y}-${String(q * 3 - 2).padStart(2, '0')}-01`, to: new Date(Date.UTC(y, q * 3, 0)).toISOString().slice(0, 10), label: `K${q} ${y}` }; }
  if (key === 'month') return { from: `${t.slice(0, 7)}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10), label: new Date(t).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' }) };
  return { from: '', to: '', label: 'Alles' };
}
const PERIODS = [['month', 'Deze maand'], ['quarter', 'Dit kwartaal'], ['year', 'Dit jaar'], ['lastyear', 'Vorig jaar'], ['all', 'Alles']];
const periodSelect = (key, uiKey) => `<select class="period" data-uikey="${uiKey}">${options(PERIODS, key)}</select>`;

async function compressImage(file, max = 1600) {
  if (file?.__path) return file;
  if (!file || !file.type.startsWith('image/')) return file;
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.82));
}
const uploadPhoto = async f => f ? store.upload(await compressImage(f), 'photos') : null;
// Website-foto's moeten JPG/PNG/WebP zijn (HEIC van een iPhone kan een browser op Windows niet lezen)
async function webPhoto(file) {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) throw new Error(`"${file.name}" kan niet worden gelezen (waarschijnlijk een HEIC-foto van een iPhone). Zet op de iPhone Instellingen → Camera → Formaten op "Meest compatibel", of stuur de foto eerst door als JPG.`);
  const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error(`"${file.name}" kon niet worden omgezet naar JPG.`);
  return blob;
}
const uploadReceipt = async f => f ? store.upload(f.type.startsWith('image/') ? await compressImage(f, 2200) : f, 'receipts') : null;

// ───────────── Formulieren en panelen ─────────────
function fieldHtml(f) {
  if (f.type === 'html') return `<div class="field ${f.wide ? 'wide' : ''}" data-field="${f.name || ''}">${f.html}</div>`;
  if (f.type === 'section') return `<div class="field wide section-title" data-field="${f.name || ''}">${esc(f.label)}</div>`;
  const req = f.required ? 'required' : '';
  const v = f.value ?? '';
  let input;
  if (f.type === 'select') input = `<select name="${f.name}" ${req}>${options(f.options, v)}</select>`;
  else if (f.type === 'textarea') input = `<textarea name="${f.name}" rows="${f.rows || 3}" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
  else if (f.type === 'money') input = `<input name="${f.name}" type="number" step="0.01" min="${f.allowNegative ? '' : '0'}" inputmode="decimal" value="${esc(v)}" placeholder="0,00" ${req}>`;
  else if (f.type === 'file') {
    const acc = f.accept || 'image/*,application/pdf';
    const kind = /pdf|docx/.test(acc) ? 'receipts' : 'photos';
    input = `<input name="${f.name}" type="file" accept="${acc}" ${f.multiple ? 'multiple' : ''}>`;
    if (!f.multiple && integ?.onedrive?.connected) input = `<div class="file-pick">${input}<button type="button" class="btn small od-pick" data-odpick="${f.name}" data-kind="${kind}" data-any="${/docx/.test(acc) ? 1 : ''}">☁ Uit OneDrive</button></div><small class="od-chosen" hidden></small>`;
  }
  else if (f.type === 'checkbox') return `<label class="field check ${f.wide ? 'wide' : ''}" data-field="${f.name}"><input name="${f.name}" type="checkbox" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
  else input = `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" ${req} ${f.list ? `list="dl-${f.name}"` : ''}>${f.list ? `<datalist id="dl-${f.name}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`;
  // Veld met een klein vinkje eronder ("Weet ik nog niet") in plaats van een los vakje ernaast
  if (f.unknown) return `<div class="field ${f.wide ? 'wide' : ''}" data-field="${f.name}"><span>${esc(f.label)}</span>${input}<label style="display:flex;align-items:center;gap:7px;margin-top:6px;font-size:13px;font-weight:500;color:var(--muted);cursor:pointer;width:max-content"><input type="checkbox" name="${f.unknown.name}" style="width:16px;height:16px;min-height:0;margin:0;padding:0;flex:none;accent-color:var(--gold)" ${f.unknown.value ? 'checked' : ''}>${esc(f.unknown.label)}</label></div>`;
  return `<label class="field ${f.wide ? 'wide' : ''}" data-field="${f.name}"><span>${esc(f.label)}</span>${input}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`;
}

function formValues(form) {
  const d = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'file') d[el.name] = el.multiple ? [...el.files] : el.files[0] || odFile(el);
    else if (el.type === 'checkbox') d[el.name] = el.checked;
    else d[el.name] = el.value;
  }
  return d;
}

function openDialog(inner, cls = '') {
  const dlg = document.createElement('dialog');
  dlg.className = `modal ${cls}`;
  dlg.innerHTML = inner;
  $('#modalRoot').append(dlg);
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  return dlg;
}

function openForm({ eyebrow = '', title, intro = '', fields, submit = 'Opslaan', danger = false, onSubmit, onInput, onDelete }) {
  const dlg = openDialog(`<form class="modal-body" novalidate>
    <header><div><div class="eyebrow">${esc(eyebrow)}</div><h2>${esc(title)}</h2></div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header>
    ${intro ? `<p class="muted intro">${intro}</p>` : ''}
    <div class="grid">${fields.map(fieldHtml).join('')}</div>
    <footer>${onDelete ? '<button type="button" class="btn ghost danger-text left" data-del>Verwijderen</button>' : ''}<button type="button" class="btn" data-close>Annuleren</button><button class="btn ${danger ? 'danger' : 'primary'}" type="submit">${esc(submit)}</button></footer>
  </form>`);
  const form = $('form', dlg);
  $('[data-del]', dlg)?.addEventListener('click', async () => { try { if (await onDelete() !== false) { dlg.close(); render(); } } catch (err) { toast(err.message, 'bad'); } });
  const sync = () => {
    const d = formValues(form);
    for (const f of fields) if (f.show && f.name) {
      const el = form.querySelector(`[data-field="${f.name}"]`); if (!el) continue;
      const vis = !!f.show(d);
      el.hidden = !vis;
      el.querySelectorAll('input,select,textarea').forEach(i => { i.disabled = !vis; });
    }
    for (const f of fields) if (f.unknown) {
      const cb = form.elements[f.unknown.name], inp = form.elements[f.name]; if (!cb || !inp) continue;
      const hid = !!inp.closest('[data-field]')?.hidden;
      if (cb.checked) inp.value = '';
      inp.disabled = hid || cb.checked; cb.disabled = hid;
      inp.placeholder = cb.checked ? (f.unknown.placeholder || 'Weet ik nog niet') : (f.placeholder || '');
    }
    onInput?.(formValues(form), form);
  };
  form.addEventListener('input', sync); form.addEventListener('change', sync); sync();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const missing = [...form.querySelectorAll('[required]')].find(i => !i.disabled && !String(i.value).trim());
    if (missing) { missing.focus(); toast('Vul alle verplichte velden in', 'bad'); return; }
    const btn = form.querySelector('[type=submit]'); btn.disabled = true; btn.classList.add('busy');
    try {
      const res = await onSubmit(formValues(form), form);
      if (res !== false) { dlg.close(); render(); }
    } catch (err) { console.error(err); toast(err.message || 'Er ging iets mis', 'bad'); }
    finally { btn.disabled = false; btn.classList.remove('busy'); }
  });
  setTimeout(() => { if (!form.contains(document.activeElement)) form.querySelector('input:not([type=hidden]):not([disabled]),select')?.focus(); }, 30);
  return { dlg, form };
}

function confirmDialog(title, text, label = 'Verwijderen') {
  return new Promise(res => {
    let ok = false;
    const dlg = openDialog(`<div class="modal-body small"><header><div><h2>${esc(title)}</h2></div></header><p class="muted">${text}</p>
      <footer><button class="btn" data-close>Annuleren</button><button class="btn danger" data-ok>${esc(label)}</button></footer></div>`);
    $('[data-ok]', dlg).onclick = () => { ok = true; dlg.close(); };
    dlg.addEventListener('close', () => res(ok));
  });
}

// ───────────── Boekingen ─────────────
const addBank = (row) => store.insert('bank_entries', { date: today(), ...row, amount: round2(row.amount) });
async function removeBankRef(ref) {
  for (const e of S().bank_entries.filter(e => e.reference_id === ref)) await store.remove('bank_entries', e.id);
}
const paymentOptions = [['paid', 'Betaald vanaf zakelijke rekening'], ['pending', 'Nog te betalen'], ['private', 'Privé betaald door vennoot']];

// ───────────── Merken en modellen (lijst om uit te kiezen) ─────────────
function catalog() {
  const saved = S().settings.catalog;
  const c = {};
  if (saved && typeof saved === 'object') for (const [b, ms] of Object.entries(saved)) c[b] = [...(ms || [])];
  else for (const w of S().watches) if (w.brand) { (c[w.brand] ||= []); if (w.model && !c[w.brand].includes(w.model)) c[w.brand].push(w.model); }
  for (const b in c) c[b].sort((x, y) => x.localeCompare(y, 'nl'));
  return Object.fromEntries(Object.entries(c).sort(([a], [b]) => a.localeCompare(b, 'nl')));
}
async function saveCatalog(c) { await store.setSetting('catalog', c); }
async function addToCatalog(brand, model) {
  brand = (brand || '').trim(); model = (model || '').trim(); if (!brand) return;
  const c = catalog(); const had = c[brand] && (!model || c[brand].includes(model));
  if (had) return; (c[brand] ||= []); if (model && !c[brand].includes(model)) c[brand].push(model);
  await saveCatalog(c);
}
const brandOptions = (cur = '') => { const bs = Object.keys(catalog()); if (cur && !bs.includes(cur)) bs.push(cur);
  return `<option value="">Kies merk…</option>${bs.map(b => `<option ${b === cur ? 'selected' : ''}>${esc(b)}</option>`).join('')}<option value="__new">＋ Nieuw merk…</option>`; };
const modelOptions = (brand, cur = '') => { const ms = [...(catalog()[brand] || [])]; if (cur && !ms.includes(cur)) ms.push(cur);
  return `<option value="">${brand ? 'Kies model…' : 'Eerst merk'}</option>${ms.map(m => `<option ${m === cur ? 'selected' : ''}>${esc(m)}</option>`).join('')}${brand ? '<option value="__new">＋ Nieuw model…</option>' : ''}`; };
// Merk/model-keuzelijsten: '＋ Nieuw…' vraagt een naam en zet die meteen in de lijst
async function catalogChange(sel, brandSel, modelSel) {
  if (sel === brandSel) {
    if (brandSel.value === '__new') {
      const name = (prompt('Naam van het nieuwe merk:') || '').trim();
      if (name) await addToCatalog(name);
      brandSel.innerHTML = brandOptions(name); brandSel.value = name;
    }
    modelSel.innerHTML = modelOptions(brandSel.value);
  } else if (sel === modelSel && modelSel.value === '__new') {
    const name = (prompt(`Nieuw model van ${brandSel.value}:`) || '').trim();
    if (name) await addToCatalog(brandSel.value, name);
    modelSel.innerHTML = modelOptions(brandSel.value, name); modelSel.value = name;
  }
}

// Inkoop (één horloge of bundel)
function purchaseForm(opts = {}) {
  const pre = opts.prefill || {};
  const watchFields = i => `
    <div class="batch-row" data-row="${i}">
      <div class="batch-no">${i + 1}</div>
      <select class="b-brand" aria-label="Merk">${brandOptions()}</select>
      <select class="b-model" aria-label="Model">${modelOptions('')}</select>
      <input class="b-ref" placeholder="Referentie" aria-label="Referentie">
      <input class="b-price" type="number" step="0.01" min="0" inputmode="decimal" placeholder="Prijs €" aria-label="Prijs op de bon">
      <input class="b-est" type="number" step="0.01" min="0" inputmode="decimal" placeholder="Waarde €" aria-label="Geschatte verkoopwaarde">
      <input class="b-disc" type="number" step="0.01" min="0" inputmode="decimal" placeholder="Korting €" aria-label="Korting">
      <input class="b-share" type="number" step="0.01" min="0" inputmode="decimal" placeholder="Kosten €" aria-label="Kosten">
      <label class="b-photo" title="Foto toevoegen"><input type="file" accept="image/*" class="b-photo-in" hidden><span>📷</span>${integ?.onedrive?.connected ? '<button type="button" class="b-od" data-odpick-row title="Foto uit OneDrive">☁</button>' : ''}</label>
      <span class="b-alloc muted"></span>
      <button type="button" class="x b-del" title="Verwijderen">×</button>
    </div>`;
  const f = openForm({
    eyebrow: 'Nieuwe inkoop', title: 'Horloge inkopen', submit: 'Inkoop opslaan',
    fields: [
      { name: 'mode', label: 'Soort inkoop', type: 'select', options: [['single', 'Eén horloge'], ['batch', 'Bundel: meerdere horloges in één bestelling']], wide: true },
      { name: 'brand', label: 'Merk', type: 'html', show: d => d.mode === 'single', html: `<label class="field"><span>Merk</span><select name="brand">${brandOptions(pre.brand || '')}</select></label>` },
      { name: 'model', label: 'Model', type: 'html', show: d => d.mode === 'single', html: `<label class="field"><span>Model</span><select name="model">${modelOptions(pre.brand || '', pre.model || '')}</select></label>` },
      { name: 'reference', label: 'Referentienummer', value: pre.reference, show: d => d.mode === 'single' },
      { name: 'serial', label: 'Serienummer', show: d => d.mode === 'single', unknown: { name: 'serial_later', label: 'Weet ik nog niet · later invullen', placeholder: 'Later invullen' } },
      { name: 'year', label: 'Bouwjaar', placeholder: 'bv. 2019 of ca. 1975', show: d => d.mode === 'single', unknown: { name: 'year_unknown', label: 'Weet ik nog niet', placeholder: 'Onbekend' } },
      { name: 'condition', label: 'Staat', type: 'select', options: ['', 'Nieuw', 'Als nieuw', 'Zeer goed', 'Goed', 'Redelijk', 'Defect / voor onderdelen'], show: d => d.mode === 'single' },
      { name: 'box_papers', label: 'Box & papieren', type: 'select', options: [['', '—'], ...Object.entries(BOX_PAPERS)], show: d => d.mode === 'single' },
      { type: 'section', label: 'Inkoop' },
      { name: 'purchase_date', label: 'Inkoopdatum', type: 'date', value: today(), required: true },
      { name: 'platform', label: 'Platform', type: 'select', options: PLATFORMS },
      { name: 'seller', label: 'Verkoper', placeholder: 'Naam of gebruikersnaam', show: d => d.mode === 'single' },
      { name: 'seller_b', label: 'Leverancier / verkoper', placeholder: 'Naam van de leverancier of verkoper', list: [...new Set(S().watches.map(w => w.seller).filter(Boolean))].sort(), show: d => d.mode === 'batch' },
      { name: 'reference_no', label: 'Bestelnummer / notitie', show: d => d.mode === 'batch' },
      { name: 'paid_total', label: 'Totaal te betalen volgens de bon (€)', type: 'money', show: d => d.mode === 'batch', hint: 'Het eindbedrag op de bon. Onderaan zie je of alles klopt.' },
      { name: 'purchase_price', label: 'Inkoopprijs (€)', type: 'money', required: true, value: pre.purchase_price, show: d => d.mode === 'single', hint: 'Wat je aan de verkoper betaalt' },
      { name: 'extra_costs', label: 'Extra kosten (€)', type: 'money', show: d => d.mode === 'single', hint: 'Verzending, kopersbescherming, service' },
      { name: 'estimated_value', label: 'Geschatte verkoopwaarde (€)', type: 'money', value: pre.estimated_value, show: d => d.mode === 'single' },
      { name: 'discount', label: 'Korting op de bestelling (€)', type: 'money', show: d => d.mode === 'batch' },
      { name: 'disc_alloc', label: 'Korting verdelen', type: 'select', options: [['proportional', 'Naar verhouding van de prijs'], ['equal', 'Gelijk verdelen'], ['manual', 'Handmatig per horloge']], show: d => d.mode === 'batch' },
      { name: 'allocation', label: 'Kosten zelf per horloge invullen?', type: 'select', options: [['per_type', 'Nee, verdelen zoals hierboven'], ['manual', 'Ja, handmatig per horloge']], show: d => d.mode === 'batch' },
      { name: 'shipping', label: 'Verzendkosten (€)', type: 'money', show: d => d.mode === 'batch', hint: 'Na eventuele verzendkorting (gratis verzending = 0).' },
      { name: 'alloc_shipping', label: 'Verzendkosten verdelen', type: 'select', options: [['proportional', 'Naar verhouding van de prijs'], ['equal', 'Gelijk per horloge']], show: d => d.mode === 'batch' && d.allocation !== 'manual' },
      { name: 'protection', label: 'Kopersbescherming / garantie (€)', type: 'money', show: d => d.mode === 'batch' },
      { name: 'alloc_protection', label: 'Garantie verdelen', type: 'select', value: 'equal', options: [['proportional', 'Naar verhouding van de prijs'], ['equal', 'Gelijk per horloge']], show: d => d.mode === 'batch' && d.allocation !== 'manual' },
      { name: 'other', label: 'Overige kosten, bijv. invoerrechten (€)', type: 'money', show: d => d.mode === 'batch' },
      { name: 'alloc_other', label: 'Overige kosten verdelen', type: 'select', options: [['proportional', 'Naar verhouding van de prijs'], ['equal', 'Gelijk per horloge']], show: d => d.mode === 'batch' && d.allocation !== 'manual' },
      { name: 'rows', type: 'html', wide: true, show: d => d.mode === 'batch', html: `<div class="batch"><div class="batch-head"><span>Horloges in deze bestelling</span><button type="button" class="btn small" data-addrow>＋ Horloge</button></div><div class="batch-cols"><span></span><span>Merk</span><span>Model</span><span>Referentie</span><span>Prijs (bon)</span><span>Waarde</span><span class="c-disc">Korting</span><span class="c-share">Kosten</span><span>Foto</span><span>Kostprijs</span><span></span></div><div class="batch-rows">${watchFields(0)}${watchFields(1)}</div><div class="batch-sum muted"></div></div>` },
      { name: 'status', label: 'Status', type: 'select', options: [['incoming', 'Onderweg'], ['in_stock', 'Al binnen / op voorraad']] },
      { type: 'section', name: 'ship_sec', label: 'Verzending (optioneel)', show: d => d.status === 'incoming' },
      { name: 'ship_carrier', label: 'Vervoerder', type: 'select', options: CARRIERS, show: d => d.status === 'incoming' },
      { name: 'ship_number', label: 'Trackingnummer', placeholder: 'Leeg laten als je het nog niet hebt', show: d => d.status === 'incoming' },
      { name: 'ship_postcode', label: 'Postcode ontvanger', placeholder: 'bv. 1906 EW', hint: 'Nodig bij Mondial Relay, soms bij PostNL', show: d => d.status === 'incoming' && !!d.ship_number && ['Mondial Relay', 'PostNL', ''].includes(d.ship_carrier) },
      { name: 'payment', label: 'Betaling', type: 'select', options: paymentOptions },
      { name: 'paid_by', label: 'Betaald door', type: 'select', options: partners(), value: store.user?.name, show: d => d.payment === 'private' },
      { name: 'vat_scheme', label: 'Btw-regeling bij verkoop', type: 'select', options: [['margin', 'Margeregeling (gekocht van particulier)'], ['none', 'Geen btw']], show: () => vatOn(S().settings) },
      { name: 'photo', label: 'Foto', type: 'file', accept: 'image/*', show: d => d.mode === 'single' },
      { name: 'receipt', label: 'Bon / bestelbevestiging', type: 'file', hint: opts.receipt_path ? '✓ De gescande bon wordt al bewaard. Kies alleen een bestand als je hem wilt vervangen.' : '' },
      { name: 'notes', label: 'Notities', type: 'textarea', wide: true, show: d => d.mode === 'single' },
    ],
    onInput: (d, form) => { form.closest('dialog').classList.toggle('xl', d.mode === 'batch'); updateBatch(d, form); },
    onSubmit: async (d, form) => {
      if (!d.receipt && opts.receipt_path) d._receipt_path = opts.receipt_path;
      const r = d.mode === 'batch' ? await saveBatch(d, form) : await saveSingle(d);
      if (r !== false) {
        saved = true; clearDraft();
        if (d.status === 'incoming' && String(d.ship_number || '').trim()) await addShipmentsFor(r, d);
        await opts.after?.(r);
      }
      return r;
    },
  });
  const rowsEl = $('.batch-rows', f.form);
  f.form.addEventListener('change', async e => {
    const sel = e.target;
    if (sel.matches('select[name=brand], select[name=model]')) await catalogChange(sel, $('select[name=brand]', f.form), $('select[name=model]', f.form));
    else if (sel.matches('.b-brand, .b-model')) { const row = sel.closest('.batch-row'); await catalogChange(sel, $('.b-brand', row), $('.b-model', row)); }
    else if (sel.matches('.b-photo-in')) { clearOdFile(sel); const lab = sel.closest('.b-photo'); lab.classList.toggle('has', !!sel.files[0]); lab.title = sel.files[0]?.name || 'Foto toevoegen'; return; }
    else return;
    updateBatch(formValues(f.form), f.form);
  });
  f.form.addEventListener('click', e => {
    if (e.target.closest('[data-addrow]')) { rowsEl.insertAdjacentHTML('beforeend', watchFields(rowsEl.children.length)); renumber(); updateBatch(formValues(f.form), f.form); }
    const del = e.target.closest('.b-del');
    if (del && rowsEl.children.length > 2) { del.closest('.batch-row').remove(); renumber(); updateBatch(formValues(f.form), f.form); }
  });
  const renumber = () => [...rowsEl.children].forEach((r, i) => { r.dataset.row = i; $('.batch-no', r).textContent = i + 1; });
  // vooraf invullen (bijv. vanuit een gescande bon)
  if (opts.values) {
    const el = f.form.elements;
    if (opts.values.mode) { el.mode.value = opts.values.mode; f.form.dispatchEvent(new Event('input', { bubbles: true })); }
    for (const [k, v] of Object.entries(opts.values)) {
      if (k === 'mode' || !el[k] || v === undefined || v === null || v === '') continue;
      if (el[k].type === 'checkbox') el[k].checked = !!v; else el[k].value = v;
      if (k === 'status' || k === 'payment') f.form.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  if (opts.rows?.length) {
    rowsEl.innerHTML = opts.rows.map((_, i) => watchFields(i)).join('');
    opts.rows.forEach((r, i) => {
      const row = rowsEl.children[i];
      $('.b-brand', row).innerHTML = brandOptions(r.brand || ''); $('.b-brand', row).value = r.brand || '';
      $('.b-model', row).innerHTML = modelOptions(r.brand || '', r.model || ''); $('.b-model', row).value = r.model || '';
      $('.b-ref', row).value = r.reference || ''; if (r.price != null) $('.b-price', row).value = r.price;
      if (r.est) $('.b-est', row).value = r.est; if (r.disc) $('.b-disc', row).value = r.disc; if (r.share) $('.b-share', row).value = r.share;
    });
  }
  if (opts.values || opts.rows) { f.form.dispatchEvent(new Event('input', { bubbles: true })); updateBatch(formValues(f.form), f.form); }

  // ── Concept: bewaren als je het venster sluit, zodat je later verder kunt ──
  let saved = false;
  const footer = $('footer', f.form);
  footer.insertAdjacentHTML('afterbegin', '<button type="button" class="btn ghost left" data-draft title="Bewaar wat je hebt ingevuld en ga later verder">Bewaren als concept</button>');
  $('[data-draft]', footer).onclick = () => { if (saveDraft(f.form, opts.receipt_path)) toast('Concept bewaard. Open "Horloge inkopen" om verder te gaan.'); else toast('Er is nog niets ingevuld'); saved = true; f.dlg.close(); };
  f.dlg.addEventListener('close', () => { if (!saved && saveDraft(f.form, opts.receipt_path)) toast('Je inkoop is bewaard als concept'); });
  const dr = getDraft();
  if (dr && !opts.values && !opts.rows && !opts.prefill && !opts.receipt_path) {
    const ago = Math.round((Date.now() - dr.at) / 60000);
    const when = ago < 1 ? 'net' : ago < 60 ? `${ago} min geleden` : ago < 1440 ? `${Math.round(ago / 60)} uur geleden` : new Date(dr.at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
    const what = dr.values.mode === 'batch' ? (k => `bundel (${k} ${k === 1 ? 'horloge' : 'horloges'} ingevuld)`)(dr.rows.filter(r => r.brand || r.price).length) : [dr.prefill?.brand, dr.prefill?.model].filter(Boolean).join(' ') || 'inkoop';
    $('.grid', f.form).insertAdjacentHTML('beforebegin', `<div class="banner" data-draftbar style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px"><span style="flex:1;min-width:180px">Je hebt nog een concept: <b>${esc(what)}</b> <span class="muted">(${esc(when)})</span></span><button type="button" class="btn small primary" data-draftgo>Verder met concept</button><button type="button" class="btn small ghost" data-draftdel>Weggooien</button></div>`);
    $('[data-draftgo]', f.form).onclick = () => { saved = true; f.dlg.close(); purchaseForm({ ...opts, values: dr.values, rows: dr.values.mode === 'batch' ? dr.rows : null, prefill: dr.prefill, receipt_path: opts.receipt_path || dr.receipt_path || null, fromDraft: true }); };
    $('[data-draftdel]', f.form).onclick = () => { clearDraft(); $('[data-draftbar]', f.form).remove(); toast('Concept weggegooid'); };
  }
  if (opts.fromDraft) toast('Concept geopend. Foto\'s en bestanden moet je opnieuw kiezen.');
  return f;
}

// Concept van een inkoop (alleen op dit apparaat; foto's en bestanden worden niet bewaard)
const DRAFT_KEY = () => `lumar-purchase-draft-${store.user?.name || 'x'}`;
function getDraft() { try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY()) || 'null'); return d && d.values ? d : null; } catch { return null; } }
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY()); } catch {} }
function saveDraft(form, receipt_path = null) {
  const v = {};
  for (const el of form.elements) {
    if (!el.name || el.type === 'file' || el.type === 'hidden') continue;
    v[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  const rows = [...form.querySelectorAll('.batch-row')].map(r => ({ brand: $('.b-brand', r).value.replace('__new', ''), model: $('.b-model', r).value.replace('__new', ''), reference: $('.b-ref', r).value, price: $('.b-price', r).value, est: $('.b-est', r).value, disc: $('.b-disc', r).value, share: $('.b-share', r).value }));
  const brand = String(v.brand || '').replace('__new', ''), model = String(v.model || '').replace('__new', '');
  delete v.brand; delete v.model;
  const filled = brand || model || ['reference', 'serial', 'year', 'seller', 'seller_b', 'reference_no', 'paid_total', 'purchase_price', 'extra_costs', 'estimated_value', 'notes', 'ship_number'].some(k => String(v[k] || '').trim())
    || (v.mode === 'batch' && rows.some(r => r.brand || r.price));
  if (!filled) return false;
  try { localStorage.setItem(DRAFT_KEY(), JSON.stringify({ at: Date.now(), values: v, rows, prefill: { brand, model }, receipt_path })); return true; } catch { return false; }
}

// Trackingnummer dat bij de inkoop is ingevuld: zending aanmaken voor het horloge (of alle horloges van de bundel)
async function addShipmentsFor(r, d) {
  const wids = r.table === 'watches' ? [r.id] : S().watches.filter(w => w.batch_id === r.id).map(w => w.id);
  if (!wids.length) return;
  const number = String(d.ship_number).replace(/\s+/g, '').toUpperCase();
  const isNew = !shipLog().some(x => x.number === number);
  let t = null;
  if (!isNew || shipUsage().left > 0) { try { t = await runTrack(number, d.ship_carrier, d.ship_postcode); } catch (e) { toast(`Inkoop opgeslagen, maar het trackingnummer kon niet worden uitgelezen: ${e.message}`, 'bad'); } }
  if (t && isNew) logShipNumber(t.number);
  for (const wid of wids) await saveItem('shipment', null, { watch_id: wid, carrier: d.ship_carrier || '', dir: 'in', note: '', postcode: d.ship_postcode || '', number: t?.number || number, trackerId: t?.trackerId || null, milestone: t?.milestone || 'pending', eta: t?.eta || null, delivered: t?.delivered || null, courier: t?.courier || '', events: t?.events || [], checked_at: t ? new Date().toISOString() : null });
  if (!t && isNew && shipUsage().left <= 0) toast('Zending opgeslagen. Het gratis maximum van Ship24 is bereikt, dus de status wordt nog niet uitgelezen.');
}

// ───────────── Bankmutatie bekijken / bewerken ─────────────
function bankEntryRef(e) {
  const [kind, id] = String(e.reference_id || '').split(':');
  const st = S();
  if (kind === 'purchase' || kind === 'sale' || kind === 'refund') { const w = st.watches.find(x => x.id === id); return w ? { label: `${kind === 'sale' ? 'Verkoop' : kind === 'refund' ? 'Terugbetaling' : 'Inkoop'} ${wname(w)}`, action: 'watch', id } : null; }
  if (kind === 'batch') { const b = st.purchase_batches.find(x => x.id === id); return b ? { label: `Bestelling${b.reference ? ' ' + b.reference : ''} (${b.platform || 'bundel'})`, go: 'voorraad/purchases' } : null; }
  if (kind === 'expense') { const x = st.expenses.find(y => y.id === id); return x ? { label: `Uitgave: ${x.description}`, action: 'edit-expense', id } : null; }
  if (kind) return { label: e.reference_id };
  return null;
}
function bankOpen(id) {
  const e = S().bank_entries.find(x => x.id === id); if (!e) return;
  const tx = bankTxs().find(t => t.matched === `bank_entries:${id}`);
  const own = MANUAL_BANK_TYPES.includes(e.type) && !e.reference_id, manual = own && !tx, ref = bankEntryRef(e);
  const row = (l, v) => v ? `<div class="kv"><span>${l}</span><b>${v}</b></div>` : '';
  const dlg = openDialog(`<div class="modal-body"><header><div><div class="eyebrow">Bankmutatie</div><h2>${signed(e.amount)}</h2></div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header>
    <div class="kvs">${row('Datum', fdate(e.date))}${row('Omschrijving', esc(e.description))}${row('Soort', BANK_TYPES[e.type] || e.type)}${row('Vennoot', esc(e.partner || ''))}${row('Hoort bij', ref ? (ref.action || ref.go ? `<button class="link" ${ref.action ? `data-action="${ref.action}" data-id="${ref.id}"` : `data-go="${ref.go}"`}>${esc(ref.label)} ›</button>` : esc(ref.label)) : '')}${row('Knab-transactie', tx ? `${fdate(tx.date)} · ${esc(tx.counterparty || '')} · ${signed(tx.amount)}` : '')}</div>
    ${own && tx ? `<div class="banner">Deze mutatie is gekoppeld aan een echte Knab-transactie. Daarom kun je hem niet verwijderen en liggen datum en bedrag vast; de omschrijving${e.type.startsWith('owner') ? ' en vennoot' : ''} kun je wel aanpassen. Klopt de koppeling niet? Kies <b>Koppeling losmaken</b>: dan komt de transactie weer bij <b>Te verwerken</b> en kun je de mutatie daarna verwijderen.</div>` : ''}
    ${own ? '' : `<div class="banner">Deze mutatie is automatisch gemaakt bij ${ref ? esc(ref.label.toLowerCase()) : 'een inkoop, verkoop of uitgave'}. Daarom kun je hem hier niet los verwijderen of wijzigen: dan zou de bank niet meer kloppen met de boekhouding. Pas hem aan via ${ref ? 'de inkoop, verkoop of uitgave zelf' : 'de bijbehorende inkoop, verkoop of uitgave'}${ref?.action || ref?.go ? ' (klik hierboven bij "Hoort bij")' : ''}.</div>`}
    <footer class="row-actions">${manual ? `<button type="button" class="btn ghost danger-text" data-bdel>Verwijderen</button>` : ''}${own && tx ? `<button type="button" class="btn ghost" data-bunlink>Koppeling losmaken</button>` : ''}${own ? `<button type="button" class="btn" data-bedit>Bewerken</button>` : ''}<button type="button" class="btn primary" data-close>Sluiten</button></footer></div>`, 'detail');
  dlg.addEventListener('click', async ev => {
    if (ev.target.closest('[data-action],[data-go]')) dlg.close();
    if (ev.target.closest('[data-bunlink]')) { dlg.close(); if (await confirmDialog('Koppeling met Knab losmaken?', 'De Knab-transactie komt weer bij Te verwerken. De mutatie zelf blijft staan tot je hem verwijdert of opnieuw koppelt.', 'Losmaken')) { await setTx(tx.id, null); toast('Koppeling losgemaakt'); render(); } }
    if (ev.target.closest('[data-bdel]')) { dlg.close(); if (await confirmDialog('Mutatie verwijderen?', 'Deze bankmutatie wordt verwijderd.')) { await store.remove('bank_entries', id); render(); } }
    if (ev.target.closest('[data-bedit]')) {
      dlg.close();
      const out = n(e.amount) < 0;
      openForm({ eyebrow: 'Bankmutatie', title: 'Mutatie bewerken', submit: 'Opslaan',
        fields: [
          ...(tx ? [] : [{ name: 'date', label: 'Datum', type: 'date', value: e.date, required: true },
          { name: 'amount', label: `Bedrag (€) · ${out ? 'af' : 'bij'}`, type: 'money', value: Math.abs(n(e.amount)), required: true }]),
          { name: 'description', label: 'Omschrijving', wide: true, value: e.description, required: true },
          ...(e.type.startsWith('owner') ? [{ name: 'partner', label: 'Vennoot', type: 'select', options: partners(), value: e.partner }] : []),
        ],
        onSubmit: async d => { const amt = tx ? Math.abs(n(e.amount)) : round2(Math.abs(n(d.amount))); if (!amt) { toast('Vul een bedrag in', 'bad'); return false; } await store.update('bank_entries', id, { date: tx ? e.date : d.date, amount: out ? -amt : amt, description: d.description, ...(d.partner ? { partner: d.partner } : {}) }); toast('Mutatie opgeslagen'); render(); },
      });
    }
  });
}

// ───────────── Knab (via Enable Banking): de echte bij- en afschrijvingen ─────────────
const BANK_STATE_ID = '00000000-0000-4000-8000-00000000b41a';
const bankState = () => (S().items || []).find(i => i.id === BANK_STATE_ID)?.data || {};
// Vaste sleutel: rekening + Knab-code (verandert niet bij opnieuw koppelen)
const txKey = t => t.key || `${t.iban || t.account || ''}|${t.ref || `${t.date}|${Number(t.amount).toFixed(2)}|${t.description || ''}|${t.counterparty || ''}`}`;
// Bestaat het ding waaraan een transactie gekoppeld is nog? (anders weer 'te verwerken')
function txLinkValid(m) {
  if (!m) return false;
  if (m === 'ignored') return true;
  const [table, id] = m.split(':');
  return !!S()[table]?.some(x => x.id === id);
}
const txRank = t => txLinkValid(t.matched) ? (t.matched === 'ignored' ? 1 : 2) : 0;
// Alle Knab-transacties, zonder dubbelingen van eerdere koppelingen; 'matched' alleen als de koppeling nog bestaat
const bankTxs = () => {
  const best = new Map();
  for (const i of S().items || []) {
    if (i.module !== 'banktx') continue;
    const t = { ...i.data, id: i.id }, k = txKey(t), cur = best.get(k);
    if (!cur || txRank(t) > txRank(cur) || (txRank(t) === txRank(cur) && String(i.created_at || '') > String(cur._c || ''))) best.set(k, Object.assign(t, { _c: i.created_at }));
  }
  return [...best.values()].map(t => ({ ...t, matched: txLinkValid(t.matched) ? t.matched : null })).sort((a, b) => String(b.date).localeCompare(String(a.date)));
};
const fdt = d => d ? new Date(d).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const setTx = (id, matched) => saveItem('banktx', id, { matched });
function txSuggestions(t) {
  const used = new Set(bankTxs().map(x => x.matched).filter(m => m?.startsWith('bank_entries:')).map(m => m.split(':')[1]));
  const d = new Date(t.date + 'T12:00').getTime(), near = x => Math.abs(new Date(x + 'T12:00').getTime() - d) <= 14 * 864e5;
  const same = v => Math.abs(round2(v) - round2(t.amount)) < 0.005;
  const entries = S().bank_entries.filter(e => !used.has(e.id) && same(n(e.amount)) && near(e.date)).map(e => ({ kind: 'entry', id: e.id, label: e.description }));
  const pend = pendingPayments(S()).filter(p => same((p.direction === 'in' ? 1 : -1) * p.amount)).map(p => ({ kind: 'pending', id: p.id, label: p.description }));
  return [...entries, ...pend].slice(0, 3);
}
let bankSyncing = false, bankAutoDone = false;
async function bankSync(full = false, quiet = false) {
  if (bankSyncing) return;
  bankSyncing = true; render();
  if (!quiet) toast('Knab bijwerken…');
  try {
    const r = await store.invoke('lumar-bank', { action: 'sync', full });
    await store.reload();
    if (!quiet || r.added) toast(r.added ? `${r.added} nieuwe ${r.added === 1 ? 'transactie' : 'transacties'} van Knab` : 'Knab is bijgewerkt, niets nieuws');
  } catch (e) { await store.reload().catch(() => {}); if (!quiet) toast(e.message, 'bad'); }
  finally { bankSyncing = false; render(); }
}
function maybeAutoBankSync() {
  if (bankAutoDone || !integ?.knab?.connected) return;
  bankAutoDone = true;
  const last = bankState().last_sync;
  if (!last || Date.now() - new Date(last).getTime() > 6 * 3600e3) bankSync(false, true);
}
// Controle van de boekhouding, plus: klopt het saldo in de app met het echte saldo bij Knab?
// Geldstroom: waar zit het geld van LUMAR nu?
function moneyFlow(st, rc) {
  const pend = pendingPayments(st);
  const sumK = k => round2(pend.filter(p => p.direction === 'in' && p.kind === k).reduce((a, p) => a + p.amount, 0));
  const cost = f => round2(st.watches.filter(f).reduce((a, w) => a + n(w.total_cost), 0));
  const inc = st.watches.filter(w => w.status === 'incoming');
  const sale = sumK('sale'), refund = sumK('refund'), other = round2(rc.receivable - sale - refund);
  const segs = [
    { key: 'bank', label: 'Op de bank', value: Math.max(0, rc.bank), color: '#4f9a6c', sub: rc.knab ? (Math.abs(rc.knab.diff) < 0.01 ? 'klopt met Knab ✓' : `Knab: ${euro(rc.knab.balance)}`) : 'zakelijke rekening', go: 'financien/bank' },
    { key: 'stock', label: 'Voorraad (binnen)', value: cost(w => w.status === 'in_stock' || w.status === 'customer_returning'), color: '#b08d4f', sub: `${st.watches.filter(w => w.status === 'in_stock').length} op voorraad`, go: 'voorraad/stock' },
    { key: 'incoming', label: 'Nog te ontvangen voorraad', value: cost(w => w.status === 'incoming'), color: '#d8c08e', sub: inc.length ? `${inc.length} ${inc.length === 1 ? 'horloge' : 'horloges'} betaald, nog onderweg: ${inc.map(w => w.model).slice(0, 2).join(', ')}` : '', go: 'voorraad/stock' },
    { key: 'sale', label: 'Nog te ontvangen van kopers', value: sale, color: '#6f86c0', sub: `${pend.filter(p => p.kind === 'sale').length} verkoop${pend.filter(p => p.kind === 'sale').length === 1 ? '' : 'en'}`, go: 'financien/bank' },
    { key: 'refund', label: 'Terug van verkopers', value: refund, color: '#b67f6e', sub: 'retouren', go: 'financien/bank' },
    { key: 'other', label: 'Overig te ontvangen', value: Math.max(0, other), color: '#9a9384', sub: '', go: 'financien/bank' },
  ].filter(x => x.value > 0.004);
  const total = round2(segs.reduce((a, x) => a + x.value, 0));
  return { segs, total, owe: round2(rc.payable + rc.vat), negBank: rc.bank < 0 ? rc.bank : 0, soon: round2(rc.bank + rc.receivable - rc.payable - rc.vat) };
}
function flowBar(f) {
  if (!f.total) return '';
  return `<section class="card flow">
    <div class="flow-head"><div><span class="eyebrow">Waar het geld nu zit</span><div class="flow-total">${euro(f.total)}</div></div>
      <div class="muted small flow-note">Na alle openstaande posten: <b>${euro(f.soon)}</b> op de bank${f.owe ? ` · nog te betalen ${euro(f.owe)}` : ''}${f.negBank ? ` · <span class="bad">bank staat rood: ${euro(f.negBank)}</span>` : ''}</div></div>
    <div class="flow-bar" role="img" aria-label="${f.segs.map(x => `${x.label} ${euro(x.value)}`).join(', ')}">${f.segs.map(x => `<span style="flex:${x.value};background:${x.color}" title="${esc(x.label)}: ${euro(x.value)}"></span>`).join('')}</div>
    <div class="flow-legend">${f.segs.map(x => `<a data-go="${x.go}"><span class="flow-dot" style="background:${x.color}"></span><span><small>${esc(x.label)}</small><b>${euro(x.value)}</b>${x.sub ? `<em>${esc(x.sub)} · ${Math.round(x.value / f.total * 100)}%</em>` : `<em>${Math.round(x.value / f.total * 100)}%</em>`}</span></a>`).join('')}</div>
  </section>`;
}
function fullCheck(st) {
  const r = reconcile(st), issues = [...r.issues], bs = bankState();
  let knab = null;
  const knabOn = integ && !integ.unavailable ? !!integ.knab?.connected : bs.balance != null; // koppelingen nog niet geladen: ga uit van de laatste Knab-stand
  if (knabOn && bs.balance != null) {
    const appBal = bankBalance(st), diff = round2(n(bs.balance) - appBal), open = bankTxs().filter(t => !t.matched).length;
    knab = { balance: n(bs.balance), diff, open };
    if (Math.abs(diff) >= 0.01) issues.push({ area: 'Knab', text: `Bij Knab staat ${euro(bs.balance)} op de rekening, maar volgens de app zou er ${euro(appBal)} moeten staan (verschil ${signed(diff)}). Er ontbreekt een boeking in de app, of er staat er een te veel.${open ? ` Verwerk eerst de ${open} Knab-transactie${open === 1 ? '' : 's'} bij Bank.` : ''}` });
    else if (open) issues.push({ area: 'Knab', text: `${open} Knab-transactie${open === 1 ? ' is' : 's zijn'} nog niet verwerkt bij Bank.` });
  }
  if (knabOn && bs.error) issues.push({ area: 'Knab', text: `De Knab-koppeling werkt niet (${bs.error}). Het saldo kan verouderd zijn.` });
  return { ...r, issues, ok: !issues.length, knab };
}
function knabCard() {
  const st = S(), x = integ?.knab, bs = bankState();
  if (!x?.connected) return `<section class="card"><div class="card-head"><h2>Knab-rekening</h2></div><p class="muted">Koppel jullie Knab-rekening. Dan komen alle echte bij- en afschrijvingen hier vanzelf binnen en zie je meteen of de app klopt met de bank. De app kan alleen meelezen, nooit geld overmaken.</p><button class="btn primary" data-action="bank-connect" ${!integ || integ.unavailable ? 'disabled' : ''}>Koppel Knab</button></section>`;
  const appBal = bankBalance(st), diff = bs.balance == null ? null : round2(bs.balance - appBal);
  const days = bs.valid_until ? Math.ceil((new Date(bs.valid_until) - Date.now()) / 864e5) : null;
  const open = bankTxs().filter(t => !t.matched), show = ui.bankAll ? open : open.slice(0, 15);
  const ok = diff !== null && Math.abs(diff) < 0.01;
  return `<section class="card"><div class="card-head"><h2>Knab-rekening</h2><div class="row-actions"><button class="btn small" data-action="bank-sync" ${bankSyncing ? 'disabled' : ''}>${bankSyncing ? 'Bezig…' : '↻ Nu ophalen'}</button></div></div>
    ${bs.error ? `<div class="banner warn">${esc(bs.error)} ${bs.error_kind === 'expired' ? '<button class="btn small" data-action="bank-connect">Opnieuw koppelen</button>' : '<button class="btn small" data-action="bank-sync">Opnieuw proberen</button>'}</div>` : ''}
    ${days !== null && days <= 14 ? `<div class="banner warn">De toestemming bij Knab verloopt ${days <= 0 ? 'vandaag' : `over ${days} ${days === 1 ? 'dag' : 'dagen'}`}. Klik op <b>Opnieuw koppelen</b> en keur het goed bij Knab. <button class="btn small" data-action="bank-connect">Opnieuw koppelen</button></div>` : ''}
    <section class="stats">${stat('Saldo bij Knab', bs.balance == null ? '—' : euro(bs.balance), bs.balance_date ? `stand ${fdate(String(bs.balance_date).slice(0, 10))}` : '', '', () => sLines([['Rekening', esc(x.account || 'Knab')], ['Laatst opgehaald', fdt(bs.last_sync)], bs.valid_until && ['Toestemming tot', fdate(String(bs.valid_until).slice(0, 10))]]) + sHead('Laatste Knab-transacties') + sList(bankTxs().slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 10).map(t => sItem(esc(t.counterparty || (t.amount > 0 ? 'Bijschrijving' : 'Afschrijving')), `${fdate(t.date)}${t.matched ? ' · verwerkt' : ' · nog te verwerken'}`, signed(t.amount))), 'Nog geen transacties opgehaald.'))}${stat('Saldo volgens de app', euro(appBal), '', '', () => bankInfo(st, appBal, 0, 0))}${stat('Verschil', diff === null ? '—' : ok ? '<span class="good">✓ Klopt</span>' : signed(diff), diff !== null && !ok ? 'verwerk de transacties hieronder' : '', '', () => sLines([['Saldo bij Knab', bs.balance == null ? '—' : euro(bs.balance)], ['Saldo volgens de app', euro(appBal)], ['Verschil', diff === null ? '—' : signed(diff), 'total']]) + `<p class="muted small">${ok ? 'De app en Knab zijn het eens.' : `Er staan ${open.length} Knab-transacties nog niet in de app. Als je die verwerkt, verdwijnt het verschil meestal vanzelf.`}</p>`)}${stat('Te verwerken', String(open.length), '', '', () => sList(open.map(t => sItem(esc(t.counterparty || (t.amount > 0 ? 'Bijschrijving' : 'Afschrijving')), `${fdate(t.date)}${t.description ? ` · ${esc(t.description.slice(0, 60))}` : ''}`, signed(t.amount))), 'Alles is verwerkt.'))}</section>
    <p class="muted small">${esc(x.account || 'Knab')} · laatst opgehaald ${fdt(bs.last_sync)}${bs.valid_until ? ` · toestemming tot ${fdate(String(bs.valid_until).slice(0, 10))}` : ''}</p>
    ${open.length ? `<ul class="list banktx">${show.map(txRow).join('')}</ul>${open.length > show.length ? `<button class="link" data-action="bank-all">Toon alle ${open.length}</button>` : ''}` : empty(bankTxs().length ? 'Alle Knab-transacties zijn verwerkt.' : 'Nog geen transacties opgehaald. Klik op ↻ Nu ophalen.')}
  </section>`;
}
function txRow(t) {
  return `<li><div><b>${esc(t.counterparty || (t.amount > 0 ? 'Bijschrijving' : 'Afschrijving'))}</b><small>${fdate(t.date)}${t.description ? ` · ${esc(t.description.slice(0, 100))}` : ''}</small>
    <div class="tx-acts">${txSuggestions(t).map(g => `<button class="btn small primary" data-action="tx-match" data-id="${t.id}" data-kind="${g.kind}" data-ref="${esc(g.id)}">✓ ${g.kind === 'pending' ? 'Verwerk' : 'Hoort bij'}: ${esc(g.label.slice(0, 40))}</button>`).join('')}<button class="btn small" data-action="tx-book" data-id="${t.id}">Boeken als…</button><button class="btn small ghost" data-action="tx-ignore" data-id="${t.id}">Negeren</button></div></div>
    <span class="${t.amount >= 0 ? 'good' : 'bad'}">${t.amount >= 0 ? '+' : '−'}${euro(Math.abs(t.amount))}</span></li>`;
}
function txBookForm(id) {
  const t = bankTxs().find(x => x.id === id); if (!t) return;
  const amt = round2(Math.abs(t.amount)), desc = [t.counterparty, t.description].filter(Boolean).join(' · ').slice(0, 120);
  const used = new Set(bankTxs().map(x => x.matched).filter(m => m?.startsWith('bank_entries:')).map(m => m.split(':')[1]));
  const existing = S().bank_entries.filter(e => !used.has(e.id) && Math.sign(n(e.amount)) === Math.sign(t.amount)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60);
  const opts = t.amount < 0
    ? [['purchase', 'Inkoop van een horloge of bestelling'], ['expense', 'Uitgave (kosten, verzending, abonnement…)'], ['owner_withdrawal', 'Opname door vennoot'], ['vat_payment', 'Btw-afdracht'], ['existing', 'Staat al in de app → koppelen aan bestaande mutatie']]
    : [['owner_deposit', 'Storting door vennoot'], ['income', 'Overige opbrengst (rente, cashback)'], ['existing', 'Staat al in de app → koppelen aan bestaande mutatie']];
  const linkedRefs = new Set(bankTxs().map(x => x.matched).filter(Boolean).map(m => { const [tb, i] = m.split(':'); if (tb === 'bank_entries') return S().bank_entries.find(e => e.id === i)?.reference_id; return tb === 'watches' ? `purchase:${i}` : tb === 'purchase_batches' ? `batch:${i}` : null; }).filter(Boolean));
  const purchases = t.amount < 0 ? [
    ...S().watches.filter(w => !w.batch_id).map(w => ({ ref: `purchase:${w.id}`, date: w.purchase_date || '', label: `Inkoop ${wname(w)}`, amount: round2(n(w.total_cost) || n(w.purchase_price) + n(w.extra_costs)) })),
    ...S().purchase_batches.map(b => ({ ref: `batch:${b.id}`, date: b.purchase_date || '', label: `${b.platform || 'Bundel'}-bestelling${b.reference ? ' ' + b.reference : ''}`, amount: round2(n(b.total_cost)) })),
  ].filter(p => !linkedRefs.has(p.ref)).sort((a, b) => (Math.abs(a.amount - amt) < 0.01 ? -1 : 0) - (Math.abs(b.amount - amt) < 0.01 ? -1 : 0) || String(b.date).localeCompare(String(a.date))) : [];
  const f = openForm({
    eyebrow: 'Knab-transactie', title: `${t.amount >= 0 ? '+' : '−'}${euro(amt)} · ${t.counterparty || ''}`, submit: 'Verder',
    intro: `${fdate(t.date)}${t.description ? ` · ${esc(t.description)}` : ''}<br>Inkopen en verkopen verwerk je via de groene knop of bij <b>Openstaand</b>; staat de inkoop of verkoop nog niet in de app, voeg hem dan eerst toe.`,
    fields: [
      { name: 'kind', label: 'Wat is dit?', type: 'select', options: opts, wide: true },
      { name: 'entry', label: 'Bestaande mutatie', type: 'select', wide: true, show: d => d.kind === 'existing', options: [['', '—'], ...existing.map(e => [e.id, `${fdate(e.date)} · ${e.description} · ${euro(e.amount)}`])] },
      ...(purchases.length
        ? [{ name: 'purchase', label: 'Welke inkoop?', type: 'select', wide: true, show: d => d.kind === 'purchase', options: [['', 'Kies een inkoop…'], ...purchases.map(p => [p.ref, `${fdate(p.date)} · ${p.label} · ${euro(p.amount)}${Math.abs(p.amount - amt) < 0.01 ? ' ✓' : ''}`])] }]
        : [{ name: 'nopurchase', type: 'html', wide: true, show: d => d.kind === 'purchase', html: `<div class="banner">Er staat nog geen inkoop in de app waaraan je deze betaling kunt koppelen. Voeg de inkoop eerst toe, dan wordt deze transactie er meteen aan gekoppeld.<div class="row-actions" style="margin-top:10px"><button type="button" class="btn primary small" data-txnew>＋ Inkoop toevoegen</button><button type="button" class="btn small" data-txgo>Naar Inkopen</button></div></div>` }]),
    ],
    onSubmit: async d => {
      if (d.kind === 'existing') { if (!d.entry) { toast('Kies een mutatie', 'bad'); return false; } await setTx(id, `bank_entries:${d.entry}`); toast('Gekoppeld'); return; }
      if (d.kind === 'purchase') {
        if (!purchases.length) { toast('Voeg eerst de inkoop toe', 'bad'); return false; }
        if (!d.purchase) { toast('Kies een inkoop', 'bad'); return false; }
        const p = purchases.find(x => x.ref === d.purchase);
        setTimeout(() => linkTxToPurchase(t, p.ref), 60);
        return;
      }
      setTimeout(() => {
        if (d.kind === 'expense') expenseForm({ description: desc, amount: amt, date: t.date, payment: 'paid', after: e => e?.id && setTx(id, `expenses:${e.id}`) });
        else bankEntryForm({ type: d.kind, amount: amt, date: t.date, description: desc, after: en => en?.id && setTx(id, `bank_entries:${en.id}`) });
      }, 60);
    },
  });
  f.form.addEventListener('click', e => {
    if (e.target.closest('[data-txgo]')) { e.preventDefault(); f.dlg.close(); go('voorraad/purchases'); }
    if (e.target.closest('[data-txnew]')) {
      e.preventDefault(); f.dlg.close();
      setTimeout(() => purchaseForm({ prefill: { purchase_price: amt }, values: { mode: 'single', purchase_date: t.date, payment: 'paid', seller: t.counterparty || '' },
        after: async r => { if (r?.id) await linkTxToPurchase(t, `${r.table === 'purchase_batches' ? 'batch' : 'purchase'}:${r.id}`, true); } }), 60);
    }
  });
}
// Knab-transactie koppelen aan een inkoop: openstaande betaling verwerken, of de bestaande bankmutatie van die inkoop gebruiken
async function linkTxToPurchase(t, ref, quiet = false) {
  const entry = S().bank_entries.find(e => e.reference_id === ref);
  if (entry) { await setTx(t.id, `bank_entries:${entry.id}`); if (!quiet) toast('Gekoppeld aan de inkoop'); render(); return; }
  const pend = pendingPayments(S()).find(p => p.id === ref);
  if (pend) {
    const before = new Set(S().bank_entries.map(e => e.id));
    settleForm(ref, { date: t.date, after: async () => { const e = S().bank_entries.find(x => !before.has(x.id)); if (e) await setTx(t.id, `bank_entries:${e.id}`); } });
    return;
  }
  const [kind, rid] = ref.split(':');
  await setTx(t.id, `${kind === 'batch' ? 'purchase_batches' : 'watches'}:${rid}`);
  if (!quiet) toast('Gekoppeld aan de inkoop'); render();
}

// ───────────── Bon scannen: AI leest de bon en vult de inkoop in ─────────────
async function scanReceipt({ file, mailId } = {}) {
  let path = null;
  if (file) {
    if (file.size > 15 * 1024 * 1024) { toast('Bestand is te groot (max. 15 MB)', 'bad'); return; }
    toast('Bon uploaden…');
    path = await store.upload(file.type.startsWith('image/') ? await compressImage(file, 2000) : file, 'receipts');
  }
  toast('Bon wordt gelezen… (een paar seconden)');
  let r;
  try { r = await store.invoke('lumar-ai', mailId ? { action: 'scan-receipt', mail_id: mailId } : { action: 'scan-receipt', path }); }
  catch (err) {
    // niet gelukt: formulier toch openen met de bon erbij, dan vul je het zelf in
    toast(`Bon lezen lukte niet: ${err.message}`, 'bad');
    if (path) { const f = purchaseForm({ receipt_path: path }); $('header', f.form)?.insertAdjacentHTML('afterend', '<div class="banner ai-banner">De AI kon de bon nu niet lezen. De bon is wel al bijgevoegd: vul de gegevens zelf in, of sluit dit venster en probeer het over een minuutje opnieuw.</div>'); }
    return;
  }
  const o = r.order || {}, receipt_path = path || r.source_path;
  const rows = [];
  for (const it of o.items || []) for (let q = 0; q < Math.max(1, Math.min(50, +it.quantity || 1)); q++) rows.push({ brand: (it.brand || '').trim(), model: (it.model || '').trim(), reference: it.reference || '', price: round2(n(it.unit_price)) });
  if (!rows.length) { toast('Er stonden geen horloges op de bon', 'bad'); return; }
  const platform = PLATFORMS.find(p => p.toLowerCase() === String(o.platform || '').toLowerCase()) || PLATFORMS.find(p => String(o.supplier || '').toLowerCase().includes(p.toLowerCase())) || 'Leverancier';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(o.order_date || '') ? o.order_date : today();
  const shared = round2(n(o.shipping) + n(o.buyer_protection) + n(o.other_costs));
  const after = mailId ? async res => { if (res?.id) await saveItem('mail', mailId, { status: 'linked', linked: `${res.table}:${res.id}`, linked_file: receipt_path }); } : undefined;
  const intro = `Ingevuld door de AI vanaf de bon${o.supplier ? ` van ${esc(o.supplier)}` : ''}. Controleer alles even voordat je opslaat.${o.notes ? `<br><b>Let op:</b> ${esc(o.notes)}` : ''}`;
  let f;
  if (rows.length === 1) {
    const x = rows[0];
    f = purchaseForm({ prefill: { brand: x.brand, model: x.model, purchase_price: round2(x.price - n(o.discount)) }, receipt_path, after,
      values: { mode: 'single', reference: x.reference, purchase_date: date, platform, seller: o.supplier || '', extra_costs: shared || '' } });
  } else {
    f = purchaseForm({ receipt_path, after, rows,
      values: { mode: 'batch', purchase_date: date, platform, seller_b: o.supplier || '', reference_no: o.order_number || '', paid_total: o.total ?? '', discount: n(o.discount) || '', shipping: n(o.shipping) || 0, protection: n(o.buyer_protection) || '', other: n(o.other_costs) || '', alloc_protection: 'equal' } });
  }
  const ib = $('header', f.form); if (ib) ib.insertAdjacentHTML('afterend', `<div class="banner ai-banner">✨ ${intro}</div>`);
}
function pickReceipt() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*,application/pdf';
  inp.onchange = () => inp.files[0] && scanReceipt({ file: inp.files[0] }).catch(err => toast(err.message, 'bad'));
  inp.click();
}

function batchData(d, form) {
  const rows = [...form.querySelectorAll('.batch-row')].map(r => ({
    el: r, brand: $('.b-brand', r).value.trim(), model: $('.b-model', r).value.trim(), reference: $('.b-ref', r).value.trim(),
    price: n($('.b-price', r).value), est: n($('.b-est', r).value), manual: n($('.b-share', r).value), manualDisc: n($('.b-disc', r).value),
    photo: $('.b-photo-in', r).files[0] || odFile($('.b-photo-in', r)),
  }));
  // korting: naar verhouding van de prijs, gelijk, of handmatig per horloge
  const gross = round2(rows.reduce((a, r) => a + r.price, 0));
  const discount = Math.min(n(d.discount), gross);
  const discounts = !discount || !gross ? rows.map(() => 0)
    : d.disc_alloc === 'manual' ? rows.map(r => r.manualDisc)
    : splitMoney(discount, d.disc_alloc === 'equal' ? rows.map(() => 1) : rows.map(r => r.price));
  rows.forEach((r, i) => { r.gross = r.price; r.disc = discounts[i]; r.price = round2(r.gross - r.disc); });
  const shared = round2(n(d.shipping) + n(d.protection) + n(d.other));
  // elke kostensoort apart verdelen: naar verhouding van de prijs (na korting) of gelijk per horloge
  const weights = how => how === 'equal' ? rows.map(() => 1) : rows.map(r => r.price || 0);
  const part = (amount, how) => n(amount) && rows.length ? splitMoney(n(amount), weights(how).some(x => x) ? weights(how) : rows.map(() => 1)) : rows.map(() => 0);
  const shares = d.allocation === 'manual' ? rows.map(r => r.manual)
    : [part(d.shipping, d.alloc_shipping), part(d.protection, d.alloc_protection), part(d.other, d.alloc_other)].reduce((acc, arr) => acc.map((x, i) => round2(x + arr[i])), rows.map(() => 0));
  const items = round2(rows.reduce((a, r) => a + r.price, 0));
  return { rows, shared, shares, gross, discount, discounts, items, total: round2(items + shared), discSum: round2(discounts.reduce((a, x) => a + x, 0)) };
}
function updateBatch(d, form) {
  if (d.mode !== 'batch') return;
  const b = batchData(d, form);
  b.rows.forEach((r, i) => {
    $('.b-share', r.el).hidden = d.allocation !== 'manual';
    $('.b-disc', r.el).hidden = !(b.discount && d.disc_alloc === 'manual');
    $('.b-alloc', r.el).innerHTML = r.gross || r.disc || b.shares[i] ? `<b>${euro(r.price + (b.shares[i] || 0))}</b><small>${r.disc && d.disc_alloc !== 'manual' ? `−${euro(r.disc)} korting ` : ''}${d.allocation !== 'manual' && b.shares[i] ? `+${euro(b.shares[i])} kosten` : ''}</small>` : '';
  });
  const dlg = form.closest('dialog');
  dlg.classList.toggle('m-disc', !!(b.discount && d.disc_alloc === 'manual'));
  dlg.classList.toggle('m-share', d.allocation === 'manual');
  const manualSum = round2(b.shares.reduce((a, x) => a + x, 0));
  const paid = n(d.paid_total), diff = round2(b.total - paid);
  const check = !paid ? '<span class="muted">Vul bovenaan het totaal van de bon in, dan controleert de app of alles klopt.</span>'
    : Math.abs(diff) < 0.005 ? `<span class="good">✓ Klopt met de bon (${euro(paid)})</span>`
    : `<span class="bad">✗ Bon zegt ${euro(paid)}, hier staat ${euro(b.total)}: verschil ${euro(Math.abs(diff))} ${diff > 0 ? 'te veel' : 'te weinig'}</span>`;
  $('.batch-sum', form).innerHTML = `<div>Horloges ${euro(b.gross)}${b.discount ? ` − korting ${euro(b.discount)}` : ''} + kosten ${euro(b.shared)} = <b>totaal ${euro(b.total)}</b></div>` +
    (b.discount && d.disc_alloc === 'manual' && Math.abs(b.discSum - b.discount) > 0.005 ? `<div class="bad">Korting per horloge samen ${euro(b.discSum)}, moet ${euro(b.discount)} zijn</div>` : '') +
    (d.allocation === 'manual' && Math.abs(manualSum - b.shared) > 0.005 ? `<div class="bad">Kosten per horloge samen ${euro(manualSum)}, moet ${euro(b.shared)} zijn</div>` : '') +
    `<div class="batch-check">${check}</div>`;
}

const SERIAL_TASK = 'Serienummer invullen';
const serialTask = id => items('task').find(t => t.watch_id === id && t.status !== 'done' && String(t.title || '').startsWith(SERIAL_TASK));
async function saveSingle(d) {
  if (!d.brand || d.brand === '__new' || !d.model || d.model === '__new') { toast('Kies een merk en model', 'bad'); return false; }
  await addToCatalog(d.brand, d.model);
  const total = round2(n(d.purchase_price) + n(d.extra_costs));
  const [photo_path, receipt_path] = await Promise.all([uploadPhoto(d.photo), d.receipt ? uploadReceipt(d.receipt) : (d._receipt_path || null)]);
  const w = await store.insert('watches', {
    brand: d.brand.trim(), model: d.model.trim(), reference: d.reference, serial: d.serial_later ? null : d.serial, year: d.year_unknown ? null : d.year,
    condition: d.condition, box_papers: d.box_papers || null, notes: d.notes, photo_path, receipt_path,
    status: d.status, purchase_date: d.purchase_date, purchase_platform: d.platform, seller: d.seller,
    purchase_price: n(d.purchase_price), extra_costs: n(d.extra_costs), total_cost: total,
    estimated_value: n(d.estimated_value), purchase_payment: d.payment, purchase_paid_by: d.payment === 'private' ? d.paid_by : null,
    vat_scheme: d.vat_scheme || 'margin',
    history: hist(null, `Ingekocht via ${d.platform} voor ${euro(total)}`, d.purchase_date),
  });
  if (d.payment === 'paid') await addBank({ date: d.purchase_date, description: `Inkoop ${wname(w)}`, amount: -total, type: 'purchase', reference_id: `purchase:${w.id}` });
  if (d.serial_later) await saveItem('task', null, { title: `${SERIAL_TASK}: ${wname(w)}`, status: 'todo', owner: store.user.name, priority: 'normal', area: 'Inkoop', watch_id: w.id, notes: 'Bij het inkopen op "later invullen" gezet. Vul het in via Bewerken bij het horloge; deze taak gaat dan vanzelf op klaar.' });
  toast(`${wname(w)} toegevoegd`);
  return { table: 'watches', id: w.id };
}

async function saveBatch(d, form) {
  const b = batchData(d, form);
  const rows = b.rows.filter(r => r.brand || r.model || r.price);
  if (rows.length < 2) { toast('Een bundel heeft minimaal twee horloges', 'bad'); return false; }
  if (rows.some(r => !r.brand || !r.model)) { toast('Vul merk en model van elk horloge in', 'bad'); return false; }
  if (d.allocation === 'manual' && Math.abs(b.shares.reduce((a, x) => a + x, 0) - b.shared) > 0.005) { toast(`De handmatige verdeling moet samen ${euro(b.shared)} zijn`, 'bad'); return false; }
  if (b.discount && d.disc_alloc === 'manual' && Math.abs(b.discSum - b.discount) > 0.005) { toast(`De korting per horloge moet samen ${euro(b.discount)} zijn`, 'bad'); return false; }
  if (rows.some(r => r.price < 0)) { toast('Een horloge heeft meer korting dan zijn prijs', 'bad'); return false; }
  if (n(d.paid_total) && Math.abs(b.total - n(d.paid_total)) > 0.005) { toast(`Het totaal (${euro(b.total)}) klopt niet met de bon (${euro(n(d.paid_total))}). Controleer korting en kosten.`, 'bad'); return false; }
  const idx = rows.map(r => b.rows.indexOf(r));
  const total = b.total;
  for (const r of rows) await addToCatalog(r.brand, r.model);
  const receipt_path = d.receipt ? await uploadReceipt(d.receipt) : (d._receipt_path || null);
  const batch = await store.insert('purchase_batches', {
    purchase_date: d.purchase_date, platform: d.platform, reference: d.reference_no, shipping_costs: n(d.shipping),
    buyer_protection: n(d.protection), other_costs: n(d.other), allocation_method: d.allocation === 'manual' ? 'manual' : `per_type:${d.alloc_shipping}/${d.alloc_protection}/${d.alloc_other}`,
    payment_status: d.payment, paid_by: d.payment === 'private' ? d.paid_by : null, total_cost: total, receipt_path,
  });
  for (const [k, r] of rows.entries()) {
    const share = b.shares[idx[k]] || 0;
    await store.insert('watches', {
      brand: r.brand, model: r.model, reference: r.reference, status: d.status, purchase_date: d.purchase_date,
      purchase_platform: d.platform, seller: d.seller_b || null, photo_path: await uploadPhoto(r.photo), purchase_price: r.price, extra_costs: share, total_cost: round2(r.price + share),
      estimated_value: r.est, purchase_payment: 'batch', batch_id: batch.id, vat_scheme: d.vat_scheme || 'margin',
      history: hist(null, `Ingekocht in bundel via ${d.platform} (${rows.length} horloges) voor ${euro(r.price + share)}${r.disc ? ` (prijs ${euro(r.gross)}, korting ${euro(r.disc)})` : ''}`, d.purchase_date),
    });
  }
  if (d.payment === 'paid') await addBank({ date: d.purchase_date, description: `${d.platform}-bestelling · ${rows.length} horloges`, amount: -total, type: 'purchase', reference_id: `batch:${batch.id}` });
  toast(`Bundel met ${rows.length} horloges opgeslagen`);
  return { table: 'purchase_batches', id: batch.id };
}

// Verkoop
function saleForm(watchId) {
  const avail = S().watches.filter(w => w.status === 'in_stock' || w.id === watchId && w.status === 'incoming');
  if (!avail.length) { toast('Er staan geen horloges op voorraad', 'bad'); return; }
  const s = S().settings;
  openForm({
    eyebrow: 'Nieuwe verkoop', title: 'Verkoop registreren', submit: 'Verkoop opslaan',
    fields: [
      { name: 'watch_id', label: 'Horloge', type: 'select', wide: true, value: watchId, options: avail.map(w => [w.id, `${wname(w)}${w.reference ? ' · ' + w.reference : ''} — kostprijs ${euro(w.total_cost)}`]) },
      { name: 'sale_date', label: 'Verkoopdatum', type: 'date', value: today(), required: true },
      { name: 'platform', label: 'Platform', type: 'select', options: PLATFORMS },
      { name: 'buyer', label: 'Koper', placeholder: 'Naam of gebruikersnaam' },
      { name: 'sale_price', label: 'Verkoopprijs (€)', type: 'money', required: true, hint: 'Wat de koper betaalt' },
      { name: 'sale_costs', label: 'Verkoopkosten (€)', type: 'money', hint: 'Platformkosten, verzending' },
      { name: 'payment', label: 'Betaling', type: 'select', options: [['received', 'Geld staat op de rekening'], ['pending', 'Nog te ontvangen']] },
      { name: 'preview', type: 'html', wide: true, html: '<div class="preview"></div>' },
    ],
    onInput: (d, form) => {
      const w = watchById(d.watch_id); if (!w) return;
      const tmp = { ...w, status: 'sold', sale_price: n(d.sale_price), sale_costs: n(d.sale_costs) };
      const vat = marginVat(tmp, s), profit = watchProfit(tmp, s);
      $('.preview', form).innerHTML = d.sale_price ? `<div>Kostprijs <b>${euro(w.total_cost)}</b></div>${vatOn(s) && w.vat_scheme === 'margin' ? `<div>Btw (marge) <b>${euro(vat)}</b></div>` : ''}<div>Winst <b class="${profit < 0 ? 'bad' : 'good'}">${euro(profit)}</b></div><div>Marge <b>${n(d.sale_price) ? Math.round(profit / n(d.sale_price) * 100) : 0}%</b></div>` : '<span class="muted">Vul de verkoopprijs in om de winst te zien.</span>';
    },
    onSubmit: async d => {
      const w = watchById(d.watch_id);
      const net = round2(n(d.sale_price) - n(d.sale_costs));
      await store.update('watches', w.id, {
        status: 'sold', sale_date: d.sale_date, sale_platform: d.platform, buyer: d.buyer, sale_price: n(d.sale_price),
        sale_costs: n(d.sale_costs), sale_payment: d.payment,
        history: hist(w, `Verkocht via ${d.platform} voor ${euro(d.sale_price)}`, d.sale_date),
      });
      if (d.payment === 'received') await addBank({ date: d.sale_date, description: `Verkoop ${wname(w)}`, amount: net, type: 'sale', reference_id: `sale:${w.id}` });
      toast(`Verkocht · winst ${euro(watchProfit(watchById(w.id), s))}`);
    },
  });
}

// Uitgave
const eqMoney = (a, b) => Math.abs(round2(a) - round2(b)) < 0.005;
const removeBankPrefix = async prefix => { for (const e of S().bank_entries.filter(e => e.reference_id === prefix || String(e.reference_id || '').startsWith(prefix + ':'))) await store.remove('bank_entries', e.id); };
async function syncBatch(batchId) {
  const b = S().purchase_batches.find(x => x.id === batchId); if (!b) return;
  const members = S().watches.filter(w => w.batch_id === batchId);
  if (!members.length) { await removeBankRef(`batch:${batchId}`); await store.remove('purchase_batches', batchId); return; }
  const total = round2(members.reduce((a, w) => a + purchaseAmount(S(), w), 0));
  if (!eqMoney(total, b.total_cost)) await store.update('purchase_batches', batchId, { total_cost: total });
  const be = S().bank_entries.find(e => e.reference_id === `batch:${batchId}`);
  if (be && !eqMoney(be.amount, -total)) await store.update('bank_entries', be.id, { amount: -total });
}

// Uitgave (ook: kosten achteraf bij een horloge)
function expenseForm(preset = {}) {
  const linkable = S().watches.filter(w => w.status !== 'written_off');
  const pw = preset.watch_id && watchById(preset.watch_id);
  openForm({
    eyebrow: preset.capitalized ? 'Kosten horloge' : 'Nieuwe uitgave', title: preset.capitalized && pw ? `Kosten voor ${wname(pw)}` : 'Kosten toevoegen', submit: 'Opslaan',
    intro: preset.capitalized ? 'Deze kosten worden opgeteld bij de kostprijs van het horloge (bijvoorbeeld service, reparatie of een nieuwe band). Ze tellen dan niet als losse bedrijfskosten, maar drukken de winst bij verkoop.' : '',
    fields: [
      { name: 'description', label: 'Omschrijving', required: true, wide: true, value: preset.description || '' },
      { name: 'date', label: 'Datum', type: 'date', value: preset.date || today(), required: true },
      { name: 'amount', label: 'Bedrag (€)', type: 'money', required: true, value: preset.amount },
      { name: 'category', label: 'Categorie', type: 'select', options: EXPENSE_CATEGORIES, value: preset.category },
      { name: 'watch_id', label: 'Hoort bij horloge (optioneel)', type: 'select', value: preset.watch_id, options: [['', '—'], ...linkable.map(w => [w.id, `${wname(w)} · ${STATUS[w.status]}`])] },
      { name: 'capitalized', label: 'Optellen bij de kostprijs van dit horloge', type: 'checkbox', wide: true, value: preset.capitalized, show: d => d.watch_id && d.category !== 'Retourkosten' },
      { name: 'payment', label: 'Betaling', type: 'select', value: preset.payment, options: [...paymentOptions, ['offset', 'Verrekend met terugbetaling verkoper']] },
      { name: 'paid_by', label: 'Betaald door', type: 'select', options: partners(), value: store.user?.name, show: d => d.payment === 'private' },
      { name: 'receipt', label: preset.receipt_path ? 'Bon (uit de mail is al gekozen; kies alleen een ander bestand als dat nodig is)' : 'Bon', type: 'file' },
    ],
    onSubmit: async d => {
      const amt = round2(d.amount);
      if (amt <= 0) { toast('Vul een bedrag groter dan 0 in', 'bad'); return false; }
      const cap = !!d.capitalized && !!d.watch_id && d.category !== 'Retourkosten';
      if (d.payment === 'offset') {
        const w = watchById(d.watch_id);
        if (d.category !== 'Retourkosten' || !w || w.status !== 'returned' || w.supplier_return?.payment !== 'pending') {
          toast('Verrekenen kan alleen bij Retourkosten van een teruggestuurd horloge waarvan de terugbetaling nog open staat', 'bad'); return false;
        }
      }
      const receipt_path = (await uploadReceipt(d.receipt)) || preset.receipt_path || null;
      const e = await store.insert('expenses', {
        date: d.date, description: d.description, amount: amt, category: d.category, payment_status: d.payment,
        paid_by: d.payment === 'private' ? d.paid_by : null, watch_id: d.watch_id || null, receipt_path, capitalized: cap,
      });
      if (cap) {
        const w = watchById(d.watch_id);
        await store.update('watches', w.id, { extra_costs: round2(n(w.extra_costs) + amt), total_cost: round2(n(w.total_cost) + amt), history: hist(w, `Kosten toegevoegd: ${d.description} (${euro(amt)})`, d.date) });
      }
      if (d.payment === 'paid') await addBank({ date: d.date, description: d.description, amount: -amt, type: 'expense', reference_id: `expense:${e.id}` });
      try { await preset.after?.(e); } catch (err) { console.warn(err); }
      toast(cap ? 'Kosten bij de kostprijs opgeteld' : 'Uitgave opgeslagen');
    },
  });
}

function editExpenseForm(id) {
  const e = S().expenses.find(x => x.id === id);
  const w = e.watch_id && watchById(e.watch_id);
  const locked = e.payment_status === 'offset' && w?.supplier_return?.payment === 'received';
  const payLabel = { paid: 'Betaald vanaf zakelijke rekening', pending: 'Nog te betalen', private: `Privé betaald door ${e.paid_by}`, offset: 'Verrekend met terugbetaling verkoper' }[e.payment_status];
  openForm({
    eyebrow: e.capitalized ? 'Kosten horloge' : 'Uitgave', title: e.description,
    intro: `Betaling: <b>${esc(payLabel)}</b>${w ? ` · horloge: <b>${esc(wname(w))}</b>` : ''}.${locked ? ' De terugbetaling is al verwerkt, daarom kan het bedrag niet meer veranderen.' : ''} Klopt de betaalwijze niet? Verwijder de uitgave en voer hem opnieuw in.`,
    fields: [
      { name: 'description', label: 'Omschrijving', required: true, wide: true, value: e.description },
      { name: 'date', label: 'Datum', type: 'date', required: true, value: e.date },
      { name: 'amount', label: 'Bedrag (€)', type: 'money', required: true, value: e.amount, show: () => !locked },
      { name: 'category', label: 'Categorie', type: 'select', options: EXPENSE_CATEGORIES, value: e.category, show: () => e.payment_status !== 'offset' && !e.capitalized },
      { name: 'receipt', label: e.receipt_path ? 'Bon vervangen' : 'Bon toevoegen', type: 'file' },
    ],
    onSubmit: async d => {
      const amt = locked ? n(e.amount) : round2(d.amount);
      if (amt <= 0) { toast('Vul een bedrag groter dan 0 in', 'bad'); return false; }
      const patch = { description: d.description, date: d.date, amount: amt };
      if (d.category) patch.category = d.category;
      if (d.receipt) patch.receipt_path = await uploadReceipt(d.receipt);
      const diff = round2(amt - n(e.amount));
      if (e.capitalized && diff && w) await store.update('watches', w.id, { extra_costs: round2(n(w.extra_costs) + diff), total_cost: round2(n(w.total_cost) + diff), history: hist(w, `Kosten "${d.description}" aangepast naar ${euro(amt)}`) });
      await store.update('expenses', id, patch);
      const be = S().bank_entries.find(x => x.reference_id === `expense:${id}`);
      if (be) await store.update('bank_entries', be.id, { amount: -amt, date: d.date, description: d.description });
      toast('Uitgave bijgewerkt');
    },
    onDelete: () => deleteExpense(id, true),
  });
}

// Horloge-acties
function markArrived(id) {
  const w = watchById(id);
  const back = w.status === 'customer_returning';
  openForm({ eyebrow: back ? 'Retour ontvangen' : 'Binnengekomen', title: wname(w), submit: 'Op voorraad zetten',
    intro: back ? '' : 'Vanaf deze datum tellen de dagen in bezit.',
    fields: [{ name: 'date', label: back ? 'Terug ontvangen op' : 'Binnengekomen op', type: 'date', value: today(), required: true }],
    onSubmit: async d => {
      if (d.date > today()) { toast('Die datum ligt in de toekomst', 'bad'); return false; }
      if (!back && w.purchase_date && d.date < w.purchase_date) { toast('Binnengekomen kan niet vóór de inkoopdatum', 'bad'); return false; }
      await store.update('watches', id, { status: 'in_stock', ...(back ? {} : { arrived_date: d.date }), history: hist(w, back ? 'Retour van klant ontvangen' : 'Binnengekomen', d.date) });
      toast(`${wname(w)} staat op voorraad`); if ($('dialog.detail')) { $('dialog.detail').close(); watchDetail(id); }
    } });
}

function editWatchForm(id) {
  const w = watchById(id);
  const sold = w.status === 'sold';
  const cap = capitalizedSum(S(), id);
  openForm({
    eyebrow: 'Bewerken', title: wname(w), submit: 'Wijzigingen opslaan',
    intro: cap ? `Let op: in de extra kosten zit ${euro(cap)} aan kosten die achteraf zijn toegevoegd. Pas die aan via Financiën → Uitgaven.` : '',
    fields: [
      { name: 'brand', label: 'Merk', value: w.brand, required: true },
      { name: 'model', label: 'Model', value: w.model, required: true },
      { name: 'reference', label: 'Referentienummer', value: w.reference },
      { name: 'serial', label: 'Serienummer', value: w.serial },
      { name: 'year', label: 'Bouwjaar', value: w.year },
      { name: 'condition', label: 'Staat', type: 'select', value: w.condition, options: ['', 'Nieuw', 'Als nieuw', 'Zeer goed', 'Goed', 'Redelijk', 'Defect / voor onderdelen'] },
      { name: 'box_papers', label: 'Box & papieren', type: 'select', value: w.box_papers, options: [['', '—'], ...Object.entries(BOX_PAPERS)] },
      { name: 'estimated_value', label: 'Geschatte waarde (€)', type: 'money', value: w.estimated_value },
      { type: 'section', label: 'Inkoop' },
      { name: 'purchase_date', label: 'Inkoopdatum', type: 'date', value: w.purchase_date },
      ...(w.status === 'incoming' ? [] : [{ name: 'arrived_date', label: 'Binnengekomen op', type: 'date', value: arrivedDate(w), hint: 'Vanaf deze datum tellen de dagen in bezit.' }]),
      { name: 'purchase_platform', label: 'Platform', type: 'select', value: w.purchase_platform, options: PLATFORMS },
      { name: 'seller', label: 'Verkoper', value: w.seller },
      { name: 'purchase_price', label: 'Inkoopprijs (€)', type: 'money', value: w.purchase_price },
      { name: 'extra_costs', label: 'Extra kosten bij inkoop (€)', type: 'money', value: round2(n(w.extra_costs) - cap), hint: 'Service of reparatie achteraf? Gebruik "＋ Kosten" bij het horloge.' },
      { name: 'vat_scheme', label: 'Btw-regeling', type: 'select', value: w.vat_scheme, options: [['margin', 'Margeregeling'], ['none', 'Geen btw']] },
      ...(sold ? [
        { type: 'section', label: 'Verkoop' },
        { name: 'sale_date', label: 'Verkoopdatum', type: 'date', value: w.sale_date, required: true },
        { name: 'sale_platform', label: 'Platform', type: 'select', value: w.sale_platform, options: PLATFORMS },
        { name: 'buyer', label: 'Koper', value: w.buyer },
        { name: 'sale_price', label: 'Verkoopprijs (€)', type: 'money', value: w.sale_price, required: true },
        { name: 'sale_costs', label: 'Verkoopkosten (€)', type: 'money', value: w.sale_costs },
      ] : []),
      { name: 'photo', label: 'Nieuwe foto', type: 'file', accept: 'image/*' },
      { name: 'receipt', label: 'Bon toevoegen of vervangen', type: 'file', show: () => !w.batch_id },
      { name: 'notes', label: 'Notities', type: 'textarea', wide: true, value: w.notes },
    ],
    onSubmit: async d => {
      const patch = { ...d }; delete patch.photo; delete patch.receipt;
      if (String(d.serial || '').trim() && serialTask(w.id)) await saveItem('task', serialTask(w.id).id, { status: 'done', done_at: today() });
      for (const k of ['estimated_value', 'purchase_price', 'extra_costs', 'sale_price', 'sale_costs']) if (k in patch) patch[k] = round2(patch[k]);
      if (patch.extra_costs < 0) { toast('Extra kosten kunnen niet negatief zijn', 'bad'); return false; }
      patch.extra_costs = round2(patch.extra_costs + cap);
      patch.box_papers = patch.box_papers || null;
      patch.total_cost = round2(patch.purchase_price + patch.extra_costs);
      if (d.photo) patch.photo_path = await uploadPhoto(d.photo);
      if (d.receipt) patch.receipt_path = await uploadReceipt(d.receipt);
      if (!eqMoney(patch.total_cost, w.total_cost)) patch.history = hist(w, `Kostprijs aangepast van ${euro(w.total_cost)} naar ${euro(patch.total_cost)}`);
      if ('arrived_date' in patch) {
        patch.arrived_date = patch.arrived_date || null;
        if (patch.arrived_date && patch.purchase_date && patch.arrived_date < patch.purchase_date) { toast('Binnengekomen kan niet vóór de inkoopdatum', 'bad'); return false; }
        // de regel "Binnengekomen" in de geschiedenis meeschuiven naar de nieuwe datum
        if (patch.arrived_date && patch.arrived_date !== arrivedDate(w)) {
          const h = (patch.history || w.history || []).map(x => ({ ...x })); const i = h.findIndex(x => /^Binnengekomen/.test(x.text || ''));
          if (i >= 0) h[i].date = patch.arrived_date; else h.push({ date: patch.arrived_date, text: 'Binnengekomen', by: store.user?.name || '' });
          patch.history = h.sort((a, b) => String(a.date).localeCompare(String(b.date)));
        }
      }
      await store.update('watches', id, patch);
      // Gekoppelde bankmutaties en bundel meenemen
      const pe = S().bank_entries.find(e => e.reference_id === `purchase:${id}`);
      const pAmt = -purchaseAmount(S(), watchById(id));
      if (pe && (!eqMoney(pe.amount, pAmt) || pe.date !== patch.purchase_date)) await store.update('bank_entries', pe.id, { amount: pAmt, date: patch.purchase_date || pe.date });
      if (w.batch_id) await syncBatch(w.batch_id);
      const se = S().bank_entries.find(e => e.reference_id === `sale:${id}`);
      if (se && sold) { const net = round2(patch.sale_price - patch.sale_costs); if (!eqMoney(se.amount, net)) await store.update('bank_entries', se.id, { amount: net, date: patch.sale_date }); }
      toast('Opgeslagen'); $('dialog.detail')?.close(); watchDetail(id);
    },
  });
}

function customerReturnForm(id) {
  const w = watchById(id);
  const paid = w.sale_payment === 'received';
  const saleEntry = S().bank_entries.find(e => e.reference_id === `sale:${id}`);
  const received = saleEntry ? n(saleEntry.amount) : round2(n(w.sale_price) - n(w.sale_costs));
  openForm({
    eyebrow: 'Retour van klant', title: wname(w), submit: 'Retour verwerken',
    intro: paid ? `De koper heeft al betaald (${euro(received)} ontvangen). De verkoop wordt teruggedraaid en de terugbetaling wordt geboekt. Een verschil tussen ontvangen en terugbetaald komt als kosten in het resultaat.` : 'De betaling is nog niet ontvangen. De verkoop wordt geannuleerd.',
    fields: [
      { name: 'date', label: 'Datum', type: 'date', value: today(), required: true },
      { name: 'reason', label: 'Reden', placeholder: 'bv. niet zoals beschreven' },
      { name: 'amount', label: 'Terug te betalen aan klant (€)', type: 'money', value: received, show: () => paid },
      { name: 'payment', label: 'Terugbetaling', type: 'select', options: [['paid', 'Al terugbetaald'], ['pending', 'Nog terug te betalen']], show: () => paid },
      { name: 'arrived', label: 'Horloge is al terug', type: 'select', options: [['no', 'Nee, onderweg terug'], ['yes', 'Ja, terug op voorraad']] },
    ],
    onSubmit: async d => {
      const patch = {
        status: d.arrived === 'yes' ? 'in_stock' : 'customer_returning',
        sale_date: null, sale_platform: null, buyer: null, sale_price: null, sale_costs: 0, sale_payment: null,
        history: hist(w, `Verkoop teruggedraaid (${d.reason || 'retour'}); was ${euro(w.sale_price)} via ${w.sale_platform}`, d.date),
      };
      let idx = -1;
      if (paid) {
        const list = [...customerReturns(w), { date: d.date, amount: round2(d.amount), received: round2(received), reason: d.reason, payment: d.payment, sale_price: w.sale_price, sale_date: w.sale_date, platform: w.sale_platform }];
        idx = list.length - 1; patch.customer_returns = list;
      }
      await store.update('watches', id, patch);
      if (!paid) await removeBankRef(`sale:${id}`);
      // De oorspronkelijke verkoopontvangst blijft in de bank staan, maar hoort nu bij deze retour
      if (paid && saleEntry) await store.update('bank_entries', saleEntry.id, { reference_id: `cr-sale:${id}:${idx}` });
      if (paid && d.payment === 'paid') await addBank({ date: d.date, description: `Terugbetaling klant · ${wname(w)}`, amount: -round2(d.amount), type: 'customer_refund', reference_id: `customer-return:${id}:${idx}` });
      toast('Retour verwerkt'); $('dialog.detail')?.close();
    },
  });
}

function supplierReturnForm(id) {
  const w = watchById(id);
  openForm({
    eyebrow: 'Terug naar verkoper', title: wname(w), submit: 'Retour opslaan',
    intro: 'Gebruik dit als je het horloge terugstuurt naar de verkoper. Retourverzendkosten voeg je toe als uitgave in de categorie Retourkosten. Zijn ze verrekend met de terugbetaling? Voeg ze dan toe vóórdat je de terugbetaling als ontvangen verwerkt.',
    fields: [
      { name: 'date', label: 'Datum', type: 'date', value: today(), required: true },
      { name: 'refund', label: 'Terugbetaling van verkoper (€)', type: 'money', value: w.total_cost },
      { name: 'payment', label: 'Terugbetaling', type: 'select', options: [['pending', 'Nog te ontvangen'], ['received', 'Al ontvangen']] },
      { name: 'reason', label: 'Reden' },
    ],
    onSubmit: async d => {
      await store.update('watches', id, {
        status: 'returned', supplier_return: { date: d.date, refund: round2(d.refund), payment: d.payment, reason: d.reason },
        history: hist(w, `Teruggestuurd naar verkoper${d.reason ? ` (${d.reason})` : ''}; terugbetaling ${euro(d.refund)}`, d.date),
      });
      if (d.payment === 'received') await addBank({ date: d.date, description: `Terugbetaling verkoper · ${wname(w)}`, amount: round2(n(d.refund) - linkedReturnCosts(S(), id)), type: 'supplier_refund', reference_id: `refund:${id}` });
      toast('Retour opgeslagen'); $('dialog.detail')?.close();
    },
  });
}

function writeOffForm(id) {
  const w = watchById(id);
  openForm({
    eyebrow: 'Afschrijven', title: wname(w), submit: 'Afschrijven', danger: true,
    intro: `Het horloge gaat uit de voorraad en de volledige kostprijs van <b>${euro(w.total_cost)}</b> komt als verlies in het resultaat.`,
    fields: [
      { name: 'date', label: 'Datum', type: 'date', value: today(), required: true },
      { name: 'reason', label: 'Reden', required: true, placeholder: 'bv. nep, kapot, kwijt' },
    ],
    onSubmit: async d => {
      await store.update('watches', id, { status: 'written_off', write_off: { date: d.date, amount: n(w.total_cost), reason: d.reason }, history: hist(w, `Afgeschreven: ${d.reason}`, d.date) });
      toast('Horloge afgeschreven'); $('dialog.detail')?.close();
    },
  });
}

async function deleteWatch(id) {
  const w = watchById(id);
  const linked = S().expenses.filter(e => e.watch_id === id && (e.capitalized || e.payment_status === 'offset'));
  if (!await confirmDialog('Horloge verwijderen?', `${esc(wname(w))} wordt definitief verwijderd, met alle bankmutaties${linked.length ? ` en ${linked.length} gekoppelde kostenpost(en)` : ''}. Gebruik dit alleen voor een foutieve invoer; gebruik anders Afschrijven of Terug naar verkoper.`)) return;
  for (const p of ['purchase', 'sale', 'refund']) await removeBankRef(`${p}:${id}`);
  await removeBankPrefix(`customer-return:${id}`); await removeBankPrefix(`cr-sale:${id}`);
  for (const e of linked) { await removeBankRef(`expense:${e.id}`); await store.remove('expenses', e.id); }
  for (const e of S().expenses.filter(e => e.watch_id === id)) await store.update('expenses', e.id, { watch_id: null });
  await store.remove('watches', id);
  for (const it of S().items.filter(x => x.data?.watch_id === id)) await saveItem(it.module, it.id, { watch_id: null });
  if (w.batch_id) await syncBatch(w.batch_id);
  await cleanupMailLinks();
  $('dialog.detail')?.close(); toast('Verwijderd'); render();
}

// Een hele bundel-inkoop in één keer verwijderen
async function deleteBatch(batchId) {
  const b = S().purchase_batches.find(x => x.id === batchId); if (!b) return;
  const ws = S().watches.filter(w => w.batch_id === batchId);
  const sold = ws.filter(w => w.status === 'sold');
  const linked = S().expenses.filter(e => ws.some(w => w.id === e.watch_id) && (e.capitalized || e.payment_status === 'offset'));
  if (!await confirmDialog('Hele bestelling verwijderen?', `De bestelling van ${fdate(b.purchase_date)}${b.platform ? ` via ${esc(b.platform)}` : ''} (${euro(b.total_cost)}) wordt definitief verwijderd, met alle ${ws.length} horloges en de bankmutaties${sold.length ? `, <b>ook ${sold.length} verkoop/verkopen</b>` : ''}${linked.length ? ` en ${linked.length} gekoppelde kostenpost(en)` : ''}. Gebruik dit alleen voor een foutieve invoer.`)) return;
  for (const w of ws) {
    for (const p of ['purchase', 'sale', 'refund']) await removeBankRef(`${p}:${w.id}`);
    await removeBankPrefix(`customer-return:${w.id}`); await removeBankPrefix(`cr-sale:${w.id}`);
    for (const e of S().expenses.filter(e => e.watch_id === w.id)) {
      if (e.capitalized || e.payment_status === 'offset') { await removeBankRef(`expense:${e.id}`); await store.remove('expenses', e.id); }
      else await store.update('expenses', e.id, { watch_id: null });
    }
    await store.remove('watches', w.id);
    for (const it of S().items.filter(x => x.data?.watch_id === w.id)) await saveItem(it.module, it.id, { watch_id: null });
  }
  await removeBankRef(`batch:${batchId}`);
  if (S().purchase_batches.some(x => x.id === batchId)) await store.remove('purchase_batches', batchId);
  await cleanupMailLinks();
  $('dialog.detail')?.close(); toast('Bestelling verwijderd'); render();
}

async function deleteExpense(id, fromForm = false) {
  const e = S().expenses.find(x => x.id === id);
  const w = e.watch_id && watchById(e.watch_id);
  if (e.payment_status === 'offset' && w?.supplier_return?.payment === 'received') { toast('Deze kosten zijn al verrekend met een ontvangen terugbetaling en kunnen niet meer weg', 'bad'); return false; }
  if (!await confirmDialog('Uitgave verwijderen?', `${esc(e.description)} (${euro(e.amount)}) wordt verwijderd, inclusief de bankmutatie${e.capitalized && w ? ` en de verhoging van de kostprijs van ${esc(wname(w))}` : ''}.`)) return false;
  if (e.capitalized && w) await store.update('watches', w.id, { extra_costs: round2(Math.max(0, n(w.extra_costs) - n(e.amount))), total_cost: round2(n(w.total_cost) - n(e.amount)), history: hist(w, `Kosten "${e.description}" verwijderd`) });
  await removeBankRef(`expense:${id}`); await store.remove('expenses', id);
  if (w?.batch_id) await syncBatch(w.batch_id);
  await cleanupMailLinks();
  toast('Verwijderd'); if (!fromForm) render();
  return true;
}

function addReceiptForm(table, id) {
  openForm({
    eyebrow: 'Bon toevoegen', title: 'Bon of factuur', submit: 'Opslaan',
    fields: [{ name: 'receipt', label: 'Bestand (foto of pdf)', type: 'file', wide: true }],
    onSubmit: async d => { if (!d.receipt) { toast('Kies een bestand', 'bad'); return false; } await store.update(table, id, { receipt_path: await uploadReceipt(d.receipt) }); toast('Bon opgeslagen'); },
  });
}

// Bestand (bon, document, mailbijlage, OneDrive-bestand) bekijken in een venster in de app
const extOf = s => (String(s || '').match(/\.([a-z0-9]{2,5})(?:$|\?)/i) || [])[1]?.toLowerCase() || '';
async function sniffType(blob, name) {
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  const h = String.fromCharCode(...head);
  if (h.startsWith('%PDF')) return 'application/pdf';
  if (head[0] === 0xff && head[1] === 0xd8) return 'image/jpeg';
  if (h.startsWith('\x89PNG')) return 'image/png';
  if (h.startsWith('RIFF')) return 'image/webp';
  const e = extOf(name);
  return blob.type && blob.type !== 'application/octet-stream' ? blob.type : e === 'pdf' ? 'application/pdf' : /^(txt|eml|csv)$/.test(e) ? 'text/plain' : blob.type || '';
}
async function openFile(path, name = '') {
  const label = name || path.split('/').pop();
  try {
    const blob = await store.fileBlob(path);
    if (!blob) { toast('Bestand niet gevonden', 'bad'); return; }
    await viewBlob(blob, label, path);
  } catch (err) { toast(`Bestand openen lukte niet: ${err.message}`, 'bad'); }
}
async function viewBlob(blob, name, path = '', extra = {}) {
  const type = await sniffType(blob, path || name);
  // mailtekst als bon: netjes opgemaakt als document
  if (type.startsWith('text/')) {
    const mail = (S().items || []).find(i => i.module === 'mail' && (i.data?.body_path === path || i.data?.linked_file === path))?.data;
    return viewMailDoc(await blob.text(), mail, name);
  }
  const url = URL.createObjectURL(type ? new Blob([blob], { type }) : blob);
  const fname = /\.[a-z0-9]{2,5}$/i.test(name) ? name : `${name}${type === 'application/pdf' ? '.pdf' : type.startsWith('image/') ? '.' + type.split('/')[1].replace('jpeg', 'jpg') : ''}`;
  const body = type.startsWith('image/') ? `<div class="fv-img"><img src="${url}" alt="${esc(name)}"></div>`
    : type === 'application/pdf' ? `<iframe class="fv-pdf" src="${url}#view=FitH" title="${esc(name)}"></iframe>`
    : `<div class="fv-none"><p>Dit bestand kan niet in de app worden getoond. Download het om het te openen.</p></div>`;
  const dlg = openDialog(`<div class="modal-body fv"><header><div><div class="eyebrow">Bestand</div><h2>${esc(name)}</h2></div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header>
    ${body}
    <footer class="row-actions"><a class="btn" href="${url}" download="${esc(fname)}">↓ Downloaden</a>${extra.webUrl ? `<a class="btn" href="${esc(extra.webUrl)}" target="_blank" rel="noopener">Openen in OneDrive ↗</a>` : `<a class="btn ghost" href="${url}" target="_blank" rel="noopener">Openen in nieuw tabblad ↗</a>`}<button type="button" class="btn primary" data-close>Sluiten</button></footer></div>`, 'detail fv-dlg');
  dlg.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 60000));
}
// Een bevestigingsmail (zonder pdf) tonen als bon op papier, met "Opslaan als pdf"
function viewMailDoc(text, mail, name) {
  const body = typeof cleanMail === 'function' ? cleanMail(text) : text;
  const when = mail?.date ? new Date(mail.date).toLocaleString('nl-NL', { dateStyle: 'long', timeStyle: 'short' }) : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(mail?.subject || name)}</title><style>
    body{font:14px/1.55 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1b1a17;margin:0;background:#fff}
    .doc{max-width:720px;margin:0 auto;padding:36px 40px}
    .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1b1a17;padding-bottom:14px;margin-bottom:18px}
    .brand{font:600 20px/1 Georgia,serif;letter-spacing:.18em}.brand small{display:block;font:500 9px/1.6 sans-serif;letter-spacing:.3em;color:#9a7a3c;margin-top:4px}
    .lab{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#7d766a}
    h1{font:600 19px/1.3 Georgia,serif;margin:0 0 12px}
    table{border-collapse:collapse;margin-bottom:18px;font-size:13px}td{padding:3px 14px 3px 0;vertical-align:top}td:first-child{color:#7d766a;white-space:nowrap}
    pre{white-space:pre-wrap;word-wrap:break-word;font:inherit;margin:0;padding:16px 18px;background:#faf8f3;border:1px solid #ece6d8;border-radius:8px}
    .foot{margin-top:18px;font-size:11px;color:#9a9286}
    @media print{.doc{padding:0}pre{background:none;border:0;padding:0}}
  </style></head><body><div class="doc">
    <div class="top"><div class="brand">LUMAR<small>WATCHES</small></div><div class="lab">Bon uit e-mail</div></div>
    <h1>${esc(mail?.subject || name)}</h1>
    <table>${mail?.from ? `<tr><td>Van</td><td>${esc(mail.from)}</td></tr>` : ''}${when ? `<tr><td>Datum</td><td>${esc(when)}</td></tr>` : ''}${mail?.amounts?.length ? `<tr><td>Bedrag</td><td>${esc(euro(mail.amounts[0]))}</td></tr>` : ''}</table>
    <pre>${esc(body)}</pre>
    <div class="foot">Bewaard door LUMAR Watches als bewijsstuk bij de administratie.</div>
  </div></body></html>`;
  const dlg = openDialog(`<div class="modal-body fv"><header><div><div class="eyebrow">Bon uit e-mail</div><h2>${esc(mail?.subject || name)}</h2></div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header>
    <iframe class="fv-pdf fv-doc" title="Bon"></iframe>
    <footer class="row-actions"><button type="button" class="btn" data-fvprint>⤓ Opslaan als pdf / printen</button><button type="button" class="btn primary" data-close>Sluiten</button></footer></div>`, 'detail fv-dlg');
  const fr = $('.fv-doc', dlg); fr.srcdoc = html;
  dlg.addEventListener('click', e => { if (e.target.closest('[data-fvprint]')) fr.contentWindow?.print(); });
}
function viewFile({ url, name = 'Bestand', webUrl = '' }) {
  // OneDrive-bestand: zelf ophalen zodat het in de app getoond wordt; lukt dat niet, dan in OneDrive openen
  fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); })
    .then(b => viewBlob(b, name, name, { webUrl }))
    .catch(() => { if (webUrl) window.open(webUrl, '_blank'); else toast('Bestand openen lukte niet', 'bad'); });
}

// Openstaande post verwerken (bedrag ligt vast, zodat bank en boekhouding altijd gelijk lopen)
function settleForm(pid, opts = {}) {
  const p = pendingPayments(S()).find(x => x.id === pid); if (!p) return;
  openForm({
    eyebrow: p.direction === 'in' ? 'Ontvangst verwerken' : 'Betaling verwerken', title: p.description, submit: 'Verwerken',
    intro: `Bedrag: <b>${euro(p.amount)}</b> ${p.direction === 'in' ? 'ontvangen op' : 'betaald vanaf'} de zakelijke rekening. Wijkt het echte bedrag af? Pas dan eerst de inkoop, verkoop of uitgave aan.`,
    fields: [{ name: 'date', label: 'Datum van de betaling', type: 'date', value: opts.date || today(), required: true }],
    onSubmit: async d => {
      const amt = round2(p.amount), id = p.watchId || p.batchId || p.expenseId;
      const w = watchById(id);
      if (p.kind === 'sale') { await store.update('watches', id, { sale_payment: 'received', history: hist(w, 'Betaling ontvangen', d.date) }); await addBank({ date: d.date, description: `Verkoop ${wname(w)}`, amount: amt, type: 'sale', reference_id: `sale:${id}` }); }
      if (p.kind === 'refund') { await store.update('watches', id, { supplier_return: { ...w.supplier_return, payment: 'received' }, history: hist(w, 'Terugbetaling verkoper ontvangen', d.date) }); await addBank({ date: d.date, description: `Terugbetaling verkoper · ${wname(w)}`, amount: amt, type: 'supplier_refund', reference_id: `refund:${id}` }); }
      if (p.kind === 'customer-return') { const list = customerReturns(w).map((r, i) => i === p.index ? { ...r, payment: 'paid' } : r); await store.update('watches', id, { customer_returns: list, history: hist(w, 'Klant terugbetaald', d.date) }); await addBank({ date: d.date, description: `Terugbetaling klant · ${wname(w)}`, amount: -amt, type: 'customer_refund', reference_id: `customer-return:${id}:${p.index}` }); }
      if (p.kind === 'purchase') { await store.update('watches', id, { purchase_payment: 'paid', history: hist(w, 'Inkoop betaald', d.date) }); await addBank({ date: d.date, description: `Inkoop ${wname(w)}`, amount: -amt, type: 'purchase', reference_id: `purchase:${id}` }); }
      if (p.kind === 'batch') { await store.update('purchase_batches', id, { payment_status: 'paid' }); await addBank({ date: d.date, description: p.description, amount: -amt, type: 'purchase', reference_id: `batch:${id}` }); }
      if (p.kind === 'expense') { await store.update('expenses', id, { payment_status: 'paid' }); await addBank({ date: d.date, description: p.description, amount: -amt, type: 'expense', reference_id: `expense:${id}` }); }
      toast('Verwerkt');
      await opts.after?.();
    },
  });
}

function bankEntryForm(preset = {}) {
  const owed = vatOwed(S());
  openForm({
    eyebrow: 'Bank', title: 'Mutatie toevoegen', submit: 'Opslaan',
    intro: 'Inkopen, verkopen en uitgaven worden automatisch geboekt. Gebruik dit alleen voor stortingen en opnames van vennoten, overige opbrengsten en btw-afdracht.',
    fields: [
      { name: 'type', label: 'Soort', type: 'select', value: preset.type, options: [['owner_deposit', 'Storting door vennoot (bv. startkapitaal)'], ['owner_withdrawal', 'Opname door vennoot'], ['income', 'Overige opbrengst (rente, cashback)'], ['vat_payment', 'Btw-afdracht aan Belastingdienst']] },
      { name: 'partner', label: 'Vennoot', type: 'select', options: partners(), value: store.user?.name, show: d => d.type.startsWith('owner') },
      { name: 'date', label: 'Datum', type: 'date', value: preset.date || today(), required: true },
      { name: 'amount', label: 'Bedrag (€)', type: 'money', required: true, value: preset.amount, hint: owed > 0 ? `Nog af te dragen btw volgens de app: ${euro(owed)}` : '' },
      { name: 'description', label: 'Omschrijving', wide: true, value: preset.description },
    ],
    onSubmit: async d => {
      const amt = round2(d.amount);
      if (amt <= 0) { toast('Vul een bedrag groter dan 0 in', 'bad'); return false; }
      const out = ['owner_withdrawal', 'vat_payment'].includes(d.type);
      const entry = await addBank({ date: d.date, type: d.type, partner: d.type.startsWith('owner') ? d.partner : null, reference_id: d.type === 'vat_payment' && preset.reference_id ? preset.reference_id : null, amount: out ? -amt : amt, description: d.description || (BANK_TYPES[d.type] + (d.type.startsWith('owner') ? ` · ${d.partner}` : '')) });
      toast('Mutatie opgeslagen');
      await preset.after?.(entry);
    },
  });
}

function balanceForm() {
  const cur = bankBalance(S());
  openForm({
    eyebrow: 'Bank', title: 'Saldo corrigeren', submit: 'Corrigeren',
    intro: `Volgens de app is het saldo <b>${euro(cur)}</b>. Vul het echte saldo uit je bankapp in; het verschil wordt geboekt als kasverschil en telt mee in het resultaat. Zoek eerst of er iets vergeten is (een uitgave, storting of verkoop), want dat is beter dan corrigeren. Startkapitaal? Gebruik dan "Storting door vennoot".`,
    fields: [{ name: 'balance', label: 'Werkelijk saldo (€)', type: 'money', allowNegative: true, required: true, value: cur }, { name: 'date', label: 'Datum', type: 'date', value: today() }],
    onSubmit: async d => {
      const diff = round2(n(d.balance) - cur); if (!diff) { toast('Saldo klopt al'); return; }
      await addBank({ date: d.date, type: 'correction', amount: diff, description: `Kasverschil (${diff > 0 ? '+' : ''}${euro(diff)})` }); toast('Saldo gecorrigeerd');
    },
  });
}

// Detailpaneel horloge
// ───────────── Track & trace (Ship24) ─────────────
const CARRIERS = [['', 'Automatisch herkennen'], ['PostNL', 'PostNL'], ['DHL', 'DHL'], ['DPD', 'DPD'], ['UPS', 'UPS'], ['GLS', 'GLS'], ['Vinted Go', 'Vinted Go'], ['Mondial Relay', 'Mondial Relay'], ['Homerr', 'Homerr'], ['Budbee', 'Budbee'], ['bpost', 'bpost'], ['FedEx', 'FedEx']];
const MILESTONE = { pending: 'Wacht op eerste scan', info_received: 'Label aangemaakt', in_transit: 'Onderweg', out_for_delivery: 'Wordt vandaag bezorgd', available_for_pickup: 'Ligt klaar om op te halen', failed_attempt: 'Bezorgpoging mislukt', delivered: 'Bezorgd', exception: 'Probleem met de zending' };
const MS_CLS = { delivered: 'ps-posted', out_for_delivery: 'ship-today', failed_attempt: 'warn', exception: 'warn', available_for_pickup: 'ship-today' };
const SHIP_DIR = [['in', 'Inkoop · naar ons'], ['out', 'Verkoop · naar de koper'], ['return_to_seller', 'Retour naar de verkoper'], ['return_from_customer', 'Retour van een klant · naar ons'], ['to_customer', 'Terugsturen naar de klant'], ['service', 'Naar reparatie / service'], ['other', 'Overig']];
const SHIP_DIR_SHORT = { in: 'naar ons', out: 'naar koper', return_to_seller: 'retour naar verkoper', return_from_customer: 'retour van klant', to_customer: 'terug naar klant', service: 'naar service', other: 'overig' };
const SHIP_INBOUND = ['in', 'return_from_customer'];
const defaultDir = w => ({ sold: 'out', customer_returning: 'return_from_customer', returned: 'return_to_seller', incoming: 'in' }[w.status] || 'out');
// Ship24 gratis: 10 nieuwe zendingen per maand. De app houdt zelf bij welke nummers hij nieuw heeft aangemeld.
const shipLog = () => Array.isArray(S().settings?.ship24_log) ? S().settings.ship24_log : [];
function shipUsage() {
  const ym = today().slice(0, 7), limit = n(S().settings?.ship24_limit) || 10;
  // Nummers uit het logboek én zendingen die deze maand zijn toegevoegd (ook van vóór de teller bestond)
  const nums = new Set([...shipLog().filter(x => String(x.at).slice(0, 7) === ym).map(x => x.number), ...items('shipment').filter(x => String(x.created_at || '').slice(0, 7) === ym).map(x => x.number)].filter(Boolean));
  const used = nums.size;
  return { used, limit, left: Math.max(0, limit - used) };
}
async function logShipNumber(number) {
  if (shipLog().some(x => x.number === number)) return;
  const keep = shipLog().filter(x => String(x.at) > new Date(Date.now() - 400 * 864e5).toISOString());
  try { await store.setSetting('ship24_log', [...keep, { number, at: new Date().toISOString() }]); } catch { /* telt alleen mee voor de teller */ }
}
const shipmentsOf = wid => items('shipment').filter(x => x.watch_id === wid).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
const shipLine = sh => `${MILESTONE[sh.milestone] || 'Onderweg'}${sh.milestone !== 'delivered' && sh.eta ? ` · verwacht ${fdate(String(sh.eta).slice(0, 10))}` : ''}${sh.milestone === 'delivered' && sh.delivered ? ` · ${fdate(String(sh.delivered).slice(0, 10))}` : ''}`;
const fdt2 = d => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? String(d) : x.toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
async function runTrack(number, carrier, postcode = '') {
  return store.invoke('lumar-track', { action: 'track', number, carrier, postcode });
}
// Eigen volgpagina van de vervoerder, voor als Ship24 (nog) niets heeft
const CARRIER_PAGE = { 'Mondial Relay': 'https://www.mondialrelay.nl/zending-volgen/', PostNL: 'https://jouw.postnl.nl/track-and-trace/', DHL: 'https://www.dhl.com/nl-nl/home/tracking.html', DPD: 'https://www.dpd.com/nl/nl/ontvangen/track-en-trace/', UPS: 'https://www.ups.com/track?loc=nl_NL', GLS: 'https://gls-group.com/NL/nl/pakket-volgen/' };
// Volglink naar de site van de vervoerder, met het nummer erin waar dat kan; anders de openbare Ship24-pagina
function carrierOf(sh) {
  if (sh.carrier) return sh.carrier;
  const c = String(sh.courier || '').toLowerCase();
  return c.startsWith('postnl') ? 'PostNL' : c.startsWith('dhl') ? 'DHL' : c.startsWith('dpd') ? 'DPD' : c.startsWith('ups') ? 'UPS' : c.startsWith('gls') ? 'GLS' : c.includes('mondial') ? 'Mondial Relay' : c.startsWith('bpost') ? 'bpost' : c.startsWith('fedex') ? 'FedEx' : '';
}
function trackUrl(sh) {
  const nr = encodeURIComponent(sh.number || ''), pc = encodeURIComponent(String(sh.postcode || '').replace(/\s+/g, '').toUpperCase());
  switch (carrierOf(sh)) {
    case 'PostNL': return `https://jouw.postnl.nl/track-and-trace/${nr}${pc ? `-NL-${pc}` : ''}`;
    case 'DHL': return `https://www.dhl.com/nl-nl/home/tracking/tracking-parcel.html?submit=1&tracking-id=${nr}`;
    case 'DPD': return `https://tracking.dpd.de/status/nl_NL/parcel/${nr}`;
    case 'UPS': return `https://www.ups.com/track?loc=nl_NL&tracknum=${nr}`;
    case 'GLS': return `https://gls-group.com/NL/nl/pakket-volgen?match=${nr}`;
    case 'Mondial Relay': return `https://www.mondialrelay.nl/zending-volgen/?numeroExpedition=${nr}${pc ? `&codePostal=${pc}` : ''}`;
    case 'bpost': return `https://track.bpost.cloud/btr/web/#/search?itemCode=${nr}&lang=nl`;
    case 'FedEx': return `https://www.fedex.com/fedextrack/?trknbr=${nr}`;
    default: return `https://www.ship24.com/tracking?p=${nr}`;
  }
}
const trackLink = (sh, label) => `<button type="button" class="btn small" data-action="ext" data-url="${esc(trackUrl(sh))}" title="Open de volgpagina in een nieuw tabblad">${label || `Volg bij ${esc(carrierOf(sh) || 'Ship24')} ↗`}</button>`;
function trackForm(watchId, shipId = null) {
  const w = watchById(watchId), cur = shipId ? itemById(shipId) : null;
  openForm({
    eyebrow: 'Track & trace', title: wname(w),
    intro: 'Kies de vervoerder en plak het trackingnummer. De app leest de status meteen uit en ververst hem daarna vanzelf.',
    fields: [
      { name: 'carrier', label: 'Vervoerder', type: 'select', options: CARRIERS, value: cur?.carrier || '' },
      { name: 'number', label: 'Trackingnummer', required: true, value: cur?.number || '', placeholder: 'bv. 3SABC1234567' },
      { name: 'postcode', label: 'Postcode ontvanger', value: cur?.postcode || '', placeholder: 'bv. 1906 EW', hint: 'Nodig bij Mondial Relay, soms bij PostNL', show: d => ['Mondial Relay', 'PostNL', ''].includes(d.carrier) },
      { name: 'dir', label: 'Soort zending', type: 'select', options: SHIP_DIR, value: cur?.dir || defaultDir(w) },
      { name: 'note', label: 'Notitie (optioneel)', value: cur?.note || '', placeholder: 'bv. retour na afgewezen klacht' },
    ],
    submit: 'Uitlezen',
    onSubmit: async d => {
      const isNew = !shipLog().some(x => x.number === String(d.number).replace(/\s+/g, '').toUpperCase());
      if (isNew && shipUsage().left <= 0 && !await confirmDialog('Gratis maximum bereikt?', `Volgens de teller van de app zijn deze maand al ${shipUsage().used} van de ${shipUsage().limit} gratis zendingen gebruikt. Ship24 kan deze dan weigeren. Toch proberen?`, 'Toch proberen')) return false;
      let r;
      try { r = await runTrack(d.number, d.carrier, d.postcode); } catch (e) { toast(e.message, 'bad'); return false; }
      if (isNew) logShipNumber(r.number);
      await saveItem('shipment', shipId, { watch_id: watchId, carrier: d.carrier, dir: d.dir, note: d.note || '', postcode: d.postcode || '', number: r.number, trackerId: r.trackerId, milestone: r.milestone, eta: r.eta, delivered: r.delivered, courier: r.courier, events: r.events, checked_at: new Date().toISOString() });
      toast(r.events?.length ? `Gevonden: ${MILESTONE[r.milestone] || 'onderweg'}` : `Opgeslagen, maar Ship24 heeft nog geen scans${d.carrier ? ` van ${d.carrier}` : ''}. De app kijkt later opnieuw; bij de zending staat een link naar de site van de vervoerder.`);
      setTimeout(() => watchDetail(watchId), 50);
    },
  });
}
async function refreshShipment(id, quiet = false) {
  const sh = itemById(id); if (!sh) return;
  try {
    const r = await runTrack(sh.number, sh.carrier, sh.postcode || '');
    await saveItem('shipment', id, { trackerId: r.trackerId, milestone: r.milestone, eta: r.eta, delivered: r.delivered, courier: r.courier, events: r.events, checked_at: new Date().toISOString() });
    if (!quiet) toast(MILESTONE[r.milestone] || 'Bijgewerkt');
  } catch (e) { if (!quiet) toast(e.message, 'bad'); }
}
// Zendingen die nog onderweg zijn af en toe vanzelf verversen (hooguit 5 tegelijk, niet vaker dan elke 3 uur)
let shipAutoAt = 0;
function autoRefreshShipments() {
  if (store.mode !== 'cloud' || Date.now() - shipAutoAt < 10 * 60e3) return;
  shipAutoAt = Date.now();
  const stale = items('shipment').filter(x => x.milestone !== 'delivered' && Date.now() - new Date(x.checked_at || 0).getTime() > 3 * 3600e3).slice(0, 5);
  if (!stale.length) return;
  Promise.all(stale.map(x => refreshShipment(x.id, true))).then(() => render());
}
function shipmentBlock(w) {
  const list = shipmentsOf(w.id);
  if (!list.length) return `<div class="linked"><button class="btn small" data-action="track-add" data-id="${w.id}">＋ Track &amp; trace</button></div>`;
  return list.map(sh => `<div class="ship-card">
      <div class="ship-head"><span class="chip ${MS_CLS[sh.milestone] || 'ship-go'}">${esc(MILESTONE[sh.milestone] || 'Onderweg')}</span>
        <span class="muted small">${esc(sh.carrier || sh.courier || 'Vervoerder')} · ${esc(sh.number)} · ${esc(SHIP_DIR_SHORT[sh.dir] || 'naar ons')}${sh.note ? ` · ${esc(sh.note)}` : ''}</span></div>
      ${sh.milestone !== 'delivered' && sh.eta ? `<div class="ship-eta">Verwacht: <b>${esc(fdt2(sh.eta))}</b></div>` : ''}
      ${sh.milestone === 'delivered' && ['incoming', 'customer_returning'].includes(w.status) && SHIP_INBOUND.includes(sh.dir || 'in') ? `<div class="banner ok ship-arrive">Het pakket is bezorgd. <button class="btn small primary" data-action="arrive" data-id="${w.id}">✓ Zet als binnengekomen</button></div>` : ''}
      ${(sh.events || []).length ? `<ol class="ship-events">${sh.events.slice(0, 5).map((e, i) => `<li class="${i === 0 ? 'now' : ''}"><b>${esc(e.status)}</b><small>${[e.location, fdt2(e.date)].filter(Boolean).map(esc).join(' · ')}</small></li>`).join('')}</ol>${sh.events.length > 5 ? `<small class="muted">En nog ${sh.events.length - 5} eerdere scans.</small>` : ''}` : `<p class="muted small">Ship24 heeft nog geen scans voor deze zending. Kijk op de volgpagina van de vervoerder.</p>`}
      <div class="row-actions"><small class="muted">Bijgewerkt ${esc(fdt2(sh.checked_at))}</small>${trackLink(sh)}<button class="btn small" data-action="track-refresh" data-id="${sh.id}">↻ Verversen</button><button class="btn small ghost" data-action="track-edit" data-id="${sh.id}" data-watch="${w.id}">Wijzigen</button><button class="btn small ghost danger-text" data-action="track-delete" data-id="${sh.id}">Verwijderen</button></div>
    </div>`).join('') + `<div class="linked"><button class="btn small ghost" data-action="track-add" data-id="${w.id}">＋ Nog een zending</button></div>`;
}

async function watchDetail(id) {
  const w = watchById(id); if (!w) return;
  const s = S().settings;
  const batch = w.batch_id && S().purchase_batches.find(b => b.id === w.batch_id);
  const arr = arrivedDate(w), days = arr ? Math.max(0, daysBetween(arr, w.sale_date || today())) : null;
  const cap = capitalizedSum(S(), id), crs = customerReturns(w);
  const row = (l, v) => v === null || v === undefined || v === '' ? '' : `<div class="kv"><span>${l}</span><b>${v}</b></div>`;
  const acts = [];
  if (w.status === 'incoming' || w.status === 'customer_returning') acts.push(`<button class="btn primary" data-action="arrive" data-id="${id}">✓ Binnen</button>`);
  if (w.status === 'in_stock') acts.push(`<button class="btn primary" data-action="sale" data-id="${id}">Verkopen</button>`);
  if (w.status === 'sold') acts.push(`<button class="btn" data-action="customer-return" data-id="${id}">Retour van klant</button>`);
  if (['in_stock', 'incoming'].includes(w.status)) acts.push(`<button class="btn" data-action="supplier-return" data-id="${id}">Terug naar verkoper</button>`, `<button class="btn" data-action="write-off" data-id="${id}">Afschrijven</button>`);
  if (w.status !== 'written_off') acts.push(`<button class="btn" data-action="watch-cost" data-id="${id}">＋ Kosten</button>`);
  if (w.status !== 'written_off' && w.status !== 'returned') acts.push(`<button class="btn" data-action="web-edit" data-id="${id}">${w.web_published ? '● Online' : 'Website'}</button>`);
  acts.push(`<button class="btn" data-action="edit-watch" data-id="${id}">Bewerken</button>`, `<button class="btn ghost danger-text" data-action="delete-watch" data-id="${id}">Verwijderen</button>${w.batch_id ? `<button class="btn ghost danger-text" data-action="delete-batch" data-batch="${w.batch_id}">Hele bestelling verwijderen</button>` : ''}`);
  const dlg = openDialog(`<div class="modal-body wide">
    <header><div><div class="eyebrow">${esc(w.reference || 'Horloge')}</div><h2>${esc(wname(w))}</h2><div>${statusChip(w.status)}</div></div><button class="x" data-close aria-label="Sluiten">×</button></header>
    <div class="detail-grid">
      <div class="photo big" data-photo="${esc(w.photo_path || '')}"><span>${esc(w.brand?.[0] || '◷')}</span></div>
      <div>
        ${(() => { const r = row('Referentie', esc(w.reference)) + row('Serienummer', w.serial ? esc(w.serial) : serialTask(w.id) ? '<button class="chip warn" data-action="edit-watch" data-id="' + w.id + '">Nog invullen</button>' : '') + row('Bouwjaar', w.year ? esc(w.year) : ACTIVE.includes(w.status) ? '<button class="chip" data-action="edit-watch" data-id="' + w.id + '">Nog onbekend</button>' : '') + row('Staat', esc(w.condition)) + row('Box & papieren', BOX_PAPERS[w.box_papers]); return r ? `<h3>Horloge</h3>${r}` : ''; })()}
        <h3>Inkoop</h3>
        ${row('Datum', fdate(w.purchase_date))}${row('Platform', esc(w.purchase_platform))}${row('Verkoper', esc(w.seller))}
        ${row('Inkoopprijs', euro(w.purchase_price))}${row(batch ? 'Aandeel bundelkosten' : 'Extra kosten bij inkoop', euro(n(w.extra_costs) - cap))}${cap ? row('Kosten achteraf', `<button class="link" data-go="financien/expenses">${euro(cap)}</button>`) : ''}${row('Kostprijs', `<span class="big-num">${euro(w.total_cost)}</span>`)}
        ${row('Betaling', { paid: 'Betaald', pending: 'Nog te betalen', private: `Privé · ${esc(w.purchase_paid_by)}`, batch: batch ? `Via bundel (${batch.payment_status === 'pending' ? 'nog te betalen' : 'betaald'})` : 'Bundel' }[w.purchase_payment])}
        ${ACTIVE.includes(w.status) ? row('Geschatte waarde', w.estimated_value ? euro(w.estimated_value) : '—') + row('Binnengekomen', arr ? fdate(arr) : 'Nog onderweg') + row('Dagen in bezit', days ?? '—') : ''}
        ${w.status === 'sold' ? `<h3>Verkoop</h3>${row('Datum', fdate(w.sale_date))}${row('Platform', esc(w.sale_platform))}${row('Koper', esc(w.buyer))}${row('Verkoopprijs', euro(w.sale_price))}${row('Marge', `${signed(marginOf(w))} <small class="muted">verkoop − inkoopprijs</small>`)}${row('Verkoopkosten', euro(w.sale_costs))}${vatOn(s) && w.vat_scheme === 'margin' ? row('Btw (marge)', euro(marginVat(w, s))) : ''}${row('Winst', signed(watchProfit(w, s)))}${row('Doorlooptijd', days == null ? '—' : `${days} dagen`)}${row('Betaling', w.sale_payment === 'pending' ? 'Nog te ontvangen' : 'Ontvangen')}` : ''}
        ${w.supplier_return ? `<h3>Retour naar verkoper</h3>${row('Datum', fdate(w.supplier_return.date))}${row('Terugbetaling', euro(w.supplier_return.refund))}${row('Status', w.supplier_return.payment === 'pending' ? 'Nog te ontvangen' : 'Ontvangen')}` : ''}
        ${crs.length ? `<h3>Retouren van klanten</h3>${crs.map(r => row(`${fdate(r.date)}${r.reason ? ' · ' + esc(r.reason) : ''}`, `${euro(r.received)} ontvangen · ${euro(r.amount)} terug${r.payment === 'pending' ? ' (open)' : ''}`)).join('')}` : ''}
        ${w.write_off ? `<h3>Afschrijving</h3>${row('Datum', fdate(w.write_off.date))}${row('Bedrag', euro(w.total_cost))}${row('Reden', esc(w.write_off.reason))}` : ''}
        <p class="row-actions">${(w.receipt_path || batch?.receipt_path) ? `<button class="link" data-action="file" data-path="${esc(w.receipt_path || batch.receipt_path)}">📎 Bon inkoop bekijken</button>` : `<button class="link" data-action="receipt-add" data-table="${batch ? 'purchase_batches' : 'watches'}" data-id="${batch ? batch.id : id}">＋ Bon inkoop toevoegen</button>`}</p>
        ${w.notes ? `<h3>Notities</h3><p class="notes">${esc(w.notes)}</p>` : ''}
        ${w.status !== 'written_off' ? `<h3>Verzending</h3>${shipmentBlock(w)}` : ''}
        <h3>Documenten</h3>
        <div class="linked">${items('doc').filter(d => d.watch_id === id).map(d => `<button class="chip" data-action="file" data-path="${esc(d.path)}">📄 ${esc(d.name)}</button>`).join('')}<button class="btn small" data-action="doc" data-watch="${id}">＋ Document</button></div>
        <h3>Marketing & taken</h3>
        <div class="linked">${items('post').filter(p => p.watch_id === id).map(p => `<button class="chip ps-${p.status}" data-action="edit-post" data-id="${p.id}">${esc(p.channel || '')} · ${fdate(p.date)}</button>`).join('')}${items('task').filter(t => t.watch_id === id && t.status !== 'done').map(t => `<button class="chip" data-action="edit-task" data-id="${t.id}">☐ ${esc(t.title)}</button>`).join('')}
          <button class="btn small" data-action="post" data-watch="${id}">＋ Post</button><button class="btn small" data-action="task" data-watch="${id}">＋ Taak</button></div>
      </div>
    </div>
    ${(w.history || []).length ? `<h3>Geschiedenis</h3><ol class="timeline">${histGroups(w.history).reverse().map(h => `<li><span>${fdate(h.date)}</span>${esc(h.text)}${h.n > 1 ? ` <small class="muted">(${h.n}×)</small>` : ''}${h.by ? ` <em>· ${esc(h.by)}</em>` : ''}</li>`).join('')}</ol>` : ''}
    <footer class="actions">${acts.join('')}</footer>
  </div>`, 'detail');
  loadPhotos(dlg);
}

async function loadPhotos(root = document) {
  for (const el of root.querySelectorAll('[data-photo]:not([data-loaded])')) {
    el.dataset.loaded = '1';
    const path = el.dataset.photo; if (!path) continue;
    store.fileUrl(path).then(url => { if (url) { el.style.backgroundImage = `url("${url}")`; el.classList.add('has-photo'); } }).catch(() => {});
  }
}

// ───────────── Pagina's ─────────────
const head = (title, sub = '', actions = '') => `<header class="page-head"><div><h1>${title}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div><div class="head-actions">${actions}</div></header>`;
// Cijferboxen: elke box opent een venster met de opbouw (info = functie die de inhoud maakt)
const statReg = new Map(); let statSeq = 0;
const stat = (label, value, sub = '', action = '', info = null) => {
  const id = `s${++statSeq}`, go = /data-go="([^"]+)"/.exec(action)?.[1] || '';
  statReg.set(id, { label, value, sub, go, info });
  return `<button type="button" class="stat" data-stat="${id}" aria-haspopup="dialog"><span>${label}</span><strong>${value}</strong>${sub ? `<small>${sub}</small>` : ''}</button>`;
};
const kpi = (go, label, value, sub, info) => {
  const id = `s${++statSeq}`;
  statReg.set(id, { label, value, sub, go, info });
  return `<button type="button" class="kpi" data-stat="${id}" aria-haspopup="dialog"><span>${label}</span><b>${value}</b><small>${sub}</small></button>`;
};
const GO_NAMES = { reports: 'Rapportages', stock: 'Voorraad', bank: 'Bank', 'financien/bank': 'Bank', 'financien/vat': 'Btw', 'financien/expenses': 'Uitgaven', voorraad: 'Voorraad', financien: 'Financiën', taken: 'Takenbord' };
function openStat(id) {
  const s = statReg.get(id); if (!s) return;
  let body = '';
  try { body = typeof s.info === 'function' ? s.info() : (s.info || ''); } catch (err) { console.error(err); body = '<p class="muted">De details konden niet worden geladen.</p>'; }
  const dlg = openDialog(`<div class="modal-body stat-modal"><header><div><p class="eyebrow">${s.label}</p><div class="stat-modal-val">${s.value}</div>${s.sub ? `<small class="muted">${s.sub}</small>` : ''}</div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header>
    ${body || '<p class="muted">Hier is geen verdere opbouw van.</p>'}
    <footer>${s.go ? `<button type="button" class="btn" data-go="${s.go}">Naar ${GO_NAMES[s.go] || 'pagina'} ›</button>` : ''}<button type="button" class="btn primary" data-close>Sluiten</button></footer></div>`, 'stat-dlg');
  loadPhotos(dlg);
  dlg.addEventListener('click', e => { if (e.target.closest('[data-action]')) setTimeout(() => dlg.open && dlg.close(), 0); });
}
// Bouwstenen voor de inhoud van zo'n venster
const sLines = rows => `<div class="statement">${rows.filter(Boolean).map(([l, v, cls = '']) => `<div class="statement-row ${cls}"><span>${l}</span><b>${v}</b></div>`).join('')}</div>`;
const sHead = t => `<h3 class="stat-sub">${t}</h3>`;
const sList = (rows, none = 'Niets om te tonen.') => rows.length ? `<ul class="list">${rows.slice(0, 60).join('')}</ul>${rows.length > 60 ? `<p class="muted small">En nog ${rows.length - 60} meer.</p>` : ''}` : `<p class="muted">${none}</p>`;
const sWatch = (w, right, sub = '') => `<li data-action="watch" data-id="${w.id}"><div><b>${esc(wname(w))}</b><small>${sub}</small></div><span>${right}</span></li>`;
const sItem = (title, sub, right, attrs = '') => `<li ${attrs}><div><b>${title}</b><small>${sub}</small></div><span>${right}</span></li>`;
const marginOf = w => round2(n(w.sale_price) - n(w.purchase_price));
function resultLines(c, s) {
  return sLines([
    ['Omzet', euro(c.revenue)],
    vatOn(s) && ['Btw margeregeling', `− ${euro(c.vat)}`],
    vatOn(s) && ['Netto-omzet', euro(c.netRevenue), 'sub'],
    ['Inkoopwaarde verkochte horloges', `− ${euro(c.cogs)}`],
    ['Verkoopkosten', `− ${euro(c.saleCosts)}`],
    ['Brutowinst', euro(c.grossProfit - c.saleCosts), 'sub'],
    ['Bedrijfskosten', `− ${euro(c.expenses)}`],
    c.writeOff && ['Afschrijvingen', `− ${euro(c.writeOff)}`],
    c.returnResult && ['Resultaat retouren naar verkoper', euro(c.returnResult)],
    c.customerReturnResult && ['Resultaat retouren van klanten', euro(c.customerReturnResult)],
    c.otherIncome && ['Overige opbrengsten', euro(c.otherIncome)],
    c.corrections && ['Kasverschillen (saldocorrecties)', euro(c.corrections)],
    ['Nettowinst', signed(c.result), 'total'],
  ]);
}
const pendRow = p => sItem(esc(p.description), `${p.direction === 'in' ? 'Te ontvangen' : 'Te betalen'} · ${fdate(p.date)}`, `<span class="${p.direction === 'in' ? 'good' : 'bad'}">${p.direction === 'in' ? '+' : '−'}${euro(p.amount)}</span>`, p.watchId ? `data-action="watch" data-id="${p.watchId}"` : 'data-go="bank"');
const pendInfo = (pend, dir = '') => { const l = dir ? pend.filter(p => p.direction === dir) : pend; return sList(l.map(pendRow), 'Niets openstaand.'); };
function bankInfo(st, bal, recv, pay) {
  const last = [...st.bank_entries].sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at))).slice(0, 10);
  return sLines([['Saldo nu', euro(bal)], ['+ Te ontvangen', euro(recv)], ['− Te betalen', euro(pay)], ['Verwacht saldo', euro(bal + recv - pay), 'total']])
    + sHead('Laatste mutaties') + sList(last.map(e => sItem(esc(e.description), `${fdate(e.date)} · ${BANK_TYPES[e.type] || e.type}`, signed(e.amount), `data-action="bank-open" data-id="${e.id}"`)), 'Nog geen mutaties.');
}
const empty = (text, action = '') => `<div class="empty"><p>${text}</p>${action}</div>`;

function barChart(data) {
  if (!data.some(d => d.result)) return empty('Nog geen resultaat om te tonen.');
  const W = 1100, H = 240, pad = 30, bw = (W - pad * 2) / data.length;
  const max = Math.max(1, ...data.map(d => Math.abs(d.result)));
  const hasNeg = data.some(d => d.result < 0);
  const short = v => (v < 0 ? '−' : '') + '€' + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(1).replace('.', ',') + 'k' : Math.round(Math.abs(v)));
  const zero = hasNeg ? H / 2 : H - pad;
  const scale = (hasNeg ? H / 2 - pad - 8 : H - pad * 2 - 10) / max;
  const bars = data.map((d, i) => {
    const h = Math.abs(d.result) * scale, x = pad + i * bw + bw * 0.18, y = d.result >= 0 ? zero - h : zero;
    const label = new Date(d.month + '-15').toLocaleDateString('nl-NL', { month: 'short' }).replace('.', '');
    return `<g><title>${label}: ${euro(d.result)}</title><rect x="${x}" y="${y}" width="${bw * 0.64}" height="${Math.max(h, d.result ? 1 : 0)}" rx="3" class="${d.result < 0 ? 'neg' : 'pos'}"/>
      ${d.result ? `<text x="${x + bw * 0.32}" y="${d.result >= 0 ? y - 6 : y + h + 14}" class="val">${short(d.result)}</text>` : ''}
      <text x="${x + bw * 0.32}" y="${H - 6}" class="axis">${label}</text></g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Resultaat per maand"><line x1="${pad}" x2="${W - pad}" y1="${zero}" y2="${zero}" class="zero"/>${bars}</svg>`;
}

const pages = {
  dashboard() {
    const st = S(), y = periodRange('year'), c = calc(st, y), all = calc(st);
    const pend = pendingPayments(st), recv = pend.filter(p => p.direction === 'in').reduce((a, p) => a + p.amount, 0), pay = pend.filter(p => p.direction === 'out').reduce((a, p) => a + p.amount, 0);
    const bal = bankBalance(st), acts = actionItems(st);
    const recent = [...st.watches].sort((a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at))).slice(0, 6);
    const rc = fullCheck(st), owed = vatOwed(st), flow = moneyFlow(st, rc);
    return head('Financieel overzicht', `Stand van zaken ${y.label}${isOfficial(st.settings) ? '' : ' · nog geen officieel bedrijf: zonder btw en inkomstenbelasting'}`) + `
      <a class="check-banner ${rc.ok ? 'ok' : 'bad'}" data-go="financien/check">${rc.ok ? `✓ De boekhouding sluit: ${rc.knab ? 'het saldo klopt met Knab, en ' : ''}bank, voorraad, openstaande posten en resultaat kloppen met elkaar.` : `⚠︎ De controle vond ${rc.issues.length} ${rc.issues.length === 1 ? 'punt' : 'punten'} om na te kijken.`} <span>Controle ›</span></a>
      <section class="stats">
        ${stat(`Resultaat ${y.label}`, signed(c.result), `${c.soldCount} verkocht · omzet ${euro(c.revenue)}`, 'data-go="reports"', () => resultLines(c, st.settings))}
        ${stat('Voorraad', euro(all.stock), `${all.stockCount} ${all.stockCount === 1 ? 'horloge' : 'horloges'} · geschat ${euro(all.stockEstimated)}`, 'data-go="stock"', () => sLines([['Kostprijs voorraad', euro(all.stock)], ['Geschatte waarde', euro(all.stockEstimated)], ['Verwachte meerwaarde', signed(all.stockEstimated - all.stock), 'sub']]) + sHead('Horloges') + sList(st.watches.filter(w => ACTIVE.includes(w.status)).sort((a, b) => n(b.total_cost) - n(a.total_cost)).map(w => sWatch(w, euro(w.total_cost), `${STATUS[w.status] || w.status}${w.estimated_value ? ` · geschat ${euro(w.estimated_value)}` : ''}`)), 'Geen horloges op voorraad.'))}
        ${stat('Banksaldo', euro(bal), `verwacht ${euro(bal + recv - pay)}`, 'data-go="bank"', () => bankInfo(st, bal, recv, pay))}
        ${stat('Openstaand', `<span class="good">+${euro(recv)}</span> <span class="bad">−${euro(pay)}</span>`, `te ontvangen / te betalen${vatOn(st.settings) ? ` · btw af te dragen ${euro(owed)}` : ''}`, 'data-go="bank"', () => pendInfo(pend))}
      </section>
      ${flowBar(flow)}
      <section class="cols">
        <div class="card"><div class="card-head"><h2>Actie nodig</h2><span class="badge">${acts.length}</span></div>
          ${acts.length ? `<ul class="list">${acts.slice(0, 8).map(a => `<li ${a.watchId ? `data-action="watch" data-id="${a.watchId}"` : a.kind === 'receipt' ? `data-action="receipt-add" data-table="${a.table}" data-id="${a.recordId}"` : a.kind === 'vat' ? 'data-go="financien/vat"' : 'data-go="bank"'}><div><b>${esc(a.description)}</b><small>${a.reason} · ${fdate(a.date)}</small></div>${a.amount !== undefined ? `<span class="${a.direction === 'in' ? 'good' : 'bad'}">${a.direction === 'in' ? '+' : '−'}${euro(a.amount)}</span>` : '<span class="chev">›</span>'}</li>`).join('')}</ul>` : empty('Alles is bijgewerkt.')}
        </div>
        <div class="card"><div class="card-head"><h2>Recent</h2><a data-go="stock">Alle horloges ›</a></div>
          ${recent.length ? `<ul class="list">${recent.map(w => `<li data-action="watch" data-id="${w.id}"><div class="photo sm" data-photo="${esc(w.photo_path || '')}"><span>${esc(w.brand[0])}</span></div><div><b>${esc(wname(w))}</b><small>${STATUS[w.status]}</small></div><span>${w.status === 'sold' ? signed(watchProfit(w, st.settings)) : euro(w.total_cost)}</span></li>`).join('')}</ul>` : empty('Nog geen horloges. Begin met je eerste inkoop.', '<button class="btn primary" data-action="purchase">＋ Inkoop</button>')}
        </div>
      </section>
      <section class="card"><div class="card-head"><h2>Resultaat per maand</h2><small class="muted">laatste 12 maanden</small></div>${barChart(monthlyResults(st, today().slice(0, 7)))}</section>`;
  },

  stock() {
    const st = S(), q = ui.stockSearch.toLowerCase();
    const filters = [['active', 'Actief'], ['incoming', 'Onderweg'], ['in_stock', 'Op voorraad'], ['customer_returning', 'Retour onderweg'], ['sold', 'Verkocht'], ['returned', 'Terug naar verkoper'], ['written_off', 'Afgeschreven'], ['all', 'Alles']];
    const count = f => st.watches.filter(w => f === 'all' || (f === 'active' ? ACTIVE.includes(w.status) : w.status === f)).length;
    const list = st.watches.filter(w => (ui.stockFilter === 'all' || (ui.stockFilter === 'active' ? ACTIVE.includes(w.status) : w.status === ui.stockFilter)))
      .filter(w => !q || `${w.brand} ${w.model} ${w.reference} ${w.serial} ${w.notes}`.toLowerCase().includes(q))
      .sort((a, b) => String(b.purchase_date).localeCompare(String(a.purchase_date)));
    const c = calc(st);
    setTimeout(autoRefreshShipments, 400);
    return head('Voorraad', `${c.stockCount} ${c.stockCount === 1 ? 'horloge' : 'horloges'} actief · kostprijs ${euro(c.stock)} · geschat ${euro(c.stockEstimated)}`, '<button class="btn" data-action="scan-receipt">✨ Bon scannen</button><button class="btn primary" data-action="purchase">＋ Inkoop</button>') + `
      <div class="toolbar"><input class="search" id="stockSearch" placeholder="Zoek op merk, model, referentie…" value="${esc(ui.stockSearch)}">
        <div class="tabs">${filters.map(([k, l]) => `<button class="${ui.stockFilter === k ? 'on' : ''}" data-filter="${k}">${l} <small>${count(k)}</small></button>`).join('')}</div></div>
      ${list.length ? `<div class="watch-grid">${list.map(w => {
        const arr = arrivedDate(w), days = arr ? Math.max(0, daysBetween(arr, w.sale_date || today())) : null;
        return `<article class="watch" data-action="watch" data-id="${w.id}">
          <div class="photo" data-photo="${esc(w.photo_path || '')}"><span>${esc(w.brand[0])}</span>${statusChip(w.status)}</div>
          <div class="watch-body"><small class="muted">${esc(w.reference || '—')}</small><h3>${esc(w.brand)} <span>${esc(w.model)}</span></h3>
          <div class="watch-nums">${w.status === 'sold' ? `<div><small>Verkocht</small><b>${euro(w.sale_price)}</b></div><div><small>Winst</small>${signed(watchProfit(w, st.settings))}</div>` : `<div><small>Kostprijs</small><b>${euro(w.total_cost)}</b></div><div><small>Geschat</small><b>${w.estimated_value ? euro(w.estimated_value) : '—'}</b></div>`}</div>
          ${(sh => sh && w.status !== 'sold' && (w.status === 'incoming' || sh.milestone !== 'delivered') ? `<button type="button" class="ship-mini ${sh.milestone === 'delivered' ? 'done' : ''}" data-action="ext" data-url="${esc(trackUrl(sh))}" title="Open de volgpagina" style="border:0;font:inherit;font-size:12px;font-weight:600;cursor:pointer">📦 ${esc(carrierOf(sh) || sh.courier || '')} · ${esc(shipLine(sh))} ↗</button>` : '')(shipmentsOf(w.id)[0])}
          <small class="muted">${days == null ? 'onderweg' : `${days} ${days === 1 ? 'dag' : 'dagen'}`}${w.purchase_platform ? ' · ' + esc(w.purchase_platform) : ''}</small></div></article>`;
      }).join('')}</div>` : empty(st.watches.length ? 'Geen horloges gevonden met dit filter.' : 'Nog geen horloges in de voorraad.', '<button class="btn primary" data-action="purchase">＋ Eerste inkoop</button>')}`;
  },

  shipments() {
    const st = S(), all = items('shipment').map(sh => ({ ...sh, w: watchById(sh.watch_id) })).filter(x => x.w);
    const active = all.filter(x => x.milestone !== 'delivered').sort((a, b) => String(a.eta || '9').localeCompare(String(b.eta || '9')));
    const done = all.filter(x => x.milestone === 'delivered').sort((a, b) => String(b.delivered || b.checked_at).localeCompare(String(a.delivered || a.checked_at)));
    const u = shipUsage(), f = ui.shipFilter || 'active';
    const list = f === 'active' ? active : f === 'done' ? done : [...active, ...done];
    const row = x => `<tr data-action="watch" data-id="${x.w.id}">
      <td><b>${esc(wname(x.w))}</b>${x.note ? `<small class="muted"> · ${esc(x.note)}</small>` : ''}</td>
      <td>${esc(SHIP_DIR.find(([k]) => k === (x.dir || 'in'))?.[1] || '')}</td>
      <td>${esc(x.carrier || x.courier || '—')}<small class="muted"> ${esc(x.number)}</small></td>
      <td><span class="chip ${MS_CLS[x.milestone] || 'ship-go'}">${esc(MILESTONE[x.milestone] || 'Onderweg')}</span></td>
      <td>${x.milestone === 'delivered' ? (x.delivered ? esc(fdt2(x.delivered)) : 'Bezorgd') : x.eta ? esc(fdt2(x.eta)) : '<span class="muted">—</span>'}</td>
      <td class="muted">${esc(fdt2(x.checked_at))}</td>
      <td class="r" style="white-space:nowrap">${trackLink(x, 'Online ↗')} <button class="btn small" data-action="track-refresh" data-id="${x.id}" aria-label="Verversen">↻</button></td></tr>`;
    setTimeout(autoRefreshShipments, 400);
    return head('Verzendingen', 'Alle pakketten met track & trace: inkopen, verkopen en retouren.', `<button class="btn" data-action="track-refresh-all">↻ Alles verversen</button><button class="btn primary" data-action="track-new">＋ Zending</button>`) + `
      <section class="stats">
        ${stat('Onderweg', String(active.length), active[0]?.eta ? `eerstvolgende ${fdate(String(active[0].eta).slice(0, 10))}` : '', '', () => sList(active.map(x => sWatch(x.w, esc(MILESTONE[x.milestone] || 'Onderweg'), `${esc(SHIP_DIR_SHORT[x.dir] || '')} · ${esc(x.carrier || x.courier || '')} ${esc(x.number)}`)), 'Geen pakketten onderweg.'))}
        ${stat('Bezorgd', String(done.length), 'totaal', '', () => sList(done.map(x => sWatch(x.w, x.delivered ? esc(fdate(String(x.delivered).slice(0, 10))) : 'Bezorgd', esc(SHIP_DIR_SHORT[x.dir] || ''))), 'Nog niets bezorgd.'))}
        ${stat('Ship24 deze maand', `${u.used} / ${u.limit}`, `${u.left} gratis zending${u.left === 1 ? '' : 'en'} over`, 'data-go="instellingen/set-integrations"', () => `<p class="muted">Ship24 rekent bij het gratis abonnement per nieuw trackingnummer. Een zending verversen telt niet mee. De app telt de nummers die hij deze kalendermaand nieuw heeft aangemeld; Ship24 zelf kan per 30 dagen vanaf je aanmelddatum tellen. Het exacte aantal zie je in je Ship24-dashboard.</p>`)}
      </section>
      <div class="toolbar"><div class="tabs">${[['active', 'Onderweg', active.length], ['done', 'Bezorgd', done.length], ['all', 'Alles', all.length]].map(([k, l, c]) => `<button class="${f === k ? 'on' : ''}" data-action="set-ui" data-key="shipFilter" data-value="${k}">${l} <small>${c}</small></button>`).join('')}</div></div>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Horloge</th><th>Soort</th><th>Vervoerder</th><th>Status</th><th>Verwacht / bezorgd</th><th>Bijgewerkt</th><th></th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>`
        : empty(all.length ? 'Niets in deze lijst.' : 'Nog geen zendingen. Voeg er een toe bij een horloge, of hier met ＋ Zending.', '<button class="btn primary" data-action="track-new">＋ Zending</button>')}`;
  },

  purchases() {
    const st = S(), r = periodRange(ui.purchPeriod || 'year'), s = st.settings;
    const q = (ui.purchQ || '').toLowerCase();
    const list = st.watches.filter(w => w.purchase_date && inPeriod(w.purchase_date, r.from, r.to))
      .filter(w => !q || [w.brand, w.model, w.reference, w.seller, w.purchase_platform].join(' ').toLowerCase().includes(q))
      .sort((a, b) => b.purchase_date.localeCompare(a.purchase_date));
    const sum = (arr, f) => arr.reduce((a, x) => a + n(f(x)), 0), avg = (arr, f) => arr.length ? sum(arr, f) / arr.length : 0;
    const who = w => w.seller || w.purchase_platform || 'Onbekend';
    const group = (arr, key) => { const m = new Map(); for (const w of arr) { const k = key(w); if (!m.has(k)) m.set(k, []); m.get(k).push(w); } return [...m.entries()]; };
    const suppliers = group(list, who).map(([name, ws]) => ({ name, ws, platforms: [...new Set(ws.map(w => w.purchase_platform).filter(Boolean))].join(', '), last: ws.map(w => w.purchase_date).sort().pop() })).sort((a, b) => b.ws.length - a.ws.length || sum(b.ws, w => w.total_cost) - sum(a.ws, w => w.total_cost));
    const models = group(list, w => `${w.brand} ${w.model}`).map(([name, ws]) => { const sold = ws.filter(w => w.status === 'sold'); return { name, ws, sold, min: Math.min(...ws.map(w => n(w.total_cost))), max: Math.max(...ws.map(w => n(w.total_cost))) }; }).sort((a, b) => b.ws.length - a.ws.length || a.name.localeCompare(b.name));
    const statusOf = w => statusChip(w.status) + (w.batch_id ? ' <span class="chip">bundel</span>' : '');
    return head('Inkopen', `${list.length} ${list.length === 1 ? 'horloge' : 'horloges'} ingekocht · ${r.label}`, `<input class="search small" id="purchSearch" placeholder="Zoek merk, model, leverancier…" value="${esc(ui.purchQ || '')}">${periodSelect(ui.purchPeriod || 'year', 'purchPeriod')}<button class="btn" data-action="scan-receipt">✨ Bon scannen</button><button class="btn primary" data-action="purchase">＋ Inkoop</button>`) + `
      <section class="stats">${stat('Ingekocht', String(list.length), (k => `${k} ${k === 1 ? 'bestelling' : 'bestellingen'}`)(new Set(list.map(w => w.batch_id || w.id)).size), '', () => sList(list.map(w => sWatch(w, euro(w.total_cost), `${fdate(w.purchase_date)} · ${esc(who(w))}`)), 'Nog geen inkopen in deze periode.'))}${stat('Totale kostprijs', euro(sum(list, w => w.total_cost)), `waarvan ${euro(sum(list, w => w.extra_costs))} extra kosten`, '', () => sLines([['Inkoopprijzen', euro(sum(list, w => w.purchase_price))], ['Extra kosten bij inkoop', euro(sum(list, w => w.extra_costs))], (k => k > 0.004 && ['Kosten achteraf (reparatie e.d.)', euro(k)])(sum(list, w => w.total_cost) - sum(list, w => w.purchase_price) - sum(list, w => w.extra_costs)), ['Totale kostprijs', euro(sum(list, w => w.total_cost)), 'total']]) + sHead('Per horloge') + sList([...list].sort((a, b) => n(b.total_cost) - n(a.total_cost)).map(w => sWatch(w, euro(w.total_cost), `inkoop ${euro(w.purchase_price)}${n(w.extra_costs) ? ` + ${euro(w.extra_costs)} kosten` : ''}`))))}${stat('Gem. kostprijs', list.length ? euro(avg(list, w => w.total_cost)) : '—', 'per horloge', '', () => list.length ? sLines([['Laagste', euro(Math.min(...list.map(w => n(w.total_cost))))], ['Gemiddeld', euro(avg(list, w => w.total_cost)), 'sub'], ['Hoogste', euro(Math.max(...list.map(w => n(w.total_cost))))]]) + sHead('Van duur naar goedkoop') + sList([...list].sort((a, b) => n(b.total_cost) - n(a.total_cost)).map(w => sWatch(w, euro(w.total_cost), fdate(w.purchase_date)))) : '')}${stat('Leveranciers / verkopers', String(suppliers.length), suppliers[0] ? `meest: ${esc(suppliers[0].name)}` : '', '', () => sList(suppliers.map(x => sItem(esc(x.name), `${x.ws.length} ${x.ws.length === 1 ? 'horloge' : 'horloges'}${x.platforms ? ` · ${esc(x.platforms)}` : ''} · laatst ${fdate(x.last)}`, euro(sum(x.ws, w => w.total_cost)))), 'Nog geen leveranciers.'))}</section>
      ${!list.length ? empty(q ? 'Niets gevonden.' : 'Nog geen inkopen in deze periode.') : `
        <div class="card flush"><div class="card-head pad"><h2>Per leverancier / verkoper</h2></div><table class="table"><thead><tr><th>Naam</th><th>Platform</th><th class="r">Aantal</th><th class="r">Totaal</th><th class="r">Gem. kostprijs</th><th>Laatste</th></tr></thead><tbody>
          ${suppliers.map(x => `<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.platforms)}</td><td class="r">${x.ws.length}</td><td class="r">${euro(sum(x.ws, w => w.total_cost))}</td><td class="r">${euro(avg(x.ws, w => w.total_cost))}</td><td>${fdate(x.last)}</td></tr>`).join('')}</tbody></table></div>
        <div class="card flush"><div class="card-head pad"><h2>Gemiddelde prijs per model</h2></div><table class="table"><thead><tr><th>Model</th><th class="r">Aantal</th><th class="r">Gem. kostprijs</th><th class="r">Laagste – hoogste</th><th class="r">Gem. verkoop</th><th class="r">Gem. winst</th></tr></thead><tbody>
          ${models.map(x => `<tr><td><b>${esc(x.name)}</b></td><td class="r">${x.ws.length}</td><td class="r">${euro(avg(x.ws, w => w.total_cost))}</td><td class="r">${x.ws.length > 1 && x.min !== x.max ? `${euro(x.min)} – ${euro(x.max)}` : '—'}</td><td class="r">${x.sold.length ? euro(avg(x.sold, w => w.sale_price)) : '—'}</td><td class="r">${x.sold.length ? signed(avg(x.sold, w => watchProfit(w, s))) : '—'}</td></tr>`).join('')}</tbody></table></div>
      ${(bs => bs.length ? `<div class="card flush"><div class="card-head pad"><h2>Bestellingen (bundels)</h2></div><table class="table"><thead><tr><th>Datum</th><th>Leverancier / verkoper</th><th>Platform</th><th class="r">Horloges</th><th class="r">Totaal</th><th>Bon</th><th></th></tr></thead><tbody>
        ${bs.map(b => { const ws = st.watches.filter(w => w.batch_id === b.id); return `<tr data-action="watch" data-id="${ws[0]?.id || ''}"><td>${fdate(b.purchase_date)}</td><td><b>${esc(ws.find(w => w.seller)?.seller || b.reference || '')}</b>${b.reference ? `<small class="muted"> ${esc(b.reference)}</small>` : ''}</td><td>${esc(b.platform || '')}</td><td class="r">${ws.length}</td><td class="r">${euro(b.total_cost)}</td><td>${b.receipt_path ? `<button class="link" data-action="file" data-path="${esc(b.receipt_path)}">📎 Bekijk</button>` : `<button class="link muted" data-action="receipt-add" data-table="purchase_batches" data-id="${b.id}">＋ Bon</button>`}</td><td class="r"><button class="btn small ghost danger-text" data-action="delete-batch" data-batch="${b.id}">Verwijderen</button></td></tr>`; }).join('')}
      </tbody></table></div>` : '')(st.purchase_batches.filter(b => inPeriod(b.purchase_date, r.from, r.to)).sort((a, b) => String(b.purchase_date).localeCompare(String(a.purchase_date))))}
      <div class="card flush"><div class="card-head pad"><h2>Alle inkopen</h2></div><table class="table"><thead><tr><th>Datum</th><th>Horloge</th><th>Platform</th><th>Leverancier / verkoper</th><th class="r">Prijs</th><th class="r">Kostprijs</th><th>Status</th></tr></thead><tbody>
        ${list.map(w => `<tr data-action="watch" data-id="${w.id}"><td>${fdate(w.purchase_date)}</td><td><b>${esc(wname(w))}</b><small class="muted"> ${esc(w.reference || '')}</small></td><td>${esc(w.purchase_platform || '')}</td><td>${esc(w.seller || '')}</td><td class="r">${euro(w.purchase_price)}</td><td class="r">${euro(w.total_cost)}</td><td>${statusOf(w)}</td></tr>`).join('')}
      </tbody></table></div>`}`;
  },

  sales() {
    const st = S(), r = periodRange(ui.salesPeriod), s = st.settings;
    const list = st.watches.filter(w => w.status === 'sold' && inPeriod(w.sale_date, r.from, r.to)).sort((a, b) => b.sale_date.localeCompare(a.sale_date));
    const c = calc(st, r), vat = vatOn(s), margin = round2(list.reduce((a, w) => a + marginOf(w), 0));
    return head('Verkopen', `${list.length} verkocht · ${r.label}`, `${periodSelect(ui.salesPeriod, 'salesPeriod')}<button class="btn primary" data-action="sale">＋ Verkoop</button>`) + `
      <section class="stats">${stat('Omzet', euro(c.revenue), `${list.length} verkocht`, '', () => sList(list.map(w => sWatch(w, euro(w.sale_price), `${fdate(w.sale_date)} · ${esc(w.sale_platform || '')}`)), 'Nog geen verkopen in deze periode.'))}${stat('Marge', signed(margin), 'verkoopprijs − inkoopprijs', '', () => sLines([['Omzet', euro(c.revenue)], ['Inkoopprijzen', `− ${euro(list.reduce((a, w) => a + n(w.purchase_price), 0))}`], ['Marge', signed(margin), 'total']]) + `<p class="muted small">De marge is wat de handel zelf oplevert, vóór inkoop- en verkoopkosten en btw. Het is ook het bedrag waarover de margeregeling btw rekent.</p>` + sHead('Per horloge') + sList([...list].sort((a, b) => marginOf(b) - marginOf(a)).map(w => sWatch(w, signed(marginOf(w)), `${euro(w.sale_price)} − ${euro(w.purchase_price)}`))))}${vat ? stat('Btw (marge)', euro(c.vat), '', 'data-go="financien/vat"', () => sList(list.filter(w => marginVat(w, s)).map(w => sWatch(w, euro(marginVat(w, s)), `marge ${euro(marginOf(w))}`)), 'Geen btw over deze verkopen.')) : ''}${stat('Brutowinst', signed(c.grossProfit - c.saleCosts), 'na alle kosten en btw', '', () => sLines([['Marge', euro(margin)], ['Extra kosten bij inkoop', `− ${euro(round2(c.cogs - list.reduce((a, w) => a + n(w.purchase_price), 0)))}`], ['Verkoopkosten', `− ${euro(c.saleCosts)}`], vat && ['Btw (marge)', `− ${euro(c.vat)}`], ['Brutowinst', signed(c.grossProfit - c.saleCosts), 'total']]) + sHead('Per horloge') + sList(list.map(w => sWatch(w, signed(watchProfit(w, s)), fdate(w.sale_date)))))}${stat('Gem. winst per horloge', list.length ? signed((c.grossProfit - c.saleCosts) / list.length) : '—', list.length ? `gem. marge ${euro(margin / list.length)}` : '', '', () => sList([...list].sort((a, b) => watchProfit(b, s) - watchProfit(a, s)).map(w => sWatch(w, signed(watchProfit(w, s)), `${w.sale_price ? Math.round(watchProfit(w, s) / w.sale_price * 100) : 0}% van de verkoopprijs`)), 'Nog geen verkopen in deze periode.'))}</section>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Datum</th><th>Horloge</th><th>Platform</th><th class="r">Kostprijs</th><th class="r">Verkoop</th><th class="r" title="Verkoopprijs min inkoopprijs">Marge</th><th class="r">Kosten</th>${vat ? '<th class="r">Btw</th>' : ''}<th class="r">Winst</th><th class="r">Winst %</th><th></th></tr></thead><tbody>
        ${list.map(w => { const p = watchProfit(w, s); return `<tr data-action="watch" data-id="${w.id}"><td>${fdate(w.sale_date)}</td><td><b>${esc(wname(w))}</b><small class="muted"> ${esc(w.reference || '')}</small></td><td>${esc(w.sale_platform || '')}</td><td class="r">${euro(w.total_cost)}</td><td class="r">${euro(w.sale_price)}</td><td class="r">${signed(marginOf(w))}</td><td class="r">${euro(w.sale_costs)}</td>${vat ? `<td class="r">${euro(marginVat(w, s))}</td>` : ''}<td class="r">${signed(p)}</td><td class="r">${w.sale_price ? Math.round(p / w.sale_price * 100) : 0}%</td><td>${w.sale_payment === 'pending' ? '<span class="chip warn">open</span>' : ''}</td></tr>`; }).join('')}
      </tbody></table></div>` : empty('Nog geen verkopen in deze periode.')}`;
  },

  expenses() {
    const st = S(), r = periodRange(ui.expensePeriod);
    const list = st.expenses.filter(e => inPeriod(e.date, r.from, r.to)).sort((a, b) => b.date.localeCompare(a.date));
    const ops = list.filter(e => !e.capitalized);
    const byCat = EXPENSE_CATEGORIES.map(cat => [cat, ops.filter(e => e.category === cat).reduce((a, e) => a + n(e.amount), 0)]).filter(x => x[1]);
    const total = ops.reduce((a, e) => a + n(e.amount), 0), capTotal = list.filter(e => e.capitalized).reduce((a, e) => a + n(e.amount), 0);
    const pay = e => ({ paid: 'Zakelijk', pending: '<span class="chip warn">Te betalen</span>', private: `Privé · ${esc(e.paid_by)}`, offset: 'Verrekend' })[e.payment_status] || '';
    return head('Uitgaven', `${euro(total)} bedrijfskosten${capTotal ? ` · ${euro(capTotal)} opgeteld bij kostprijs horloges` : ''} · ${r.label}`, `${periodSelect(ui.expensePeriod, 'expensePeriod')}<button class="btn primary" data-action="expense">＋ Uitgave</button>`) + `
      ${byCat.length ? `<section class="pills">${byCat.map(([c, v]) => `<div><span>${esc(c)}</span><b>${euro(v)}</b></div>`).join('')}</section>` : ''}
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Datum</th><th>Omschrijving</th><th>Categorie</th><th>Betaling</th><th>Bon</th><th class="r">Bedrag</th><th></th></tr></thead><tbody>
        ${list.map(e => `<tr data-action="edit-expense" data-id="${e.id}"><td>${fdate(e.date)}</td><td><b>${esc(e.description)}</b>${e.watch_id ? `<small class="muted"> · ${esc(wname(watchById(e.watch_id)))}</small>` : ''}${e.capitalized ? ' <span class="chip">bij kostprijs</span>' : ''}</td><td>${esc(e.category)}</td><td>${pay(e)}</td>
          <td>${e.receipt_path ? `<button class="link" data-action="file" data-path="${esc(e.receipt_path)}">📎 Bekijk</button>` : `<button class="link muted" data-action="receipt-add" data-table="expenses" data-id="${e.id}">＋ Bon</button>`}</td>
          <td class="r">${euro(e.amount)}</td><td class="r"><button class="x" data-action="delete-expense" data-id="${e.id}" title="Verwijderen">×</button></td></tr>`).join('')}
      </tbody></table></div>` : empty('Nog geen uitgaven in deze periode.')}`;
  },

  bank() {
    const st = S(), bal = bankBalance(st), pend = pendingPayments(st);
    const recv = pend.filter(p => p.direction === 'in').reduce((a, p) => a + p.amount, 0), pay = pend.filter(p => p.direction === 'out').reduce((a, p) => a + p.amount, 0);
    const entries = [...st.bank_entries].sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
    const manual = MANUAL_BANK_TYPES, owed = vatOwed(st);
    const knabLinked = new Set(bankTxs().map(t => t.matched).filter(m => m?.startsWith('bank_entries:')).map(m => m.split(':')[1]));
    setTimeout(maybeAutoBankSync, 0);
    return head('Bank', 'Zakelijke rekening, bijgewerkt door elke betaalde inkoop, verkoop en uitgave.', '<button class="btn" data-action="balance">Saldo corrigeren</button><button class="btn primary" data-action="bank-entry">＋ Mutatie</button>') + `
      <section class="stats">${stat('Saldo', euro(bal), '', '', () => bankInfo(st, bal, recv, pay))}${stat('Te ontvangen', `<span class="good">${euro(recv)}</span>`, '', '', () => pendInfo(pend, 'in'))}${stat('Te betalen', `<span class="bad">${euro(pay)}</span>`, '', '', () => pendInfo(pend, 'out'))}${stat('Verwacht saldo', euro(bal + recv - pay), vatOn(st.settings) ? `daarna nog btw af te dragen: ${euro(owed)}` : '', '', () => sLines([['Saldo nu', euro(bal)], ['+ Te ontvangen', euro(recv)], ['− Te betalen', euro(pay)], ['Verwacht saldo', euro(bal + recv - pay), 'total'], vatOn(st.settings) && ['Daarna nog btw af te dragen', `− ${euro(owed)}`]]) + sHead('Openstaand') + pendInfo(pend))}</section>
      ${knabCard()}
      <section class="card"><div class="card-head"><h2>Openstaand</h2></div>
        ${pend.length ? `<ul class="list">${pend.map(p => `<li><div><b>${esc(p.description)}</b><small>${p.direction === 'in' ? 'Te ontvangen' : 'Te betalen'} · ${fdate(p.date)}</small></div><span class="${p.direction === 'in' ? 'good' : 'bad'}">${p.direction === 'in' ? '+' : '−'}${euro(p.amount)}</span><button class="btn small" data-action="settle" data-id="${p.id}">Verwerken</button></li>`).join('')}</ul>` : empty('Niets openstaand.')}
      </section>
      <section class="card flush"><div class="card-head pad"><h2>Mutaties</h2></div>
        ${entries.length ? `<table class="table"><thead><tr><th>Datum</th><th>Omschrijving</th><th>Soort</th><th class="r">Bedrag</th><th></th></tr></thead><tbody>${entries.map(e => `<tr data-action="bank-open" data-id="${e.id}" class="clickable"><td>${fdate(e.date)}</td><td>${esc(e.description)}</td><td><span class="chip">${BANK_TYPES[e.type] || e.type}</span></td><td class="r">${signed(e.amount)}</td><td class="r">${knabLinked.has(e.id) ? '<span class="chip knab" title="Gekoppeld aan een Knab-transactie">Knab ✓</span>' : manual.includes(e.type) && !e.reference_id ? `<button class="x" data-action="delete-bank" data-id="${e.id}" title="Verwijderen">×</button>` : ''}</td></tr>`).join('')}</tbody></table>` : empty('Nog geen mutaties. Begin met de eerste storting van jullie startkapitaal.', '<button class="btn primary" data-action="bank-entry">＋ Storting</button>')}
      </section>`;
  },

  balans() {
    const st = S(), r = fullCheck(st), pend = pendingPayments(st), caps = partnerCapital(st);
    const sumK = k => round2(pend.filter(p => p.direction === 'in' && p.kind === k).reduce((a, p) => a + p.amount, 0));
    const recvSale = sumK('sale'), recvRefund = sumK('refund'), recvOther = round2(r.receivable - recvSale - recvRefund);
    const inc = st.watches.filter(w => w.status === 'incoming'), back = st.watches.filter(w => w.status === 'customer_returning');
    const stockIn = round2(st.watches.filter(w => w.status === 'in_stock').reduce((a, w) => a + n(w.total_cost), 0));
    const stockInc = round2(inc.reduce((a, w) => a + n(w.total_cost), 0)), stockBack = round2(r.stock - stockIn - stockInc);
    const totA = round2(r.bank + r.stock + r.receivable), totP = round2(r.equity + r.payable + r.vat);
    const line = (l, v, cls = '', sub = '') => `<div class="statement-row ${cls}"><span>${l}${sub ? ` <small class="muted">${sub}</small>` : ''}</span><b>${v}</b></div>`;
    const grp = t => `<div class="bal-grp">${t}</div>`;
    const stockList = () => sList(st.watches.filter(w => ACTIVE.includes(w.status)).map(w => sWatch(w, euro(w.total_cost), STATUS[w.status] || w.status)), 'Geen voorraad.');
    const today_ = fdate(today());
    return head('Balans', `Wat LUMAR bezit, en van wie dat geld is · per ${today_}`, '<button class="btn" data-action="print-balans">Afdrukken / pdf</button>') + `
      <div class="bal-grid">
        <section class="card"><div class="card-head"><h2>Activa</h2><span class="muted small">wat LUMAR heeft</span></div>
          <div class="statement">
            ${grp('Vlottende activa')}
            ${line('Voorraad horloges', euro(r.stock), '', `tegen kostprijs · ${st.watches.filter(w => ACTIVE.includes(w.status)).length} st.`)}
            ${stockInc ? line('&nbsp;&nbsp;waarvan nog te ontvangen (betaald, onderweg)', euro(stockInc), 'muted-row') : ''}${stockBack > 0.004 ? line('&nbsp;&nbsp;waarvan retour van klant onderweg', euro(stockBack), 'muted-row') : ''}
            ${line('Te ontvangen van kopers', euro(recvSale))}
            ${line('Te ontvangen van verkopers', euro(recvRefund), '', 'retouren')}
            ${Math.abs(recvOther) > 0.004 ? line('Overige vorderingen', euro(recvOther)) : ''}
            ${grp('Liquide middelen')}
            ${line('Bank (zakelijke rekening)', euro(r.bank), '', r.knab ? (Math.abs(r.knab.diff) < 0.01 ? '<span class="good">✓ klopt met Knab</span>' : `<span class="bad">Knab: ${euro(r.knab.balance)}</span>`) : '')}
            ${line('Totaal activa', euro(totA), 'total')}
          </div></section>
        <section class="card"><div class="card-head"><h2>Passiva</h2><span class="muted small">van wie het is</span></div>
          <div class="statement">
            ${grp('Eigen vermogen')}
            ${caps.map(c => line(`Kapitaal ${esc(c.partner)}`, euro(c.capital), '', `${euro(c.deposits)} gestort${c.privatePaid ? ` + ${euro(c.privatePaid)} voorgeschoten` : ''}${c.withdrawals ? ` − ${euro(c.withdrawals)} opgenomen` : ''} ${c.profitShare < 0 ? '−' : '+'} ${euro(Math.abs(c.profitShare))} winstaandeel (${c.share}%)`)).join('')}
            ${line('&nbsp;&nbsp;waarvan resultaat tot nu toe', signed(r.result), 'muted-row')}
            ${grp('Vreemd vermogen')}
            ${line('Nog te betalen', euro(r.payable))}
            ${line('Btw af te dragen', euro(r.vat), '', vatOn(st.settings) ? '' : 'nog geen officieel bedrijf')}
            ${line('Totaal passiva', euro(totP), 'total')}
          </div></section>
      </div>
      <section class="stats">
        ${stat('Balans', Math.abs(totA - totP) < 0.01 ? '<span class="good">✓ Sluit</span>' : `<span class="bad">${signed(totA - totP)}</span>`, Math.abs(totA - totP) < 0.01 ? 'activa = passiva' : 'activa en passiva verschillen', 'data-go="financien/check"', () => sLines([['Totaal activa', euro(totA)], ['Totaal passiva', euro(totP)], ['Verschil', signed(round2(totA - totP)), 'total']]))}
        ${stat('Solvabiliteit', totA ? `${Math.round(r.equity / totA * 100)}%` : '—', 'eigen vermogen ÷ totaal', '', () => '<p class="muted">Welk deel van alles wat LUMAR bezit van de vennoten zelf is. Hoe hoger, hoe minder schulden. Boven de 30% geldt meestal als gezond.</p>')}
        ${stat('Direct beschikbaar', euro(r.bank), `binnenkort ${euro(round2(r.bank + r.receivable - r.payable - r.vat))}`, 'data-go="financien/bank"', () => sLines([['Op de bank', euro(r.bank)], ['+ Te ontvangen', euro(r.receivable)], ['− Te betalen', euro(r.payable)], ['− Btw af te dragen', euro(r.vat)], ['Binnenkort beschikbaar', euro(round2(r.bank + r.receivable - r.payable - r.vat)), 'total']]))}
        ${stat('Voorraad', euro(r.stock), `${inc.length} onderweg${back.length ? ` · ${back.length} retour` : ''}`, 'data-go="voorraad/stock"', stockList)}
      </section>`;
  },

  reports() {
    const st = S(), r = periodRange(ui.period), c = calc(st, r), s = st.settings;
    const line = (l, v, cls = '') => `<div class="statement-row ${cls}"><span>${l}</span><b>${v}</b></div>`;
    const group = (title, rows) => `<div class="card"><div class="card-head"><h2>${title}</h2></div>${rows.length ? `<table class="table compact"><thead><tr><th></th><th class="r">Aantal</th><th class="r">Omzet</th><th class="r">Winst</th><th class="r">Gem. dagen</th></tr></thead><tbody>${rows.map(g => `<tr><td>${esc(g.name)}</td><td class="r">${g.count}</td><td class="r">${euro(g.revenue)}</td><td class="r">${signed(g.profit)}</td><td class="r">${g.avgDays}</td></tr>`).join('')}</tbody></table>` : empty('Nog geen verkopen.')}</div>`;
    const year = +today().slice(0, 4);
    return head('Rapportages', `Periode: ${r.label}`, `${periodSelect(ui.period, 'period')}<div class="menu-wrap"><button class="btn" data-action="export">↓ Exporteren (CSV)</button></div>`) + `
      <section class="cols">
        <div class="card"><div class="card-head"><h2>Resultatenrekening</h2></div><div class="statement">
          ${line('Omzet', euro(c.revenue))}
          ${vatOn(s) ? line('Btw margeregeling', `− ${euro(c.vat)}`) + line('Netto-omzet', euro(c.netRevenue), 'sub') : ''}
          ${line('Inkoopwaarde verkochte horloges', `− ${euro(c.cogs)}`)}
          ${line('Brutowinst', euro(c.grossProfit), 'sub')}
          ${line('Verkoopkosten', `− ${euro(c.saleCosts)}`)}
          ${line('Bedrijfskosten', `− ${euro(c.expenses)}`)}
          ${c.writeOff ? line('Afschrijvingen', `− ${euro(c.writeOff)}`) : ''}
          ${c.returnResult ? line('Resultaat retouren naar verkoper', euro(c.returnResult)) : ''}
          ${c.customerReturnResult ? line('Resultaat retouren van klanten', euro(c.customerReturnResult)) : ''}
          ${c.otherIncome ? line('Overige opbrengsten', euro(c.otherIncome)) : ''}
          ${c.corrections ? line('Kasverschillen (saldocorrecties)', euro(c.corrections)) : ''}
          ${line('Nettowinst', signed(c.result), 'total')}
        </div></div>
        <div class="card"><div class="card-head"><h2>Kerncijfers</h2></div><div class="statement">
          ${line('Verkochte horloges', c.soldCount)}
          ${line('Gemiddelde verkoopprijs', c.soldCount ? euro(c.revenue / c.soldCount) : '—')}
          ${line('Gemiddelde winst per horloge', c.soldCount ? euro((c.grossProfit - c.saleCosts) / c.soldCount) : '—')}
          ${line('Winstmarge', c.revenue ? Math.round(c.result / c.revenue * 100) + '%' : '—')}
          ${line('Voorraad tegen kostprijs (nu)', euro(c.stock))}
          ${line('Geschatte voorraadwaarde (nu)', euro(c.stockEstimated))}
        </div></div>
      </section>
      <section class="card"><div class="card-head"><h2>Resultaat per maand</h2><small class="muted">laatste 12 maanden</small></div>${barChart(monthlyResults(st, today().slice(0, 7)))}</section>
      <section class="cols">${group('Per merk', groupSold(st, 'brand', r))}${group('Per verkoopplatform', groupSold(st, 'sale_platform', r))}</section>
      ${vatOn(s) ? `<section class="card"><div class="card-head"><h2>Btw per kwartaal ${year}</h2><small class="muted">margeregeling, indicatief — laat je aangifte controleren</small></div><table class="table compact"><thead><tr><th>Kwartaal</th><th class="r">Verkocht</th><th class="r">Omzet</th><th class="r">Btw (marge)</th><th class="r">Afgedragen in kwartaal</th></tr></thead><tbody>${quarterlyVat(st, year).map(q => `<tr><td>${q.quarter}</td><td class="r">${q.count}</td><td class="r">${euro(q.revenue)}</td><td class="r"><b>${euro(q.vat)}</b></td><td class="r">${euro(q.paid)}</td></tr>`).join('')}</tbody></table><p class="muted small-note">Nog af te dragen in totaal: <b>${euro(vatOwed(st))}</b>. Boek een betaling aan de Belastingdienst via Bank → ＋ Mutatie → Btw-afdracht.</p></section>` : ''}`;
  },

  partners() {
    const st = S(), cap = partnerCapital(st), c = calc(st);
    return head('Vennoten', 'Inbreng, opnames en winstaandeel per vennoot, over de hele looptijd.', '<button class="btn primary" data-action="bank-entry">＋ Storting / opname</button>') + `
      <section class="cols">${cap.map(p => `<div class="card partner"><div class="card-head"><h2>${esc(p.partner)}</h2><span class="badge">${p.share}%</span></div><div class="statement">
        <div class="statement-row"><span>Stortingen</span><b>${euro(p.deposits)}</b></div>
        <div class="statement-row"><span>Privé betaalde inkopen en kosten</span><b>${euro(p.privatePaid)}</b></div>
        <div class="statement-row"><span>Opnames</span><b>− ${euro(p.withdrawals)}</b></div>
        <div class="statement-row sub"><span>Netto inbreng</span><b>${euro(p.contribution)}</b></div>
        <div class="statement-row"><span>Winstaandeel (${p.share}% van ${euro(c.result)})</span><b>${signed(p.profitShare)}</b></div>
        <div class="statement-row total"><span>Kapitaal</span><b>${euro(p.capital)}</b></div></div></div>`).join('')}</section>
      <p class="muted small-note">Kapitaal = stortingen + privé betaalde zaken − opnames + winstaandeel. De winstverdeling stel je in bij Instellingen.</p>`;
  },

  settings() {
    const s = S().settings, st = S(), official = isOfficial(s);
    const ints = ['onedrive', 'gmail', 'instagram', 'tiktok', 'knab'], on = ints.filter(k => integ?.[k]?.connected).length;
    const onlineCount = (team || []).filter(m => m.user_id === store.user?.id || store.online?.has(m.user_id)).length;
    const bs = bankState(), knabDays = bs.valid_until ? Math.ceil((new Date(bs.valid_until) - Date.now()) / 864e5) : null;
    const cat = catalog(), models = Object.values(cat).reduce((a, m) => a + m.length, 0);
    const warn = [];
    if (gmailStale()) warn.push(['Gmail haalt geen nieuwe mails meer op', 'instellingen/set-integrations']);
    if (integ?.knab?.connected && knabDays !== null && knabDays <= 14) warn.push([knabDays <= 0 ? 'De Knab-toestemming is verlopen: koppel Knab opnieuw' : `De Knab-toestemming verloopt over ${knabDays} ${knabDays === 1 ? 'dag' : 'dagen'}`, 'financien/bank']);
    if (bs.error) warn.push(['De Knab-koppeling geeft een foutmelding', 'financien/bank']);
    if (integ?.onedrive?.error) warn.push(['OneDrive werkt niet meer: koppel OneDrive opnieuw', 'instellingen/set-integrations']);
    if (latestVersion && latestVersion > APP_VERSION) warn.push([`Er staat een nieuwe versie klaar (v${latestVersion})`, 'instellingen/settings']);
    const tile = (go, ico, title, sub) => `<a class="set-tile" data-go="instellingen/${go}"><span class="set-ico">${ico}</span><div><b>${title}</b><small>${sub}</small></div><span class="chev">›</span></a>`;
    return head('Instellingen', 'Alles over jullie account, team, bedrijf en koppelingen.') + `
      <section class="card account-card"><span class="avatar big">${esc((store.user?.name || '?')[0].toUpperCase())}</span>
        <div><h2>${esc(store.user?.name || '')}</h2><p class="muted">${esc(store.user?.email || '')}</p><p class="muted small">${store.mode === 'demo' ? 'Demomodus: gegevens staan alleen in deze browser' : 'Verbonden met de gedeelde LUMAR-database · wijzigingen zijn direct zichtbaar voor iedereen'}</p></div>
        <div class="row-actions"><button class="btn" data-action="install" ${window.__installPrompt ? '' : 'hidden'} id="installBtn">⤓ App installeren</button><button class="btn" data-action="logout">Uitloggen</button></div></section>
      ${warn.length ? `<section class="card"><div class="card-head"><h2>Aandacht nodig</h2></div><ul class="list">${warn.map(([t, g]) => `<li data-go="${g}" class="clickable"><span class="bad">●</span> ${esc(t)}<span class="chev">›</span></li>`).join('')}</ul></section>` : ''}
      <div class="set-tiles">
        ${tile('set-team', '👥', 'Team & apparaten', `${(team || []).length || '–'} leden · ${onlineCount} online · ${(devices || []).length}/4 apparaten`)}
        ${tile('set-business', '🏢', 'Bedrijf & belasting', official ? 'Ingeschreven bij de KvK' : 'Nog geen officieel bedrijf · geen btw')}
        ${tile('set-catalog', '⌚', 'Merken & modellen', `${Object.keys(cat).length} merken · ${models} modellen`)}
        ${tile('set-integrations', '🔗', 'Koppelingen', `${on} van ${ints.length} gekoppeld${gmailStale() ? ' · Gmail ligt stil' : ''}${integErrors().length ? ` · ${integErrors().map(b => b.name).join(' en ')} werkt niet` : ''}`)}
        ${tile('set-data', '🗂️', 'Gegevens & app', `${st.watches.length} horloges · versie v${APP_VERSION}`)}
      </div>
      ${settingsVersion()}`;
  },
  'set-team'() {
    const s = S().settings;
    return head('Team & apparaten', 'Wie er in LUMAR zit, op welke apparaten, en hoe de winst verdeeld wordt.') + settingsTeam() + settingsDevices() + `
      <section class="card"><div class="card-head"><h2>Winstverdeling</h2></div>
        <div class="grid">${partners().map(p => `<label class="field"><span>${esc(p)} (%)</span><input type="number" min="0" max="100" step="1" data-share="${esc(p)}" value="${n(s.profit_shares?.[p] ?? 100 / partners().length)}"></label>`).join('')}</div>
        <p class="muted small-note">Samen altijd 100%: verander je het ene percentage, dan past het andere zich vanzelf aan. Wordt automatisch opgeslagen.</p>
      </section>
      <section class="card info-card"><h2>Goed om te weten</h2><ul>
        <li>Iedereen in het team ziet en bewerkt dezelfde gegevens, live.</li>
        <li>De groene stip betekent dat iemand de app op dit moment open heeft.</li>
        <li>Per persoon kunnen maximaal 2 apparaten inloggen. Nieuwe telefoon? Verwijder eerst het oude apparaat hierboven.</li>
        <li>De winstverdeling wordt gebruikt bij Financiën → Vennoten en in de rapportages.</li>
      </ul></section>`;
  },
  'set-business'() {
    const s = S().settings, official = isOfficial(s);
    return head('Bedrijf & belasting', 'Bedrijfsvorm, btw en belastinginstellingen.') + `
      <section class="card"><div class="card-head"><h2>Bedrijfsvorm</h2><span class="chip ${official ? 'ps-posted' : ''}">${official ? 'Ingeschreven bij de KvK' : 'Nog geen officieel bedrijf'}</span></div>
        <div class="choice">
          <label class="check"><input type="radio" name="bstatus" data-setting="business_status" value="informal" ${official ? '' : 'checked'}> <span><b>Nog geen officieel bedrijf</b><br><span class="muted">Geen btw en geen ondernemersaftrek: de app rekent niets met btw of inkomstenbelasting, en de pagina's Btw-aangifte en Belastingen zijn verborgen. Inkoop, verkoop, winst en de winstverdeling werken gewoon.</span></span></label>
          <label class="check"><input type="radio" name="bstatus" data-setting="business_status" value="registered" ${official ? 'checked' : ''}> <span><b>Ingeschreven bij de KvK</b><br><span class="muted">Btw-aangifte, btw-herinneringen en de berekening van inkomstenbelasting worden aangezet.</span></span></label>
        </div>
      </section>
      ${official ? `<section class="card"><div class="card-head"><h2>Btw</h2></div>
        <label class="check"><input type="checkbox" data-setting="vat_enabled" ${s.vat_enabled ? 'checked' : ''}> Btw berekenen volgens de margeregeling</label>
        <p class="muted">Per verkocht horloge: (verkoopprijs − inkoopprijs) × ${s.vat_rate}/${100 + n(s.vat_rate)}. Zet dit uit als jullie onder de kleineondernemersregeling (KOR) vallen. Laat dit altijd controleren door een boekhouder.</p>
      </section>` : ''}
      ${official ? settingsTax() : ''}
      <section class="card info-card"><h2>${official ? 'Wat de app nu voor jullie doet' : 'Als jullie je inschrijven bij de KvK'}</h2><ul>
        ${official ? `<li>Btw volgens de margeregeling per verkocht horloge (als die aanstaat).</li><li>Btw-aangifte per kwartaal onder Financiën → Btw.</li><li>Een schatting van de inkomstenbelasting en ondernemersaftrek onder Financiën → Belastingen.</li>`
          : `<li>Zet hierboven de bedrijfsvorm op "Ingeschreven bij de KvK".</li><li>Dan verschijnen Btw en Belastingen onder Financiën.</li><li>De margeregeling betekent dat je alleen btw betaalt over je winst per horloge, niet over de hele verkoopprijs.</li><li>Laat dit altijd even controleren door een boekhouder.</li>`}
      </ul></section>`;
  },
  'set-catalog'() {
    const st = S(), counts = {};
    for (const w of st.watches) { const k = `${w.brand}|${w.model}`; counts[k] = (counts[k] || 0) + 1; }
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
    return head('Merken & modellen', 'De keuzelijst bij het toevoegen van een inkoop.') + settingsCatalog() + `
      <section class="card"><div class="card-head"><h2>Meest ingekocht</h2></div>
        ${top.length ? `<ul class="list">${top.map(([k, c]) => `<li><span>${esc(k.replace('|', ' '))}</span><b>${c}×</b></li>`).join('')}</ul>` : '<p class="muted">Nog geen inkopen.</p>'}
      </section>`;
  },
  'set-integrations'() {
    const u = shipUsage();
    return head('Koppelingen', 'Verbindingen met OneDrive, Gmail, Knab, Instagram, TikTok en Ship24.') + settingsIntegrations() + `
      <section class="card"><div class="card-head"><h2>Track &amp; trace (Ship24)</h2><a class="link" data-go="voorraad/shipments">Verzendingen ›</a></div>
        <div class="ship-usage"><div><b>${u.used} van ${u.limit}</b> gratis zendingen gebruikt deze maand · <b>${u.left}</b> over</div>
          <div class="ship-usage-bar"><span style="width:${Math.min(100, Math.round(u.used / u.limit * 100))}%;${u.left <= 2 ? 'background:var(--bad)' : ''}"></span></div></div>
        <label class="field inline"><span>Gratis zendingen per maand (volgens je abonnement)</span><input type="number" min="1" step="1" data-setting="ship24_limit" value="${u.limit}"></label>
        <p class="muted small-note">Alleen een nieuw trackingnummer telt mee; verversen niet. De app telt per kalendermaand. Ship24 kan per 30 dagen vanaf je aanmelddatum tellen, dus kijk bij twijfel in je Ship24-dashboard.</p>
      </section>` + `
      <section class="card info-card"><h2>Hoe de koppelingen werken</h2><ul>
        <li><b>OneDrive</b>: bonnen en documenten worden automatisch in de map LUMAR bewaard. Je kunt ook bestanden uit OneDrive kiezen bij een inkoop.</li>
        <li><b>Gmail</b>: een klein script in Google haalt elke paar minuten nieuwe mails op en zet ze bij Documenten → Mail.</li>
        <li><b>Knab</b>: de app kan alleen meelezen (via Enable Banking), nooit geld overmaken. Elke ±180 dagen opnieuw goedkeuren.</li>
        <li><b>Instagram & TikTok</b>: posts plaatsen en statistieken bekijken onder Marketing.</li>
        <li><b>AI (bon scannen, vertalen, links uitlezen)</b>: gebruikt de gratis versie van Google Gemini. Is die even overvol, probeer het dan over een minuutje opnieuw.</li>
        <li>Wachtwoorden en sleutels staan veilig in Supabase en zijn nooit zichtbaar in de app.</li>
      </ul></section>`;
  },
  'set-data'() {
    const st = S(), it = m => (st.items || []).filter(i => i.module === m).length;
    const rows = [['Horloges', st.watches.length], ['Bestellingen (bundels)', st.purchase_batches.length], ['Verkocht', st.watches.filter(w => w.status === 'sold').length], ['Uitgaven', st.expenses.length], ['Bankmutaties in de app', st.bank_entries.length], ['Knab-transacties', bankTxs().length], ['Mails', it('mail')], ['Documenten', it('doc')], ['Ideeën', it('idea')], ['Wishlist', it('wish')], ['Taken', it('task')], ['Posts', it('post')]];
    return head('Gegevens & app', 'Wat er in LUMAR staat, exporteren, en wat er nieuw is.') + `
      <section class="card"><div class="card-head"><h2>Weergave</h2></div><p class="muted">Licht, donker, of automatisch zoals je telefoon of computer staat ingesteld. Geldt per apparaat.</p>${themeSwitch()}</section>
      <section class="card"><div class="card-head"><h2>Jullie gegevens</h2><button class="btn small" data-action="export">↓ Exporteren (CSV)</button></div>
        <div class="data-grid">${rows.map(([l, v]) => `<div><span class="muted small">${l}</span><b>${v}</b></div>`).join('')}</div>
        <p class="muted small-note">Alles staat in een beveiligde Supabase-database in Europa (Ierland). Bonnen en documenten worden daarnaast in OneDrive bewaard.</p>
      </section>
      ${settingsVersion()}
      <section class="card"><div class="card-head"><h2>Wat is er nieuw</h2></div>
        <ul class="changelog">${CHANGELOG.map(([v, d, t]) => `<li><b>v${v}</b> <span class="muted small">${fdate(d)}</span><div>${esc(t)}</div></li>`).join('')}</ul>
      </section>
      <section class="card"><div class="card-head"><h2>Account & app</h2></div>
        <p>Ingelogd als <b>${esc(store.user?.name)}</b>${store.user?.email ? ` (${esc(store.user.email)})` : ''}.</p>
        <p class="muted">${store.mode === 'demo' ? '⚠︎ Demomodus: de gegevens staan alleen in deze browser. Koppel Supabase via config.js om samen te werken.' : 'Verbonden met de gedeelde LUMAR-database. Wijzigingen zijn direct zichtbaar voor jullie allebei.'}</p>
        <div class="row-actions">
          <button class="btn" data-action="install" ${window.__installPrompt ? '' : 'hidden'} id="installBtn">⤓ App installeren</button>
          <button class="btn" data-action="logout">Uitloggen</button>
          ${store.mode === 'demo' ? '<button class="btn ghost danger-text" data-action="reset-demo">Demogegevens wissen</button>' : ''}
        </div>
      </section>
      <section class="card"><div class="card-head"><h2>Juridisch</h2></div>
        <p><a class="link" href="privacy.html" target="_blank" rel="noopener">Privacybeleid ↗</a> · <a class="link" href="terms.html" target="_blank" rel="noopener">Gebruiksvoorwaarden ↗</a></p></section>`;
  },
};

// Actief tabje in het midden zetten. Bewust géén scrollIntoView: die schuift op iOS ook het hele scherm opzij (zwarte balk rechts)
function centerIn(box, sel) {
  const el = box?.querySelector(sel); if (!el) return;
  box.scrollLeft = Math.max(0, el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2);
}
// ───────────── Commandobalk (⌘K / Ctrl+K) ─────────────
function fireAction(action, data = {}) {
  const b = document.createElement('button'); b.hidden = true; b.dataset.action = action;
  for (const [k, v] of Object.entries(data)) b.dataset[k] = v;
  $('#main').append(b); b.click(); b.remove();
}
const normQ = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function cmdResults(q) {
  const st = S(), nq = normQ(q).trim(), words = nq.split(/\s+/).filter(Boolean);
  const hit = hay => { const h = normQ(hay); return words.every(w => h.includes(w)); };
  const score = (title, hay) => { const t = normQ(title); return (t.startsWith(nq) ? 3 : 0) + (t.includes(nq) ? 2 : 0) + (hit(hay) ? 1 : 0); };
  const out = [];
  const add = (group, title, sub, right, run, hay = '', icon = '→') => out.push({ group, title, sub, right, run, hay: `${title} ${sub} ${hay}`, icon });
  // Snel invoeren: "uitgave 6,95 verzending"
  const m = /^(uitgave|kosten|kost)\s+(\d+(?:[.,]\d{1,2})?)\s*(.*)$/i.exec(q.trim());
  if (m) { const amt = +m[2].replace(',', '.'); add('Snel', `Uitgave van ${euro(amt)} toevoegen`, m[3] ? `“${m[3]}”` : 'omschrijving vul je nog in', '', () => expenseForm({ amount: amt, description: m[3] || '' }), q, '＋'); }
  // Horloges
  for (const w of st.watches) {
    const hay = [w.brand, w.model, w.reference, w.serial, w.seller, w.buyer, STATUS[w.status]].join(' ');
    if (words.length && !hit(hay)) continue;
    const right = w.status === 'sold' ? signed(watchProfit(w, st.settings)) : euro(w.total_cost);
    add('Horloges', wname(w), `${STATUS[w.status] || w.status}${w.reference ? ' · ' + w.reference : ''}${w.sale_date ? ' · verkocht ' + fdate(w.sale_date) : w.purchase_date ? ' · ' + fdate(w.purchase_date) : ''}`, right, () => watchDetail(w.id), hay, '◷');
    if (words.length) {
      if (w.status === 'in_stock') add('Acties', `Verkoop registreren: ${wname(w)}`, 'Voorraad', '', () => saleForm(w.id), hay, '＋');
      if (w.status === 'incoming') { add('Acties', `Binnen melden: ${wname(w)}`, 'Voorraad', '', () => fireAction('arrive', { id: w.id }), hay, '✓'); add('Acties', `Track & trace: ${wname(w)}`, 'Verzending', '', () => trackForm(w.id), hay, '📦'); }
    }
  }
  // Openstaande betalingen
  for (const p of pendingPayments(st)) {
    if (words.length && !hit(p.description + ' ontvangst betaling openstaand')) continue;
    add('Openstaand', `${p.direction === 'in' ? 'Ontvangst' : 'Betaling'} verwerken: ${p.description}`, `${p.direction === 'in' ? 'te ontvangen' : 'te betalen'} · ${fdate(p.date)}`, `<span class="${p.direction === 'in' ? 'good' : 'bad'}">${p.direction === 'in' ? '+' : '−'}${euro(p.amount)}</span>`, () => fireAction('settle', { id: p.id }), 'bank', '⇄');
  }
  // Vaste acties
  const acts = [['Inkoop toevoegen', 'purchase', 'horloge kopen inkoop nieuw'], ['Bon scannen', 'scan-receipt', 'bon factuur scannen foto'], ['Uitgave toevoegen', 'expense', 'kosten uitgave'], ['Bankmutatie toevoegen', 'bank-entry', 'storting opname bank mutatie'], ['Taak toevoegen', 'task', 'taak todo'], ['Post plannen', 'post', 'instagram tiktok post content'], ['Idee toevoegen', 'idea', 'idee'], ['Uren schrijven', 'hours-add', 'uren tijd'], ['Document toevoegen', 'doc', 'document contract pdf']];
  for (const [t, a, h] of acts) if (!words.length || hit(t + ' ' + h)) add('Acties', t, '', '', () => fireAction(a), h, '＋');
  add('Acties', document.documentElement.dataset.theme === 'dark' ? 'Lichte modus aanzetten' : 'Donkere modus aanzetten', 'Weergave', '', () => { try { localStorage.setItem(THEME_KEY, document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); } catch {} applyTheme(); render(); }, 'thema donker licht dark mode weergave', '◐');
  // Pagina's
  add('Ga naar', 'Start', 'Overzicht van alles', '', () => go('home'), 'home begin', '→');
  for (const [k, mod] of Object.entries(MODULES)) for (const [pk, l] of pagesOf(k)) add('Ga naar', l, mod.name, '', () => go(`${k}/${pk}`), `${mod.name} ${k} ${pk}`, '→');
  // Mails
  if (words.length) for (const ml of items('mail').filter(x => hit(`${x.subject} ${x.from}`)).slice(0, 6)) add('Mails', ml.subject || '(geen onderwerp)', `${ml.from || ''}${ml.date ? ' · ' + fdate(String(ml.date).slice(0, 10)) : ''}`, '', () => fireAction('mail-open', { id: ml.id }), '', '✉');
  // Filteren en sorteren
  let list = words.length ? out.filter(x => x.group === 'Snel' || hit(x.hay)) : out.filter(x => ['Openstaand', 'Acties'].includes(x.group) || (x.group === 'Ga naar' && x.sub === (MODULES[route.mod]?.name)));
  if (words.length) list = list.map(x => ({ ...x, s: score(x.title, x.hay) + (x.group === 'Snel' ? 10 : 0) })).sort((a, b) => b.s - a.s);
  const order = ['Snel', 'Horloges', 'Acties', 'Openstaand', 'Ga naar', 'Mails'], groups = {};
  for (const x of list) { (groups[x.group] ||= []); if (groups[x.group].length < (words.length ? 6 : 8)) groups[x.group].push(x); }
  return order.filter(g => groups[g]).flatMap(g => groups[g]);
}
let cmdOpen = null;
function openCommand() {
  if (cmdOpen) return;
  const dlg = openDialog(`<div class="cmdk"><div class="cmdk-in"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input type="search" placeholder="Zoek of doe iets… bijv. “seastar” of “uitgave 6,95 verzending”" aria-label="Zoeken of een actie kiezen" autocomplete="off" spellcheck="false"><button class="x" data-close aria-label="Sluiten">esc</button></div>
    <div class="cmdk-list" role="listbox"></div>
    <div class="cmdk-foot"><span>↑↓ kiezen</span><span>↵ openen</span><span>esc sluiten</span></div></div>`, 'cmdk-dlg');
  cmdOpen = dlg;
  const inp = $('input', dlg), listEl = $('.cmdk-list', dlg);
  let res = [], sel = 0;
  const draw = () => {
    res = cmdResults(inp.value); sel = Math.min(sel, Math.max(0, res.length - 1));
    let g = '';
    listEl.innerHTML = res.length ? res.map((x, i) => `${x.group !== g ? `<div class="cmdk-g">${esc(g = x.group)}</div>` : ''}<button type="button" class="cmdk-it ${i === sel ? 'on' : ''}" data-i="${i}" role="option" aria-selected="${i === sel}"><span class="cmdk-ico">${x.icon}</span><span class="cmdk-t"><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span>${x.right ? `<span class="cmdk-r">${x.right}</span>` : ''}</button>`).join('') : '<p class="muted cmdk-none">Niets gevonden. Probeer een merk, model, referentie of een actie.</p>';
    listEl.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const runSel = i => { const x = res[i]; if (!x) return; dlg.close(); setTimeout(() => x.run(), 30); };
  inp.addEventListener('input', () => { sel = 0; draw(); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(res.length - 1, sel + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); runSel(sel); }
  });
  listEl.addEventListener('click', e => { const b = e.target.closest('.cmdk-it'); if (b) runSel(+b.dataset.i); });
  dlg.addEventListener('close', () => { cmdOpen = null; });
  draw(); setTimeout(() => inp.focus(), 20);
}
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k' && store?.user) { e.preventDefault(); cmdOpen ? cmdOpen.close() : openCommand(); }
});

// ───────────── Weergave: licht / donker / automatisch ─────────────
const THEME_KEY = 'lumar-theme';
const themePref = () => { try { return localStorage.getItem(THEME_KEY) || 'light'; } catch { return 'light'; } };
function applyTheme() {
  const p = themePref(), dark = p === 'dark' || (p === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0b0a08' : '#14130f');
}
applyTheme();
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (themePref() === 'auto') applyTheme(); }); } catch {}
// Zijbalk: alleen Licht of Donker, als nette schakelaar over de volle breedte (Auto staat bij Gegevens & app)
const themeToggle = () => {
  const dark = document.documentElement.dataset.theme === 'dark';
  const sun = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const moon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
  const b = (k, l, ic, on) => `<button type="button" class="${on ? 'on' : ''}" data-action="theme" data-value="${k}" aria-pressed="${on}" style="flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 10px">${ic}${l}</button>`;
  return `<div class="theme-switch" role="group" aria-label="Weergave" style="display:flex;width:100%;padding:3px">${b('light', 'Licht', sun, !dark)}${b('dark', 'Donker', moon, dark)}</div>`;
};
const themeSwitch = () => `<div class="theme-switch" role="group" aria-label="Weergave">${[['light', 'Licht'], ['dark', 'Donker'], ['auto', 'Auto']].map(([k, l]) => `<button type="button" class="${themePref() === k ? 'on' : ''}" data-action="theme" data-value="${k}" aria-pressed="${themePref() === k}">${l}</button>`).join('')}</div>`;
function render() {
  if (!store?.user) return;
  const home = route.mod === 'home';
  $('#sidebar').innerHTML = sidebarHtml();
  $('#mtop').innerHTML = mobileTopHtml();
  const barX = $('#mbar .mbar-scroll')?.scrollLeft || 0;
  $('#mbar').innerHTML = mobileBarHtml();
  const bar = $('#mbar .mbar-scroll'); if (bar) bar.scrollLeft = barX; // onderbalk blijft staan waar je hem liet
  const main = $('#main');
  const scroll = main.scrollTop;
  statReg.clear(); statSeq = 0;
  main.innerHTML = home ? launcher() : pages[route.page]();
  main.scrollTop = scroll;
  labelTables(main);
  centerIn($('#mtop .mtabs'), '.on');
  loadPhotos(main);
  const os = $('#odSearch');
  if (os) os.onkeydown = async ev => { if (ev.key !== 'Enter') return; ui.odQuery = os.value.trim(); if (!ui.odQuery) { od.search = null; render(); return; } od.search = { children: [] }; render(); try { od.search = await store.invoke('lumar-integrations', { action: 'od-search', q: ui.odQuery }); } catch (e) { toast(e.message, 'bad'); od.search = null; } render(); };
  const ou = $('#odUpload');
  if (ou) ou.onchange = () => odUpload([...ou.files]).catch(e => toast(e.message, 'bad'));
  const ms = $('#mailSearch');
  if (ms) ms.oninput = () => { ui.mailSearch = ms.value; const pos = ms.selectionStart; render(); const m2 = $('#mailSearch'); m2.focus(); m2.setSelectionRange(pos, pos); };
  const search = $('#stockSearch');
  if (search) search.oninput = () => { ui.stockSearch = search.value; const pos = search.selectionStart; render(); const s2 = $('#stockSearch'); s2.focus(); s2.setSelectionRange(pos, pos); };
  const ps = $('#purchSearch');
  if (ps) ps.oninput = () => { ui.purchQ = ps.value; const pos = ps.selectionStart; render(); const p2 = $('#purchSearch'); p2.focus(); p2.setSelectionRange(pos, pos); };
}

const routeHash = () => route.mod === 'home' ? 'home' : `${route.mod}/${route.page}`;
function go(target = 'home') {
  let [mod, pg] = String(target || 'home').split('/');
  if (!MODULES[mod]) { const m = moduleOf(mod); if (m) { pg = mod; mod = m; } else { mod = 'home'; pg = null; } }
  if (mod !== 'home' && !MODULES[mod].pages.some(([k]) => k === pg)) pg = MODULES[mod].pages[0][0];
  const changed = mod !== route.mod || pg !== route.page;
  route = { mod, page: pg };
  if (location.hash.slice(1) !== routeHash()) location.hash = routeHash();
  if (changed) $('#main').scrollTop = 0;
  else $('#main').scrollTo({ top: 0, behavior: 'smooth' });
  render();
}

function exportCsv() {
  const st = S();
  const files = {
    'lumar-horloges.csv': st.watches.map(w => ({ ...w, winst: w.status === 'sold' ? watchProfit(w, st.settings) : '', btw_marge: marginVat(w, st.settings), history: undefined, photo_path: undefined })),
    'lumar-uitgaven.csv': st.expenses, 'lumar-bank.csv': st.bank_entries,
  };
  for (const [name, rows] of Object.entries(files)) {
    if (!rows.length) continue;
    const clean = rows.map(r => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + toCsv(clean)], { type: 'text/csv;charset=utf-8' }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  toast('Export gedownload');
}

// ───────────── Apps (startscherm en modules) ─────────────
const ICON = {
  voorraad: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="m3 7.5 9 4.5 9-4.5M12 12v9"/>',
  financien: '<path d="M3.5 20.5h17"/><path d="M6.5 17v-5M11 17V7.5M15.5 17v-7M20 17V4.5"/>',
  marketing: '<path d="M4 10v4h3l7 5V5l-7 5z"/><path d="M17.5 9a4 4 0 0 1 0 6"/>',
  ideeen: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5.6 1.2.6 2.2h6c0-1 0-1.7.6-2.2A6 6 0 0 0 12 3z"/>',
  taken: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path d="m8 12.5 2.8 2.8L16.5 9"/>',
  branding: '<circle cx="12" cy="12" r="9"/><circle cx="7.8" cy="11" r="1.2"/><circle cx="10.5" cy="7.2" r="1.2"/><circle cx="15.2" cy="8" r="1.2"/><path d="M13 21c-1.7 0-2.3-1.2-2.3-2.2 0-1.3 1-2.1 2.3-2.1h2.2A3.8 3.8 0 0 0 19 13"/>',
  documenten: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  instellingen: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
  more: '<circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/>',
  apps: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
};
const icon = (k, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k] || ''}</svg>`;

const MODULES = {
  voorraad: { name: 'Voorraad', desc: 'Horloges, inkoop en verkoop', color: '#8a6a35', pages: [['stock', 'Voorraad'], ['purchases', 'Inkopen'], ['sales', 'Verkopen'], ['shipments', 'Verzendingen']], quick: [['purchase', '＋ Inkoop', 'primary'], ['sale', '＋ Verkoop']] },
  financien: { name: 'Financiën', desc: 'Resultaat, uitgaven, bank en vennoten', color: '#2f6b4f', pages: [['dashboard', 'Overzicht'], ['expenses', 'Uitgaven'], ['bank', 'Bank'], ['reports', 'Rapportages'], ['balans', 'Balans'], ['partners', 'Vennoten'], ['vat', 'Btw-aangifte'], ['tax', 'Belastingen'], ['check', 'Controle']], quick: [['expense', '＋ Uitgave', 'primary'], ['bank-entry', '＋ Mutatie']] },
  marketing: { name: 'Marketing', desc: 'Contentkalender en posts', color: '#9a4a3a', pages: [['mk-overview', 'Overzicht'], ['calendar', 'Kalender'], ['posts', 'Alle posts'], ['instagram', 'Instagram'], ['tiktok', 'TikTok']], quick: [['post', '＋ Post', 'primary']] },
  ideeen: { name: 'Ideeën', desc: 'Ideeënbord en wishlist', color: '#a2802a', pages: [['ideas', 'Ideeënbord'], ['wishlist', 'Wishlist']], quick: [['idea', '＋ Idee', 'primary'], ['wish', '＋ Wens']] },
  taken: { name: 'Taken', desc: 'Wie doet wat, en wanneer', color: '#3c5f8a', pages: [['tasks', 'Takenbord'], ['hours', 'Uren']], quick: [['task', '＋ Taak', 'primary'], ['hours-add', '＋ Uren']] },
  branding: { name: 'Branding', desc: "Kleuren, logo's en vaste teksten", color: '#6b4f8a', pages: [['brand', 'Merkkit']], quick: [] },
  documenten: { name: 'Documenten', desc: 'Bonnen, mail, documenten en OneDrive', color: '#46696a', pages: [['receipts', 'Bonnen'], ['inbox', 'Mail'], ['docs', 'Documenten'], ['onedrive', 'OneDrive']], quick: [['doc', '＋ Document', 'primary']] },
  website: { name: 'Website', desc: 'Webshop, biedingen, aanbiedingen en zoekopdrachten', color: '#2b2924', pages: [['web-shop', 'Webshop'], ['web-bids', 'Biedingen'], ['web-offers', 'Aanbiedingen'], ['web-alerts', 'Zoekopdrachten']], quick: [] },
  instellingen: { name: 'Instellingen', desc: 'Account, team, bedrijf en koppelingen', color: '#5f5a50', pages: [['settings', 'Overzicht'], ['set-team', 'Team & apparaten'], ['set-business', 'Bedrijf & belasting'], ['set-catalog', 'Merken & modellen'], ['set-integrations', 'Koppelingen'], ['set-data', 'Gegevens & app']], quick: [] },
};
// ───────────── Mobiel: bovenbalk met subpagina's, onderbalk met apps ─────────────
const MBAR = ['voorraad', 'financien', 'marketing'];
function mobileTopHtml() {
  const home = route.mod === 'home', m = MODULES[route.mod];
  const title = home ? `<span class="mtop-word">LUMAR</span>` : `<span class="app-ico" style="--c:${m.color}">${icon(route.mod)}</span><b>${m.name}</b>`;
  return `<div class="mtop-row"><button class="mtop-title" data-action="apps-sheet" aria-label="Andere app kiezen">${title}<span class="mtop-caret">▾</span></button>
      <button type="button" class="mtop-search" data-action="cmdk" aria-label="Zoeken"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></button><a class="avatar" data-go="instellingen" aria-label="Instellingen">${esc(store.user.name[0])}</a></div>
    ${!home && pagesOf(route.mod).length > 1 ? `<div class="mtabs" role="tablist">${pagesOf(route.mod).map(([k, label]) => `<a data-page="${k}" class="${route.page === k ? 'on' : ''}" role="tab">${label}</a>`).join('')}</div>` : ''}`;
}
function mobileBarHtml() {
  const other = route.mod !== 'home' && !MBAR.includes(route.mod);
  const btn = (go, ico, label, on) => `<a data-go="${go}" class="${on ? 'on' : ''}"><span>${icon(ico)}</span><small>${label}</small></a>`;
  void other;
  return `<div class="mbar-scroll">${btn('home', 'apps', 'Start', route.mod === 'home')}${Object.keys(MODULES).map(k => btn(k, k, MODULES[k].name, route.mod === k)).join('')}</div>`;
}
function appsSheet() {
  openDialog(`<div class="modal-body sheet-body"><header><div><p class="eyebrow">Apps</p><h2>Waar wil je heen?</h2></div><button class="x" data-close aria-label="Sluiten">×</button></header>
    <div class="sheet-apps">${[['home', { name: 'Start', color: '#8a6a35' }], ...Object.entries(MODULES)].map(([k, m]) => `<a data-go="${k}" class="${route.mod === k ? 'on' : ''}" style="--c:${m.color}"><span class="tile-ico">${icon(k === 'home' ? 'apps' : k)}</span><b>${m.name}</b></a>`).join('')}</div>
    ${route.mod !== 'home' && pagesOf(route.mod).length > 1 ? `<p class="eyebrow" style="margin-top:18px">${MODULES[route.mod].name}</p><div class="sheet-pages">${pagesOf(route.mod).map(([k, l]) => `<a data-go="${route.mod}/${k}" class="${route.page === k ? 'on' : ''}">${l}</a>`).join('')}</div>` : ''}
  </div>`, 'sheet');
}
// Tabellen worden op de telefoon kaarten: elke cel krijgt de kolomnaam als label
function labelTables(root) {
  root.querySelectorAll('table.table').forEach(t => {
    const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
    if (!heads.length) return;
    t.classList.add('stack');
    t.querySelectorAll('tbody tr, tfoot tr').forEach(tr => {
      let i = 0;
      for (const td of tr.children) { td.dataset.label = td.colSpan > 1 ? '' : (heads[i] || ''); i += td.colSpan || 1; }
    });
  });
}

// Pagina's die alleen bestaan voor een officieel bedrijf
const OFFICIAL_PAGES = ['vat', 'tax'];
const pagesOf = mod => MODULES[mod].pages.filter(([k]) => isOfficial(S().settings) || !OFFICIAL_PAGES.includes(k));

const moduleOf = p => Object.keys(MODULES).find(m => MODULES[m].pages.some(([k]) => k === p));

const meHtml = () => `<div class="me" data-go="instellingen" title="Instellingen"><span class="avatar">${esc(store.user.name[0])}</span><div><b>${esc(store.user.name)}</b><small>${store.mode === 'demo' ? 'Demomodus' : 'Verbonden'}</small></div></div>`;
function sidebarHtml() {
  const home = route.mod === 'home', m = MODULES[route.mod];
  return `<a class="wordmark small" data-go="home">LUMAR<span>Watches</span></a>
    <button type="button" class="cmdk-btn" data-action="cmdk"><span>Zoeken of doen…</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl '}K</kbd></button>
    <nav id="nav">
      <a data-go="home" class="app ${home ? 'on' : ''}"><span class="app-ico">${icon('apps')}</span><span>Start</span></a>
      ${Object.entries(MODULES).map(([k, mod]) => {
        const open = route.mod === k;
        return `<a data-go="${k}" class="app ${open ? 'open' : ''}" style="--c:${mod.color}"><span class="app-ico">${icon(k)}</span><span>${mod.name}</span></a>
        ${open ? `<div class="sub">${pagesOf(k).map(([pk, l]) => `<a data-go="${k}/${pk}" class="${pk === route.page ? 'on' : ''}">${l}</a>`).join('')}</div>` : ''}`;
      }).join('')}
    </nav>
    <div class="sidebar-foot">${themeToggle()}${meHtml()}</div>`;
}

// Gegevens van Taken, Ideeën, Marketing en Branding
const items = mod => (S().items || []).filter(i => i.module === mod).map(i => ({ ...i.data, id: i.id, created_at: i.created_at, created_by_name: i.created_by_name }));
const itemById = id => { const i = (S().items || []).find(x => x.id === id); return i ? { ...i.data, id: i.id, created_at: i.created_at, created_by_name: i.created_by_name } : null; };
async function saveItem(module, id, data) {
  if (store.itemsMissing) throw new Error('Voer eerst update-modules.sql uit in Supabase (zie README).');
  if (id) { const cur = S().items.find(x => x.id === id); return store.update('items', id, { data: { ...cur.data, ...data }, updated_at: new Date().toISOString() }); }
  return store.insert('items', { module, data });
}
async function deleteItem(id, label) {
  if (!await confirmDialog(`${label} verwijderen?`, 'Dit kan niet ongedaan worden gemaakt.')) return false;
  await store.remove('items', id); toast('Verwijderd'); return true;
}
const itemsBanner = () => store.itemsMissing ? '<div class="banner">Dit onderdeel heeft een kleine database-update nodig: voer <b>update-modules.sql</b> één keer uit in Supabase → SQL Editor.</div>' : '';
const watchOptions = (cur = '') => [['', '—'], ...S().watches.filter(w => w.status !== 'written_off' || w.id === cur).map(w => [w.id, `${wname(w)}${w.reference ? ' · ' + w.reference : ''} · ${STATUS[w.status]}`])];
const addDays = (d, k) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + k); return x.toISOString().slice(0, 10); };
const avatar = name => `<span class="avatar xs" title="${esc(name)}">${esc((name || '?')[0])}</span>`;
const longDate = () => { const t = new Date().toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return t[0].toUpperCase() + t.slice(1); };

// Taken
const TASK_STATUS = [['todo', 'Te doen'], ['doing', 'Bezig'], ['done', 'Klaar']];
const AREAS = ['Algemeen', 'Inkoop', 'Verkoop', 'Financiën', 'Marketing', 'Branding'];
const PRIO = [['low', 'Laag'], ['normal', 'Normaal'], ['high', 'Hoog']];
const prioRank = t => ({ high: 2, normal: 1, low: 0 })[t.priority] ?? 1;
function dueChip(t) {
  if (!t.due) return '';
  const late = t.status !== 'done' && t.due < today();
  const label = t.due === today() ? 'Vandaag' : t.due === addDays(today(), 1) ? 'Morgen' : fdate(t.due);
  return `<span class="chip ${late ? 'late' : t.due === today() ? 'warn' : ''}">${late ? 'Te laat · ' : ''}${label}</span>`;
}
function taskForm(id, preset = {}) {
  const t = id ? itemById(id) : { status: 'todo', owner: store.user.name, priority: 'normal', area: 'Algemeen', ...preset };
  openForm({
    eyebrow: id ? 'Taak' : 'Nieuwe taak', title: id ? t.title : 'Taak toevoegen',
    fields: [
      { name: 'title', label: 'Taak', required: true, wide: true, value: t.title },
      { name: 'owner', label: 'Wie', type: 'select', options: [...partners(), 'Samen'], value: t.owner },
      { name: 'due', label: 'Deadline', type: 'date', value: t.due },
      { name: 'status', label: 'Status', type: 'select', options: TASK_STATUS, value: t.status },
      { name: 'priority', label: 'Prioriteit', type: 'select', options: PRIO, value: t.priority },
      { name: 'area', label: 'Onderdeel', type: 'select', options: AREAS, value: t.area },
      { name: 'watch_id', label: 'Horloge (optioneel)', type: 'select', options: watchOptions(t.watch_id), value: t.watch_id },
      { name: 'notes', label: 'Toelichting', type: 'textarea', wide: true, value: t.notes },
    ],
    onSubmit: async d => { await saveItem('task', id, { ...d, done_at: d.status === 'done' ? (t.done_at || today()) : null }); toast('Taak opgeslagen'); },
    onDelete: id ? () => deleteItem(id, 'Taak') : null,
  });
}
async function moveTask(id, dir) {
  const t = itemById(id), order = TASK_STATUS.map(x => x[0]);
  const next = order[Math.max(0, Math.min(2, order.indexOf(t.status) + dir))];
  await saveItem('task', id, { status: next, done_at: next === 'done' ? today() : null });
  if (next === 'done') toast('Taak afgerond ✓');
  render();
}

// Ideeën en wishlist
const IDEA_STATUS = [['new', 'Nieuw'], ['working', 'Uitwerken'], ['done', 'Gedaan'], ['rejected', 'Afgewezen']];
const IDEA_CATS = ['Product', 'Marketing', 'Branding', 'Proces', 'Overig'];
const WISH_STATUS = [['searching', 'Zoeken'], ['bought', 'Gekocht'], ['dropped', 'Vervallen']];
function ideaForm(id) {
  const i = id ? itemById(id) : { status: 'new', category: 'Product' };
  openForm({
    eyebrow: id ? 'Idee' : 'Nieuw idee', title: id ? i.title : 'Idee toevoegen',
    fields: [
      { name: 'title', label: 'Idee', required: true, wide: true, value: i.title },
      { name: 'category', label: 'Categorie', type: 'select', options: IDEA_CATS, value: i.category },
      { name: 'status', label: 'Status', type: 'select', options: IDEA_STATUS, value: i.status },
      { name: 'description', label: 'Uitwerking', type: 'textarea', wide: true, value: i.description },
    ],
    onSubmit: async d => { await saveItem('idea', id, d); toast('Idee opgeslagen'); },
    onDelete: id ? () => deleteItem(id, 'Idee') : null,
  });
}
function wishForm(id, preset = {}) {
  const w = id ? itemById(id) : { status: 'searching', priority: 'normal', ...preset };
  let photos = [...(w.photos || [])];
  const preview = () => photos.length ? `<div class="wish-photos">${photos.map((p, i) => `<div class="photo sm" data-photo="${esc(p)}"><button type="button" class="wp-del" data-wpdel="${i}" title="Foto weghalen">×</button></div>`).join('')}</div>` : '<small class="muted">Nog geen foto\'s. Plak een link, dan haalt de app ze op.</small>';
  const f = openForm({
    eyebrow: id ? 'Wishlist' : 'Nieuwe wens', title: id ? `${w.brand} ${w.model}` : 'Horloge op de wishlist',
    intro: id ? '' : 'Plak de link van de advertentie (Vinted, Chrono24, Catawiki, Marktplaats…). De app vult merk, model, prijs en foto\'s dan zelf in.',
    fields: [
      { name: 'link', label: 'Link naar de advertentie', type: 'url', wide: true, value: w.link, placeholder: 'https://www.vinted.nl/items/…' },
      { name: 'fetchrow', type: 'html', wide: true, html: '<div class="wish-fetch"><button type="button" class="btn small" data-wishfetch>↓ Gegevens ophalen uit de link</button><span class="muted small" data-wishstatus></span></div>' },
      { name: 'brand', label: 'Merk', required: true, value: w.brand, list: [...new Set(S().watches.map(x => x.brand))] },
      { name: 'model', label: 'Model', required: true, value: w.model },
      { name: 'reference', label: 'Referentie', value: w.reference },
      { name: 'asking_price', label: 'Vraagprijs in de advertentie (€)', type: 'money', value: w.asking_price },
      { name: 'priority', label: 'Prioriteit', type: 'select', options: PRIO, value: w.priority },
      { name: 'max_price', label: 'Max. inkoopprijs (€)', type: 'money', value: w.max_price },
      { name: 'expected_sale', label: 'Verwachte verkoopprijs (€)', type: 'money', value: w.expected_sale },
      { name: 'status', label: 'Status', type: 'select', options: WISH_STATUS, value: w.status },
      { name: 'photosbox', type: 'html', wide: true, html: `<div class="field wide"><span>Foto's</span><div data-wishphotos>${preview()}</div></div>` },
      { name: 'notes', label: 'Notities', type: 'textarea', wide: true, value: w.notes },
    ],
    onSubmit: async d => {
      const { fetchrow, photosbox, ...rest } = d;
      await saveItem('wish', id, { ...rest, photos, asking_price: rest.asking_price === '' ? null : n(rest.asking_price), max_price: n(d.max_price), expected_sale: n(d.expected_sale) });
      toast('Wishlist bijgewerkt');
    },
    onDelete: id ? () => deleteItem(id, 'Wens') : null,
  });
  const el = f.form.elements, box = $('[data-wishphotos]', f.form), stat = $('[data-wishstatus]', f.form);
  const redraw = () => { box.innerHTML = preview(); loadPhotos(box); };
  loadPhotos(box);
  let busy = false;
  const fetchLink = async () => {
    const url = el.link.value.trim(); if (!url || busy) return;
    busy = true; stat.textContent = 'Advertentie ophalen…'; $('[data-wishfetch]', f.form).disabled = true;
    try {
      const r = await store.invoke('lumar-ai', { action: 'link', url });
      const set = (k, v) => { if (v != null && v !== '' && !String(el[k].value).trim()) el[k].value = v; };
      if (r.brand) { if (!el.brand.value.trim()) el.brand.value = r.brand; } else if (!el.brand.value.trim() && r.title) el.brand.value = r.title.split(/\s+/)[0];
      set('model', r.model || (!r.brand && r.title ? r.title.split(/\s+/).slice(1).join(' ').slice(0, 60) : ''));
      set('reference', r.reference);
      if (r.price) { el.asking_price.value = r.price; set('max_price', r.price); }
      if (r.photos?.length) { photos = r.photos; redraw(); }
      stat.textContent = `✓ Opgehaald van ${r.host}${r.price ? ` · ${euro(r.price)}` : ' · geen prijs gevonden'} · ${r.photos?.length || 0} foto's`;
    } catch (err) { stat.textContent = err.message; }
    finally { busy = false; $('[data-wishfetch]', f.form).disabled = false; }
  };
  f.form.addEventListener('click', e => {
    if (e.target.closest('[data-wishfetch]')) { e.preventDefault(); fetchLink(); }
    const del = e.target.closest('[data-wpdel]'); if (del) { e.preventDefault(); photos.splice(+del.dataset.wpdel, 1); redraw(); }
  });
  // plakken van een link = meteen ophalen (bij een nieuwe wens)
  el.link.addEventListener('paste', () => setTimeout(() => { if (!id || !photos.length) fetchLink(); }, 50));
  if (!id) setTimeout(() => el.link.focus(), 80);
}

// ───────────── Website: webshop, aanbiedingen (verkoop en inruil) en zoekopdrachten ─────────────
const WEB_STATUS = [['received', 'Nieuw'], ['reviewing', 'In beoordeling'], ['offer_sent', 'Bod verstuurd'], ['accepted', 'Akkoord'], ['paid', 'Betaald'], ['declined', 'Afgewezen']];
const webStatus = s => (WEB_STATUS.find(x => x[0] === s) || [s, s])[1];
const webOpen = () => (S().web_submissions || []).filter(x => ['received', 'reviewing', 'offer_sent', 'accepted'].includes(x.status));
const webBanner = () => store.webMissing ? '<div class="banner">De websitetabellen ontbreken nog in de database. Vraag Claude om de websitekoppeling opnieuw te installeren.</div>' : '';
const slugify = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const SLOT_LABEL = { front: 'Voorkant', back: 'Achterkant', side: 'Zijkant met kroon', left: 'Linkerzijde', dial: 'Wijzerplaat', clasp: 'Armband en sluiting', box: 'Doos en papieren', flaw: 'Krasjes of gebreken', v0: 'Controlefoto 1', v1: 'Controlefoto 2' };
const SITE_URL = 'https://lumarbusiness.github.io/lumar-website/';

// Vaste namen voor websitefoto's (met Engelse vertaling); eigen tekst mag ook
const PHOTO_CAPS = [['Voorkant', 'Front'], ['Wijzerplaat', 'Dial'], ['Zijkant met kroon', 'Side with crown'], ['Linkerzijde', 'Left side'], ['Achterkant', 'Caseback'], ['Kast en lugs', 'Case and lugs'], ['Armband', 'Bracelet'], ['Sluiting', 'Clasp'], ['Om de pols', 'On the wrist'], ['Doos en papieren', 'Box and papers'], ['Krasje of gebrek', 'Scratch or flaw'], ['Uurwerk', 'Movement']];
const capEn = nl => PHOTO_CAPS.find(([a]) => a.toLowerCase() === String(nl || '').trim().toLowerCase())?.[1];
function photoManager(root, list) {
  const draw = () => {
    root.innerHTML = `${list.length ? `<ol class="wph-list">${list.map((p, i) => `<li draggable="true" data-i="${i}">
        <span class="wph-n">${i + 1}</span><img src="${esc(p.url)}" alt="">
        <input class="wph-cap" data-cap="${i}" value="${esc(p.nl || '')}" placeholder="${i === 0 ? 'Bijv. Voorkant' : 'Naam van de foto'}" list="dl-photocaps" aria-label="Naam van foto ${i + 1}">
        <span class="wph-btns"><button type="button" class="btn small" data-up="${i}" ${i ? '' : 'disabled'} aria-label="Omhoog">↑</button><button type="button" class="btn small" data-down="${i}" ${i < list.length - 1 ? '' : 'disabled'} aria-label="Omlaag">↓</button><button type="button" class="btn small danger-text" data-rm="${i}" aria-label="Verwijderen">×</button></span>
      </li>`).join('')}</ol>` : '<p class="muted small">Nog geen foto\'s.</p>'}
      <datalist id="dl-photocaps">${PHOTO_CAPS.map(([a]) => `<option value="${a}">`).join('')}</datalist>
      ${list.length < 8 ? `<label class="btn small wph-add">+ Foto's toevoegen<input type="file" accept="image/*" multiple hidden data-addph></label>` : ''}`;
  };
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-up],[data-down],[data-rm]'); if (!b) return;
    e.preventDefault();
    if (b.dataset.rm != null) list.splice(+b.dataset.rm, 1);
    else { const i = +(b.dataset.up ?? b.dataset.down), j = b.dataset.up != null ? i - 1 : i + 1; [list[i], list[j]] = [list[j], list[i]]; }
    draw();
  });
  root.addEventListener('input', e => { const c = e.target.closest('[data-cap]'); if (c) list[+c.dataset.cap].nl = c.value; });
  root.addEventListener('change', e => {
    const f = e.target.closest('[data-addph]'); if (!f) return;
    const room = 8 - list.length, files = [...f.files];
    if (files.length > room) toast(`Maximaal 8 foto's: ${files.length - room} ${files.length - room === 1 ? 'foto is' : "foto's zijn"} niet toegevoegd`, 'bad');
    for (const file of files.slice(0, room)) list.push({ file, url: URL.createObjectURL(file), nl: list.length ? '' : 'Voorkant' });
    draw();
  });
  let from = null;
  root.addEventListener('dragstart', e => { const li = e.target.closest('li[data-i]'); if (li) { from = +li.dataset.i; li.classList.add('dragging'); } });
  root.addEventListener('dragover', e => { if (from != null && e.target.closest('li[data-i]')) e.preventDefault(); });
  root.addEventListener('drop', e => { const li = e.target.closest('li[data-i]'); if (from == null || !li) return; e.preventDefault(); const to = +li.dataset.i; const [m] = list.splice(from, 1); list.splice(to, 0, m); from = null; draw(); });
  root.addEventListener('dragend', () => { from = null; root.querySelectorAll('.dragging').forEach(x => x.classList.remove('dragging')); });
  draw();
}

function webForm(id) {
  const w = watchById(id); if (!w) return;
  const photos = w.web_photos || [], caps = w.web_photo_captions || [];
  const plist = photos.map((path, i) => ({ path, url: webPhotoUrl(path), nl: caps[i]?.nl || '', en: caps[i]?.en || '' }));
  const { dlg: wdlg } = openForm({
    eyebrow: 'Website', title: wname(w),
    intro: `Wat je hier invult komt op de website. Inkoopprijs, verkoper en marge blijven altijd privé.${photos.length ? ` Er staan nu ${photos.length} foto's online.` : ''}${w.status === 'incoming' ? `<br><b>Dit horloge is nog onderweg.</b> Zet je hem online, dan staat hij op de website met het label <b>Binnenkort</b>: bezoekers kunnen interesse tonen, maar nog niet bieden. Zodra je hem op "Op voorraad" zet, wordt hij automatisch gewoon beschikbaar.` : ''}`,
    fields: [
      { name: 'web_published', label: 'Tonen op de website', type: 'checkbox', value: w.web_published, wide: true },
      { name: 'web_reserved', label: 'Gereserveerd (staat online, maar niet te koop)', type: 'checkbox', value: w.web_reserved, wide: true },
      { name: 'web_price', label: 'Prijs op de website (€)', type: 'money', value: w.web_price ?? w.estimated_value, hint: 'Inclusief verzending binnen Nederland.' },
      { name: 'web_size', label: 'Kastdiameter', value: w.web_size, placeholder: 'Bijv. 40 mm' },
      { name: 'web_movement', label: 'Uurwerk', value: w.web_movement, placeholder: 'Bijv. Automatisch, Powermatic 80' },
      ...(w.status === 'incoming'
        ? [{ name: 'vinted_off', type: 'html', html: '<label class="field"><span>Link naar Vinted-advertentie</span><input disabled placeholder="Kan pas zodra het horloge binnen is"></label>' },
           { name: 'chrono_off', type: 'html', html: '<label class="field"><span>Link naar Chrono24-advertentie</span><input disabled placeholder="Kan pas zodra het horloge binnen is"></label>' }]
        : [{ name: 'vinted_url', label: 'Link naar Vinted-advertentie', type: 'url', value: w.vinted_url, placeholder: 'https://www.vinted.nl/items/…' },
           { name: 'chrono_url', label: 'Link naar Chrono24-advertentie', type: 'url', value: w.chrono_url, placeholder: 'https://www.chrono24.nl/…' }]),
      { name: 'web_note', label: 'Staat in onze woorden (NL)', type: 'textarea', wide: true, value: w.web_note },
      { name: 'web_note_en', label: 'Staat in onze woorden (EN)', type: 'textarea', wide: true, value: w.web_note_en, placeholder: 'Wordt automatisch vertaald uit de Nederlandse tekst', hint: 'Wordt automatisch vertaald zodra je de Nederlandse tekst wijzigt. Pas je hier zelf iets aan, dan blijft jouw tekst staan.' },
      { name: 'photoman', type: 'html', wide: true, html: '<span class="wph-label">Foto\'s op de website (max. 8)</span><div class="wph" data-wph></div><small>Sleep of gebruik de pijltjes voor de volgorde: de eerste foto is de hoofdfoto. De naam staat bij de foto op de productpagina (in het Engels wordt hij automatisch vertaald).</small>' },
    ],
    onSubmit: async d => {
      const patch = { web_published: d.web_published, web_reserved: d.web_reserved, web_price: d.web_price === '' ? null : n(d.web_price), web_size: d.web_size, web_movement: d.web_movement, vinted_url: w.status === 'incoming' ? w.vinted_url : d.vinted_url, chrono_url: w.status === 'incoming' ? w.chrono_url : d.chrono_url, web_note: d.web_note, web_note_en: d.web_note_en };
      // Engelse tekst automatisch vertalen: als de Nederlandse tekst is gewijzigd (en de Engelse niet met de hand), of als de Engelse leeg is
      const nl = (d.web_note || '').trim(), enOld = (w.web_note_en || '').trim(), enNew = (d.web_note_en || '').trim();
      const nlChanged = nl !== (w.web_note || '').trim(), enEdited = enNew !== enOld;
      if (nl && !enEdited && (nlChanged || !enNew)) {
        try { toast('Engelse tekst vertalen…'); const r = await store.invoke('lumar-ai', { action: 'translate', text: nl }); if (r?.text) patch.web_note_en = r.text; }
        catch (err) { toast(`Vertalen lukte niet (${err.message}). De Nederlandse tekst wordt dan ook in het Engels getoond.`, 'bad'); if (nlChanged && !enEdited) patch.web_note_en = ''; }
      }
      if (!nl && !enEdited) patch.web_note_en = '';
      if (!w.web_slug) patch.web_slug = `${slugify(`${w.brand} ${w.model}`)}-${String(id).slice(0, 6)}`;
      // Foto's: nieuwe eerst omzetten (HEIC-check), dan uploaden in de gekozen volgorde
      const fresh = plist.filter(p => p.file);
      if (fresh.length) toast(`Foto's voorbereiden…`);
      for (const p of fresh) p.blob = await webPhoto(p.file);
      let up = 0;
      for (const p of plist) if (p.blob) { toast(`Foto's uploaden (${++up}/${fresh.length})…`); p.path = await store.uploadTo('web-photos', p.blob, `w/${id}`); }
      // Engelse namen: vaste namen direct, eigen tekst via vertaling (alleen als die nieuw of gewijzigd is)
      const prevCap = Object.fromEntries(photos.map((path, i) => [path, caps[i] || {}]));
      const todo = plist.filter(p => p.nl.trim() && !capEn(p.nl) && !(prevCap[p.path]?.nl === p.nl && prevCap[p.path]?.en));
      if (todo.length) {
        toast('Fotonamen vertalen…');
        for (const p of todo) { try { const r = await store.invoke('lumar-ai', { action: 'translate', text: p.nl.trim() }); p.en = String(r?.text || '').split('\n')[0].trim(); } catch { /* dan tonen we de Nederlandse naam ook in het Engels */ } }
      }
      const newPaths = plist.map(p => p.path), newCaps = plist.map(p => { const nl = p.nl.trim(); return { nl, en: nl ? (capEn(nl) || (prevCap[p.path]?.nl === p.nl && prevCap[p.path]?.en) || p.en || nl) : '' }; });
      if (JSON.stringify(newPaths) !== JSON.stringify(photos)) patch.web_photos = newPaths;
      if (JSON.stringify(newCaps) !== JSON.stringify(caps.slice(0, photos.length)) || patch.web_photos) patch.web_photo_captions = newCaps;
      const removed = photos.filter(p => !newPaths.includes(p));
      if (removed.length) await store.removeFrom?.('web-photos', removed).catch(() => {});
      if (d.web_published && !newPaths.length) toast('Let op: dit horloge heeft nog geen foto\'s op de website', 'bad');
      await store.update('watches', id, { ...patch, history: hist(w, d.web_published ? (w.web_published ? 'Website bijgewerkt' : 'Online gezet op de website') : (w.web_published ? 'Van de website gehaald' : 'Websitegegevens opgeslagen')) });
      toast(d.web_published ? 'Staat online' : 'Opgeslagen');
    },
  });
  photoManager($('[data-wph]', wdlg), plist);
}

// ───── Mail vanuit de app ─────
// Komt in de wachtrij en wordt via het Gmail-script verstuurd vanaf info.lumarbusiness@gmail.com, in de LUMAR-huisstijl.
const MAIL_FROM = 'info.lumarbusiness@gmail.com';
const MAIL_CFG = { payDays: 3, holdDays: 2, shipTo: 'Terwiel 10, 1906EW Limmen', instagram: 'https://www.instagram.com/lumar.watches/', vinted: 'https://www.vinted.nl/member/287831145' };
const outbox = () => (S().items || []).filter(i => i.module === 'outmail').map(i => ({ ...i.data, id: i.id, created_at: i.created_at }));
const gmailVersion = () => n(S().settings.gmail_script?.v);
const gmailCanSend = () => gmailVersion() >= 2;
const OUT_STATUS = { queued: ['In wachtrij', 'warn'], sending: ['Wordt verstuurd', 'warn'], sent: ['Verstuurd', 'ps-posted'], failed: ['Mislukt', 'late'] };
const webPhotoUrl = p => p ? (/^https?:/.test(p) ? p : `${config.SUPABASE_URL}/storage/v1/object/public/web-photos/${String(p).split('/').map(encodeURIComponent).join('/')}`) : null;
const mailDate = (days, en) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toLocaleDateString(en ? 'en-GB' : 'nl-NL', { day: 'numeric', month: 'long' }); };

// Bouwt de HTML-mail (tabellen + inline stijlen, werkt in Gmail, Apple Mail en Outlook)
function mailHtml(m, text) {
  const e = esc, serif = "Georgia,'Times New Roman',serif", sans = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const gold = m.muted ? '#a89c84' : '#d8b46a', en = m.en;
  const paras = String(text || '').trim().split(/\n\s*\n/).map(p => `<p style="margin:0 0 16px;font:16px/1.6 ${sans};color:#3b372f">${e(p.trim()).replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#8a6a33">$1</a>')}</p>`).join('');
  const row = (html, pad = '0 32px') => `<tr><td style="padding:${pad}">${html}</td></tr>`;
  const hero = `<tr><td style="background:#0c0b09;padding:6px 32px 36px;border-bottom:3px solid ${m.muted ? '#4a463e' : '#d8b46a'}">
    <div style="font:600 11px/1.4 ${sans};letter-spacing:.22em;text-transform:uppercase;color:${gold}">${e(m.eyebrow || '')}</div>
    <div style="font:30px/1.15 ${serif};color:#fbf3df;margin-top:8px">${e(m.title || '')}</div>
    ${m.amount ? `<div style="margin-top:14px"><span style="font:60px/1 ${serif};color:${m.muted ? '#8d846f' : '#d8b46a'}">${e(String(m.amount).replace(/[,.]00$/, ''))}</span>${m.strike ? `<span style="font:18px ${sans};color:#8d846f;text-decoration:line-through;margin-left:12px">${e(m.strike)}</span>` : ''}</div>` : ''}
    ${m.sub ? `<div style="font:13px/1.5 ${sans};color:#a89c84;margin-top:10px">${e(m.sub)}</div>` : ''}</td></tr>`;
  const photo = m.photo ? row(`<img src="${e(m.photo)}" alt="${e(m.title || '')}" width="536" style="display:block;width:100%;max-width:536px;height:auto;border-radius:14px">`, '28px 32px 0') : '';
  const button = m.button ? `<a href="${e(m.button.url)}" style="display:inline-block;background:#14130f;color:#fbf3df;text-decoration:none;font:600 15px ${sans};padding:15px 26px;border-radius:999px">${e(m.button.label)} <span style="color:#d8b46a">&rarr;</span></a>` : '';
  const note = m.note ? `<p style="margin:14px 0 0;font:13.5px/1.5 ${sans};color:#6f685c">${e(m.note)}</p>` : '';
  const table = m.rows?.length ? row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e9e1cf;border-radius:14px;border-collapse:separate">${m.rows.map(([a, b], i) => `<tr><td style="padding:12px 16px;font:14px ${sans};color:#6f685c;${i < m.rows.length - 1 ? 'border-bottom:1px solid #f0eadc;' : ''}">${e(a)}</td><td align="right" style="padding:12px 16px;font:600 14px ${sans};color:#14130f;${i < m.rows.length - 1 ? 'border-bottom:1px solid #f0eadc;' : ''}">${e(b)}</td></tr>`).join('')}</table>`, '24px 32px 0') : '';
  const steps = m.steps ? row(`<div style="font:700 11px ${sans};letter-spacing:.22em;text-transform:uppercase;color:#8a6a33;margin-bottom:12px">${e(m.steps.title)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${m.steps.items.map(([a, b], i) => `<td class="col" valign="top" width="${Math.floor(100 / m.steps.items.length)}%" style="padding:${i ? '0 0 0 6px' : '0 6px 0 0'}"><div style="background:#f5f0e4;border-radius:12px;padding:16px"><div style="font:26px/1 ${serif};color:#b98d45">${i + 1}</div><div style="font:600 14px/1.4 ${sans};color:#14130f;margin-top:8px">${e(a)}</div><div style="font:13px/1.45 ${sans};color:#6f685c;margin-top:4px">${e(b).replace(/\n/g, '<br>')}</div></div></td>`).join('')}</tr></table>`, '26px 32px 0') : '';
  const sig = row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e9e1cf"><tr><td style="padding:22px 0"><div style="font:15px ${sans};color:#14130f">${en ? 'Kind regards,' : 'Groet,'}</div><div style="font:24px ${serif};letter-spacing:.12em;color:#14130f;margin-top:2px">LUMAR</div></td><td align="right" style="padding:22px 0"><div style="font:13px ${sans};color:#b98d45;letter-spacing:.1em">&#9733;&#9733;&#9733;&#9733;&#9733;</div><div style="font:12.5px ${sans};color:#3b372f;margin-top:4px">${en ? '75+ reviews on Vinted' : '75+ reviews op Vinted'}</div></td></tr></table>`, '28px 32px 0');
  const link = (u, t) => `<a href="${u}" style="color:#d8b46a;text-decoration:none;margin-right:18px">${t}</a>`;
  return `<!doctype html><html lang="${en ? 'en' : 'nl'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${e(m.subject || 'LUMAR Watches')}</title>
<style>@media (max-width:620px){.wrap{padding:0!important}.card{border-radius:0!important}.col{display:block!important;width:100%!important;padding:0 0 10px!important}}</style></head>
<body style="margin:0;padding:0;background:#e9e4d8">${m.preheader ? `<div style="display:none;max-height:0;overflow:hidden">${e(m.preheader)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e9e4d8"><tr><td class="wrap" align="center" style="padding:24px 12px">
<table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#fffdf8;border-radius:18px;overflow:hidden">
<tr><td style="background:#0c0b09;padding:24px 32px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td><div style="font:24px/1 ${serif};letter-spacing:.3em;color:#fbf3df">LUMAR</div><div style="font:8.5px/1 ${sans};letter-spacing:.55em;color:#d8b46a;margin-top:6px">WATCHES</div></td>${m.ref ? `<td align="right"><span style="font:11px ${sans};letter-spacing:.08em;color:#a89c84;border:1px solid #3a352b;border-radius:999px;padding:6px 11px">${e(m.ref)}</span></td>` : ''}</tr></table></td></tr>
${hero}${photo}
${row(`${paras}${button}${note}`, '30px 32px 0')}
${table}${steps}${m.after ? row(`<p style="margin:0;font:15px/1.6 ${sans};color:#3b372f">${m.after}</p>`, '22px 32px 0') : ''}${sig}
<tr><td style="background:#0c0b09;padding:22px 32px;margin-top:22px"><div style="font:12.5px ${sans}">${link(SITE_URL, 'Website')}${link(MAIL_CFG.instagram, 'Instagram @lumar.watches')}${link(MAIL_CFG.vinted, 'Vinted')}</div><div style="font:11.5px/1.5 ${sans};color:#8d846f;margin-top:8px">${e(m.why || '')}</div></td></tr>
</table></td></tr></table></body></html>`;
}
// Platte tekst (voor mailprogramma's zonder HTML) uit dezelfde inhoud
const mailText = (m, text) => [String(text || '').trim(), m.button ? `${m.button.label}: ${m.button.url}` : '', (m.rows || []).map(([a, b]) => `${a}: ${b}`).join('\n'), m.steps ? `${m.steps.title}:\n${m.steps.items.map(([a, b], i) => `${i + 1}. ${a} – ${b}`).join('\n')}` : '', m.en ? 'Kind regards,\nLUMAR' : 'Groet,\nLUMAR'].filter(Boolean).join('\n\n');

let outboxTimer = null;
function watchOutbox() {
  if (outboxTimer) return;
  let tries = 0;
  outboxTimer = setInterval(async () => {
    tries++;
    const before = new Set(outbox().filter(m => m.status === 'sent').map(m => m.id));
    await store.reload().catch(() => {});
    const now = outbox(), fresh = now.filter(m => m.status === 'sent' && !before.has(m.id)), failed = now.filter(m => m.status === 'failed' && !m.seen_fail);
    fresh.forEach(m => toast(`Mail verstuurd naar ${m.to}`));
    for (const m of failed) { toast(`Mail naar ${m.to} niet verstuurd: ${m.error || 'onbekende fout'}`, 'bad'); await saveItem('outmail', m.id, { seen_fail: true }).catch(() => {}); }
    render();
    if (!now.some(m => ['queued', 'sending'].includes(m.status)) || tries > 24) { clearInterval(outboxTimer); outboxTimer = null; }
  }, 15000);
}
function previewMail(html) {
  const dlg = openDialog(`<div class="modal-body wide mail-preview"><header><div><div class="eyebrow">Voorbeeld</div><h2>Zo ziet de ontvanger het</h2></div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header><iframe title="Voorbeeld van de mail" sandbox></iframe></div>`, 'detail');
  $('iframe', dlg).srcdoc = html;
}
function composeMail({ to, subject, body, ref = null, title = 'Mail versturen', spec = null, after }) {
  const banner = !gmailCanSend() ? '<div class="banner warn">Het Gmail-script moet nog worden bijgewerkt voordat de app kan mailen: <b>Instellingen → Koppelingen → Gmail → Nieuwe koppelcode</b>. Tot die tijd blijft deze mail in de wachtrij staan.</div>'
    : spec && gmailVersion() < 3 ? '<div class="banner">Deze mail gaat nu nog als gewone tekst de deur uit. Werk het Gmail-script één keer bij (<b>Instellingen → Koppelingen → Gmail → Nieuwe koppelcode</b>) voor de LUMAR-opmaak.</div>' : '';
  const { dlg, form: cform } = openForm({
    eyebrow: 'E-mail', title, submit: '✉ Versturen', intro: banner,
    fields: [
      { name: 'from', type: 'html', wide: true, html: `<div class="mail-from"><span>Van</span><b>LUMAR Watches &lt;${MAIL_FROM}&gt;</b>${spec ? '<button type="button" class="btn small" data-mprev>Voorbeeld bekijken</button>' : ''}</div>` },
      { name: 'to', label: 'Aan', type: 'email', value: to, required: true, wide: true },
      { name: 'subject', label: 'Onderwerp', value: subject, required: true, wide: true },
      { name: 'body', label: spec ? 'Tekst (de opmaak, bedragen en knoppen komen er vanzelf omheen)' : 'Bericht', type: 'textarea', value: body, wide: true, rows: spec ? 8 : 14 },
    ],
    onSubmit: async d => {
      const addr = String(d.to || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) { toast('Vul een geldig e-mailadres in', 'bad'); return false; }
      if (!String(d.body || '').trim()) { toast('Het bericht is leeg', 'bad'); return false; }
      if (/\[[^\]]{2,60}\]/.test(d.body)) { if (!await confirmDialog('Er staat nog een [invulveld] in de mail', 'Er staat nog tekst tussen [vierkante haken] die je waarschijnlijk wilde aanpassen. Toch versturen?', 'Toch versturen')) return false; }
      const m = spec ? { ...spec, subject: d.subject } : null;
      await saveItem('outmail', null, { to: addr, subject: d.subject, body: m ? mailText(m, d.body) : d.body, html: m ? mailHtml(m, d.body) : null, ref, status: 'queued', by: store.user.name });
      toast(gmailCanSend() ? 'Mail staat klaar: binnen een minuut verstuurd vanaf info.lumarbusiness@gmail.com' : 'Mail staat in de wachtrij (Gmail-script nog bijwerken)');
      if (after) await after(d);
      watchOutbox(); render();
    },
  });
  dlg.querySelector('[data-mprev]')?.addEventListener('click', () => previewMail(mailHtml({ ...spec, subject: cform.querySelector('[name=subject]').value }, cform.querySelector('[name=body]').value)));
}
// Mails die bij een referentie horen: wat wij stuurden + reacties die binnenkwamen
function mailThread(ref) {
  if (!ref) return '';
  const outs = outbox().filter(m => m.ref === ref).map(m => ({ id: m.id, date: m.sent_at || m.created_at, dir: 'out', subject: m.subject, who: m.to, status: m.status, error: m.error, html: !!m.html }));
  const ins = items('mail').filter(m => String(m.subject || '').toUpperCase().includes(ref)).map(m => ({ date: m.date, dir: 'in', subject: m.subject, who: mailSender(m.from), snippet: cleanMail(m.snippet, true).slice(0, 160) }));
  const all = [...outs, ...ins].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!all.length) return '';
  return `<h3>Mails</h3><ul class="mail-thread">${all.map(m => `<li class="${m.dir}"><div><b>${m.dir === 'out' ? '↗ Verstuurd' : '↙ Ontvangen'} · ${esc(m.subject || '')}</b><small>${m.dir === 'out' ? 'aan' : 'van'} ${esc(m.who || '')} · ${fdt(m.date)}${m.error ? ` · ${esc(m.error)}` : ''}</small>${m.snippet ? `<p>${esc(m.snippet)}</p>` : ''}${m.html ? `<button type="button" class="link" data-outview="${m.id}">Bekijk mail</button>` : ''}</div>${m.dir === 'out' ? `<span class="chip ${OUT_STATUS[m.status]?.[1] || ''}">${OUT_STATUS[m.status]?.[0] || esc(m.status)}</span>` : ''}</li>`).join('')}</ul>${ins.length ? '' : '<p class="muted small">Reacties op deze mails komen hier vanzelf bij (via Gmail, binnen 15 minuten).</p>'}`;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-outview]'); if (!b) return; const m = outbox().find(x => x.id === b.dataset.outview); if (m?.html) previewMail(m.html); });

// ───── De mails zelf (NL/EN). body = de tekst die je in het mailvenster kunt aanpassen; spec = de opmaak eromheen.
function offerMail(o, kind, amount = o.offer_amount) {
  const en = o.lang === 'en', first = String(o.name || '').split(' ')[0] || (en ? 'there' : ''), trade = o.tradein_watch_id && watchById(o.tradein_watch_id);
  const w = `${o.brand} ${o.model}`.trim(), amt = amount ? euro(amount) : (en ? '[amount]' : '[bedrag]'), status = `${SITE_URL}#status`;
  const why = en ? 'You receive this email because you offered a watch on our website.' : 'Je krijgt deze mail omdat je via onze website een horloge hebt aangeboden.';
  const base = { en, ref: o.ref, title: w, why };
  const hi = en ? `Hi ${first},` : `Hoi ${first},`;
  const T = {
    offer: { subject: en ? `Our offer for your ${w} (${o.ref})` : `Ons bod op je ${w} (${o.ref})`,
      body: `${hi}\n\n${en ? `Thank you for offering your ${o.brand}. We have looked at your photos and current market prices. This is our offer.` : `Bedankt voor het aanbieden van je ${o.brand}. We hebben je foto's bekeken en de huidige marktprijzen erbij gepakt. Dit is ons bod.`}${trade ? `\n\n${en ? `We will deduct this amount from the price of the ${wname(trade)}.` : `Dit bedrag verrekenen we met de prijs van de ${wname(trade)}.`}` : ''}`,
      spec: { ...base, eyebrow: en ? 'Our offer for your watch' : 'Ons bod op je horloge', amount: amt, sub: en ? `No obligation · valid until ${mailDate(7, en)}` : `Vrijblijvend · geldig t/m ${mailDate(7, en)}`, preheader: en ? `We offer ${amt} for your ${w}` : `We bieden ${amt} voor je ${w}`,
        button: { label: en ? 'View and accept your offer' : 'Bekijk en accepteer je bod', url: status }, note: en ? 'Rather discuss it first? Simply reply to this email.' : 'Liever eerst even overleggen? Reageer gewoon op deze mail.',
        rows: [[en ? 'Watch' : 'Horloge', w], [en ? 'Reference' : 'Referentie', o.ref], [en ? 'Our offer' : 'Ons bod', amt], [en ? 'Valid until' : 'Geldig tot', mailDate(7, en)]],
        steps: { title: en ? 'How it works' : 'Zo werkt het', items: en
          ? [['Accept online', 'With one click, or let us know by email.'], ['Ship or pick-up', 'We send you instructions or plan an appointment.'], ['Paid quickly', `After inspection the amount is in your account within ${MAIL_CFG.payDays} working days.`]]
          : [['Accepteer online', 'Met één klik, of laat het ons weten per mail.'], ['Opsturen of ophalen', 'Wij sturen je de instructies of plannen een afspraak.'], ['Snel betaald', `Na controle staat het bedrag binnen ${MAIL_CFG.payDays} werkdagen op je rekening.`]] } } },
    declined: { subject: en ? `Your ${w} (${o.ref})` : `Je ${w} (${o.ref})`,
      body: `${hi}\n\n${en ? `Thank you for offering your ${o.brand}. We had a good look, but unfortunately we won't make an offer this time.\n\nThat says nothing about your watch: it just doesn't fit our collection right now. Good luck with the sale!` : `Bedankt voor het aanbieden van je ${o.brand}. We hebben er goed naar gekeken, maar doen deze keer helaas geen bod.\n\nDat zegt niets over je horloge: het past nu gewoon niet in onze collectie. Veel succes met de verkoop!`}`,
      spec: { ...base, muted: true, eyebrow: en ? 'About your offer' : 'Over je aanbieding', button: { label: en ? 'View our collection' : 'Bekijk onze collectie', url: SITE_URL } } },
    accepted: { subject: en ? `Next steps for your ${w} (${o.ref})` : `Zo gaan we verder met je ${w} (${o.ref})`,
      body: `${hi}\n\n${en ? 'Great that you accept our offer. Below you can see exactly how we proceed.' : 'Fijn dat je akkoord gaat met ons bod. Hieronder staat precies hoe we verdergaan.'}`,
      spec: { ...base, eyebrow: en ? 'Agreed · next steps' : 'Akkoord · zo gaan we verder', amount: amt, sub: en ? 'Thank you for your trust' : 'Bedankt voor je vertrouwen',
        steps: { title: en ? 'Next steps' : 'Volgende stappen', items: en
          ? [['Ship or pick-up', MAIL_CFG.shipTo], ['Inspection', 'We check that the watch matches your photos.'], ['Payment', `${amt} in your account within ${MAIL_CFG.payDays} working days.`]]
          : [['Opsturen of ophalen', MAIL_CFG.shipTo], ['Controle', "We checken of het horloge overeenkomt met je foto's."], ['Betaling', `${amt} binnen ${MAIL_CFG.payDays} werkdagen op je rekening.`]] },
        after: en ? 'Could you send us your <strong>IBAN</strong> and the <strong>account holder name</strong>? Simply reply to this email.' : 'Wil je ons je <strong>IBAN</strong> en de <strong>naam van de rekeninghouder</strong> sturen? Reageer gewoon op deze mail.' } },
    paid: { subject: en ? `Payment for your ${w} (${o.ref})` : `Betaling voor je ${w} (${o.ref})`,
      body: `${hi}\n\n${en ? `We received your ${o.brand} in good order and transferred ${amt} today. Depending on your bank, it will be in your account within 1 to 2 working days.\n\nThank you for the smooth deal. Have another watch lying around? You know where to find us.` : `We hebben je ${o.brand} in goede orde ontvangen en vandaag ${amt} overgemaakt. Afhankelijk van je bank staat het bedrag binnen 1 à 2 werkdagen op je rekening.\n\nBedankt voor de fijne afhandeling. Heb je nog een horloge liggen? Je weet ons te vinden.`}`,
      spec: { ...base, eyebrow: en ? 'Paid' : 'Betaald', amount: amt, sub: en ? 'Transferred today' : 'Vandaag overgemaakt', button: { label: en ? 'Offer another watch' : 'Nog een horloge aanbieden', url: SITE_URL },
        rows: [[en ? 'Watch' : 'Horloge', w], [en ? 'Reference' : 'Referentie', o.ref], [en ? 'Amount' : 'Bedrag', amt], [en ? 'Paid on' : 'Betaald op', mailDate(0, en)]] } },
    free: { subject: en ? `Your ${w} (${o.ref})` : `Je ${w} (${o.ref})`, body: `${hi}\n\n`, spec: { ...base, eyebrow: en ? 'About your offer' : 'Over je aanbieding' } },
  }[kind];
  return { to: o.email, subject: T.subject, body: T.body, ref: o.ref, spec: T.spec };
}
function bidMail(b, kind) {
  const en = b.lang === 'en', first = String(b.name || '').split(' ')[0], w = b.watch_id && watchById(b.watch_id);
  const link = w?.web_slug ? `${SITE_URL}#horloge-${w.web_slug}` : SITE_URL, label = b.watch_label || (w ? wname(w) : '');
  const photo = webPhotoUrl((w?.web_photos || [])[0]);
  const why = en ? 'You receive this email because you made an offer or asked a question on our website.' : 'Je krijgt deze mail omdat je via onze website een bod deed of een vraag stelde.';
  const hi = en ? `Hi ${first},` : `Hoi ${first},`, ask = b.asking_price ? euro(b.asking_price) : null;
  const base = { en, ref: b.ref, title: label, photo, why };
  const T = {
    accepted: { subject: en ? `Your offer on the ${label} is accepted` : `Je bod op de ${label} is geaccepteerd`,
      body: `${hi}\n\n${en ? `Good news: we accept your offer. We will keep the watch aside for you for ${MAIL_CFG.holdDays} working days.\n\nReply to this email and we'll send you the payment details and arrange how you receive it.` : `Goed nieuws: we gaan akkoord met je bod. We houden het horloge ${MAIL_CFG.holdDays} werkdagen voor je apart.\n\nReageer op deze mail, dan sturen we je de betaalgegevens en spreken we af hoe je hem ontvangt.`}`,
      spec: { ...base, eyebrow: en ? 'Your offer is accepted' : 'Je bod is geaccepteerd', amount: euro(b.amount), strike: ask, sub: en ? `Reserved for you for ${MAIL_CFG.holdDays} working days` : `${MAIL_CFG.holdDays} werkdagen voor je gereserveerd`, button: { label: en ? 'View the watch' : 'Bekijk het horloge', url: link } } },
    countered: { subject: en ? `Counter offer for the ${label}` : `Tegenbod voor de ${label}`,
      body: `${hi}\n\n${en ? `Thank you for your offer. We can't go that low, but we're happy to meet you halfway: for ${euro(b.counter_amount || 0)} it's yours.\n\nLet us know if that works for you? You can also follow your offer with reference ${b.ref} on our website.` : `Bedankt voor je bod. Zo laag kunnen we helaas niet, maar we komen je graag tegemoet: voor ${euro(b.counter_amount || 0)} is hij van jou.\n\nLaat je weten of dat iets voor je is? Je kunt je bod ook volgen met referentie ${b.ref} op onze website.`}`,
      spec: { ...base, eyebrow: en ? 'Our counter offer' : 'Ons tegenbod', amount: euro(b.counter_amount || 0), sub: en ? `Your offer: ${euro(b.amount)}${ask ? ` · asking price: ${ask}` : ''}` : `Jouw bod: ${euro(b.amount)}${ask ? ` · vraagprijs: ${ask}` : ''}`, button: { label: en ? 'View your offer' : 'Bekijk je bod', url: `${SITE_URL}#status` } } },
    declined: { subject: en ? `Your offer on the ${label}` : `Je bod op de ${label}`,
      body: `${hi}\n\n${en ? `Thank you for your offer on the ${label}. Unfortunately we can't accept it. Maybe there is something else for you in our collection.` : `Bedankt voor je bod op de ${label}. Helaas kunnen we het bod niet accepteren. Misschien zit er iets anders voor je tussen in onze collectie.`}`,
      spec: { ...base, photo: null, muted: true, eyebrow: en ? 'About your offer' : 'Over je bod', amount: euro(b.amount), sub: ask ? (en ? `Asking price: ${ask}` : `Vraagprijs: ${ask}`) : null, button: { label: en ? 'View the collection' : 'Bekijk de collectie', url: SITE_URL } } },
    interest: { subject: en ? `Your question about the ${label}` : `Je vraag over de ${label}`,
      body: `${hi}\n\n${en ? `Thanks for your interest in the ${label}.` : `Bedankt voor je interesse in de ${label}.`}\n\n`,
      spec: { ...base, eyebrow: en ? 'Your question' : 'Je vraag', button: { label: en ? 'View the watch' : 'Bekijk het horloge', url: link } } },
  }[kind];
  return { to: b.email, subject: `${T.subject} (${b.ref})`, body: T.body, ref: b.ref, spec: T.spec };
}
function alertMail(a, w) {
  const en = a.lang === 'en', link = w?.web_slug ? `${SITE_URL}#horloge-${w.web_slug}` : SITE_URL, name = w ? wname(w) : `${a.brand} ${a.model || ''}`.trim();
  const price = w ? (w.web_price ?? w.estimated_value) : null, want = `${a.brand} ${a.model || ''}`.trim();
  return { to: a.email, ref: null, subject: en ? `Found: ${name}` : `Gevonden: ${name}`,
    body: en ? `Hi,\n\nYou asked us to look out for a ${want}. We just got one in that matches what you were looking for.` : `Hoi,\n\nJe vroeg ons uit te kijken naar een ${want}. We hebben er net een binnen die precies past bij wat je zocht.`,
    spec: { en, title: name, photo: webPhotoUrl((w?.web_photos || [])[0]), eyebrow: en ? 'Found for your search' : 'Gevonden voor je zoekopdracht', amount: price ? euro(price) : null, sub: en ? 'Just in · first come, first served' : 'Net binnen · wie het eerst komt',
      button: { label: en ? 'View the watch' : 'Bekijk het horloge', url: link }, note: en ? 'Interested? Be quick, or reply to this email to reserve it.' : 'Interessant? Wees er snel bij, of reageer op deze mail om hem te reserveren.',
      why: en ? 'You receive this email because you created a search alert on our website. Reply "stop" if you no longer want these alerts.' : 'Je krijgt deze mail omdat je op onze website een zoekopdracht hebt aangemaakt. Antwoord "stop" als je geen meldingen meer wilt.' } };
}

const WEB_FLOW = ['received', 'reviewing', 'offer_sent', 'accepted', 'paid'];
function webStepper(status) {
  const fl = status === 'declined' ? ['received', 'reviewing', 'declined'] : WEB_FLOW, idx = fl.indexOf(status);
  return `<ol class="wstep">${fl.map((k, i) => `<li class="${i < idx ? 'past' : i === idx ? 'now' : ''}${k === 'declined' ? ' decl' : ''}"><button type="button" data-wstep="${k}" title="Status op ${webStatus(k)} zetten"><i></i><span>${k === 'received' ? 'Ontvangen' : webStatus(k)}</span></button></li>`).join('')}</ol>`;
}
async function offerDetail(id) {
  let o = S().web_submissions.find(x => x.id === id); if (!o) return;
  // Geopend door jullie = in beoordeling (zichtbaar voor de verkoper op de statuspagina)
  if (o.status === 'received') { try { await store.update('web_submissions', id, { status: 'reviewing', updated_at: new Date().toISOString() }); o = S().web_submissions.find(x => x.id === id) || { ...o, status: 'reviewing' }; } catch {} }
  const trade = o.tradein_watch_id && watchById(o.tradein_watch_id);
  const row = (l, v) => v === null || v === undefined || v === '' ? '' : `<div class="kv"><span>${l}</span><b>${v}</b></div>`;
  const next = {
    reviewing: '<button type="button" class="btn primary" data-wmail="offer">✉ Bod mailen</button><button type="button" class="btn" data-wmail="declined">✉ Geen bod (afwijzen)</button>',
    offer_sent: '<button type="button" class="btn" data-wmail="offer">✉ Bod opnieuw mailen</button>',
    accepted: '<button type="button" class="btn" data-wmail="accepted">✉ Vervolgstappen mailen</button><button type="button" class="btn primary" data-wbuy>Gekocht → inkoop</button>',
    paid: '<button type="button" class="btn" data-wmail="paid">✉ Betaling bevestigen</button>',
  }[o.status] || '';
  const hint = {
    reviewing: 'Vul je bod in en klik op <b>Bod mailen</b>. De status gaat dan vanzelf naar <b>Bod verstuurd</b>.',
    offer_sent: 'De verkoper kan het bod nu op de website accepteren of afwijzen, of op de mail reageren. Je ziet het hier vanzelf.',
    accepted: o.seller_replied_at ? `De verkoper heeft het bod op ${fdt(o.seller_replied_at)} via de website geaccepteerd.` : 'De verkoper is akkoord. Mail de vervolgstappen en zet hem op <b>Gekocht</b> zodra het horloge binnen is.',
    declined: o.seller_replied_at ? `De verkoper heeft het bod op ${fdt(o.seller_replied_at)} via de website afgewezen.` : '',
    paid: 'Afgerond.',
  }[o.status] || '';
  const dlg = openDialog(`<form class="modal-body wide" novalidate>
    <header><div><div class="eyebrow">${esc(o.ref)} · ${o.kind === 'tradein' ? 'Inruil' : 'Aanbieding'} · ${fdate(String(o.created_at).slice(0, 10))}</div><h2>${esc(o.brand)} ${esc(o.model)}</h2></div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header>
    <div class="wstep-wrap">${webStepper(o.status)}</div>
    ${hint ? `<p class="muted wstep-hint">${hint}</p>` : ''}
    ${o.seller_reply ? `<div class="banner"><b>Reactie verkoper:</b> ${esc(o.seller_reply)}</div>` : ''}
    <div class="web-photos">${(o.photo_paths || []).map(p => { const k = (p.split('/').pop() || '').split('.')[0]; return `<a class="web-ph" data-wphoto="${esc(p)}" target="_blank" rel="noopener"><span>${esc(SLOT_LABEL[k] || k)}</span></a>`; }).join('')}</div>
    ${o.verify_times ? `<p class="muted">Controleer op de controlefoto's of de wijzers op <b>${esc(o.verify_times)}</b> staan.</p>` : ''}
    <div class="detail-grid">
      <div>
        <h3>Horloge</h3>${row('Referentie', esc(o.reference))}${row('Aankoopjaar', esc(o.year))}${row('Staat', esc(o.condition))}${row('Meegeleverd', esc((o.included || []).join(', ')))}${row('Vraagprijs', o.asking_price ? euro(o.asking_price) : '')}${o.notes ? `<p class="notes">${esc(o.notes)}</p>` : ''}
        ${trade ? `<h3>Inruil voor</h3>${row('Horloge', `<button type="button" class="link" data-action="watch" data-id="${trade.id}">${esc(wname(trade))}</button>`)}${row('Webprijs', euro(trade.web_price ?? trade.estimated_value))}` : ''}
        ${mailThread(o.ref)}
      </div>
      <div>
        <h3>Verkoper</h3>${row('Naam', esc(o.name))}${row('E-mail', `<button type="button" class="link" data-wmail="free">${esc(o.email)}</button>`)}${row('Telefoon', o.phone ? `<a class="link" href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : '')}${row('Woonplaats', esc(o.city))}${row('Taal', o.lang === 'en' ? 'Engels' : 'Nederlands')}
        <h3>Ons bod</h3>
        <div class="grid">
          ${fieldHtml({ name: 'status', label: 'Status', type: 'select', options: WEB_STATUS, value: o.status })}
          ${fieldHtml({ name: 'offer_amount', label: 'Bod (€)', type: 'money', value: o.offer_amount })}
          ${fieldHtml({ name: 'offer_note', label: 'Toelichting voor de verkoper (zichtbaar bij status opvragen)', type: 'textarea', wide: true, value: o.offer_note })}
        </div>
      </div>
    </div>
    <footer class="actions"><button type="button" class="btn ghost danger-text left" data-wdel>Verwijderen</button>${next}<button class="btn ${next.includes('primary') ? '' : 'primary'}" type="submit">Opslaan</button></footer>
  </form>`, 'detail');
  dlg.querySelectorAll('[data-wphoto]').forEach(async a => { const u = await store.signedFrom('web-uploads', a.dataset.wphoto).catch(() => null); if (u) { a.href = u; a.style.backgroundImage = `url("${u}")`; a.classList.add('has-photo'); } });
  const form = $('form', dlg), stSel = form.querySelector('[name=status]');
  const setStep = k => { stSel.value = k; $('.wstep-wrap', dlg).innerHTML = webStepper(k); };
  dlg.addEventListener('click', e => { const b = e.target.closest('[data-wstep]'); if (b) setStep(b.dataset.wstep); });
  stSel.addEventListener('change', () => setStep(stSel.value));
  const save = async (patch = {}) => { const d = formValues(form); await store.update('web_submissions', id, { status: d.status, offer_amount: d.offer_amount === '' ? null : n(d.offer_amount), offer_note: d.offer_note, updated_at: new Date().toISOString(), ...patch }); };
  form.addEventListener('submit', async e => {
    e.preventDefault();
    try { await save(); toast('Aanbieding bijgewerkt'); dlg.close(); render(); } catch (err) { toast(err.message, 'bad'); }
  });
  dlg.querySelectorAll('[data-wmail]').forEach(b => b.addEventListener('click', () => {
    const kind = b.dataset.wmail, d = formValues(form), amount = d.offer_amount === '' ? null : n(d.offer_amount);
    if (kind === 'offer' && !amount) { toast('Vul eerst je bod in', 'bad'); form.querySelector('[name=offer_amount]').focus(); return; }
    const toStatus = { offer: 'offer_sent', declined: 'declined' }[kind];
    dlg.close();
    composeMail({ ...offerMail(o, kind, amount), title: { offer: 'Bod mailen', declined: 'Afwijzing mailen', accepted: 'Vervolgstappen mailen', paid: 'Betaling bevestigen', free: `Mail aan ${o.name}` }[kind],
      after: async () => { try { await store.update('web_submissions', id, { offer_amount: amount, offer_note: d.offer_note, ...(toStatus ? { status: toStatus } : { status: d.status }), updated_at: new Date().toISOString() }); } catch (err) { toast(err.message, 'bad'); } } });
  }));
  $('[data-wdel]', dlg).addEventListener('click', async () => {
    if (!await confirmDialog('Aanbieding verwijderen?', 'De gegevens en foto\'s van deze verkoper worden verwijderd. Dit kan niet ongedaan worden gemaakt.')) return;
    await store.removeFrom?.('web-uploads', o.photo_paths || []).catch(() => {});
    await store.remove('web_submissions', id); toast('Verwijderd'); dlg.close(); render();
  });
  $('[data-wbuy]', dlg)?.addEventListener('click', () => { const d = formValues(form); dlg.close(); purchaseForm({ prefill: { brand: o.brand, model: o.model, reference: o.reference, purchase_price: d.offer_amount || o.offer_amount, seller: o.name, purchase_platform: 'Website' }, after: () => store.update('web_submissions', id, { status: 'paid', updated_at: new Date().toISOString() }) }); });
}

const BID_STATUS = [['received', 'Nieuw'], ['accepted', 'Geaccepteerd'], ['countered', 'Tegenbod'], ['declined', 'Afgewezen'], ['sold', 'Verkocht'], ['expired', 'Verlopen']];
const bidStatus = s => (BID_STATUS.find(x => x[0] === s) || [s, s])[1];
function bidDetail(id) {
  const b = S().web_bids.find(x => x.id === id); if (!b) return;
  const w = b.watch_id && watchById(b.watch_id);
  const pct = b.asking_price && b.amount ? Math.round(b.amount / b.asking_price * 100) : null;
  const margin = w && b.amount ? n(b.amount) - n(w.total_cost || w.purchase_price) : null;
  const others = S().web_bids.filter(x => x.watch_id && x.watch_id === b.watch_id && x.id !== b.id && x.status === 'received' && x.kind !== 'interest' && b.kind !== 'interest');
  const isI = b.kind === 'interest';
  const dlg = openDialog(`<form class="modal-body wide" novalidate>
    <header><div><div class="eyebrow">${esc(b.ref)} · ${isI ? 'Interesse' : 'Bod'} · ${fdate(String(b.created_at).slice(0, 10))}</div><h2>${esc(b.watch_label)}</h2><div><span class="chip ws-${b.status === 'received' ? 'received' : b.status === 'accepted' ? 'accepted' : b.status === 'countered' ? 'offer_sent' : 'declined'}">${bidStatus(b.status)}</span></div></div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header>
    ${isI ? `<div class="bid-sum"><div><span>Vraagprijs</span><b>${b.asking_price ? euro(b.asking_price) : '—'}</b></div><div><span>Wil</span><b style="font-size:17px">Contact over dit horloge</b><small>Mail of bel binnen 24 uur</small></div></div>` : `<div class="bid-sum">
      <div><span>Bod</span><b>${euro(b.amount)}</b>${pct ? `<small>${pct}% van de vraagprijs</small>` : ''}</div>
      <div><span>Vraagprijs</span><b>${b.asking_price ? euro(b.asking_price) : '—'}</b></div>
      ${margin !== null ? `<div><span>Winst bij dit bod</span><b class="${margin < 0 ? 'neg' : ''}">${euro(margin)}</b><small>na inkoop en kosten</small></div>` : ''}
    </div>`}
    ${others.length ? `<div class="banner">Er ${others.length === 1 ? 'ligt nog 1 ander open bod' : `liggen nog ${others.length} andere open biedingen`} op dit horloge, hoogste ${euro(Math.max(...others.map(o => n(o.amount))))}.</div>` : ''}
    <div class="detail-grid">
      <div><h3>${isI ? 'Contact' : 'Bieder'}</h3>
        <div class="kv"><span>Naam</span><b>${esc(b.name)}</b></div><div class="kv"><span>E-mail</span><b><button type="button" class="link" data-bmail="interest">${esc(b.email)}</button></b></div>${b.phone ? `<div class="kv"><span>Telefoon</span><b>${esc(b.phone)}</b></div>` : ''}<div class="kv"><span>Taal</span><b>${b.lang === 'en' ? 'Engels' : 'Nederlands'}</b></div>
        ${b.message ? `<p class="notes">${esc(b.message)}</p>` : ''}
        ${w ? `<p><button type="button" class="link" data-action="watch" data-id="${w.id}">Horloge openen</button></p>` : ''}
        ${mailThread(b.ref)}
      </div>
      <div><h3>Ons antwoord</h3><div class="grid">
        ${fieldHtml({ name: 'status', label: 'Status', type: 'select', options: BID_STATUS, value: b.status })}
        ${isI ? '' : fieldHtml({ name: 'counter_amount', label: 'Tegenbod (€)', type: 'money', value: b.counter_amount, hint: 'Alleen invullen bij een tegenbod.' })}
        ${fieldHtml({ name: 'reply_note', label: 'Toelichting voor de bieder (zichtbaar bij status opvragen)', type: 'textarea', wide: true, value: b.reply_note })}
        ${w ? fieldHtml({ name: 'reserve', label: 'Horloge op de website op "Gereserveerd" zetten', type: 'checkbox', wide: true, value: !!w.web_reserved }) : ''}
      </div></div>
    </div>
    <footer class="actions"><button type="button" class="btn ghost danger-text left" data-bdel>Verwijderen</button>
      ${isI ? `<button type="button" class="btn" data-bmail="interest">✉ Mail beantwoorden</button>${b.phone ? `<a class="btn" href="tel:${esc(b.phone)}">☎ Bellen</a>` : ''}` : `<button type="button" class="btn" data-bmail="accepted">✉ Akkoord</button><button type="button" class="btn" data-bmail="countered">✉ Tegenbod</button><button type="button" class="btn" data-bmail="declined">✉ Afwijzen</button>`}
      <button class="btn primary" type="submit">Opslaan</button></footer>
  </form>`, 'detail');
  const form = $('form', dlg);
  const st = form.querySelector('[name=status]'), rs = form.querySelector('[name=reserve]');
  st.addEventListener('change', () => { if (rs && st.value === 'accepted') rs.checked = true; });
  form.addEventListener('submit', async e => {
    e.preventDefault(); const d = formValues(form);
    try {
      await store.update('web_bids', id, { status: d.status, counter_amount: d.counter_amount ? n(d.counter_amount) : null, reply_note: d.reply_note, updated_at: new Date().toISOString() });
      if (w && 'reserve' in d && !!d.reserve !== !!w.web_reserved) await store.update('watches', w.id, { web_reserved: !!d.reserve, history: hist(w, d.reserve ? `Gereserveerd na bod ${b.ref}` : 'Reservering op website opgeheven') });
      toast('Bod bijgewerkt'); dlg.close(); render();
    } catch (err) { toast(err.message, 'bad'); }
  });
  dlg.querySelectorAll('[data-bmail]').forEach(btn => btn.addEventListener('click', () => {
    const kind = btn.dataset.bmail, d = formValues(form), counter = d.counter_amount ? n(d.counter_amount) : null;
    if (kind === 'countered' && !counter) { toast('Vul eerst je tegenbod in', 'bad'); form.querySelector('[name=counter_amount]')?.focus(); return; }
    dlg.close();
    composeMail({ ...bidMail({ ...b, counter_amount: counter }, kind), title: { accepted: 'Bod accepteren', countered: 'Tegenbod mailen', declined: 'Bod afwijzen', interest: `Mail aan ${b.name}` }[kind],
      after: async () => {
        if (kind === 'interest') return;
        try {
          await store.update('web_bids', id, { status: kind, counter_amount: counter, reply_note: d.reply_note, updated_at: new Date().toISOString() });
          const reserve = kind === 'accepted' ? true : d.reserve;
          if (w && reserve !== undefined && !!reserve !== !!w.web_reserved) await store.update('watches', w.id, { web_reserved: !!reserve, history: hist(w, reserve ? `Gereserveerd na bod ${b.ref}` : 'Reservering op website opgeheven') });
        } catch (err) { toast(err.message, 'bad'); }
      } });
  }));
  $('[data-bdel]', dlg).addEventListener('click', async () => {
    if (!await confirmDialog(isI ? 'Aanvraag verwijderen?' : 'Bod verwijderen?', 'Dit bod en de gegevens van de bieder worden verwijderd. Dit kan niet ongedaan worden gemaakt.')) return;
    await store.remove('web_bids', id); toast('Verwijderd'); dlg.close(); render();
  });
}

const alertMatches = a => S().watches.filter(w => ['in_stock', 'incoming'].includes(w.status) && String(w.brand).toLowerCase() === String(a.brand).toLowerCase()
  && (!a.model || `${w.model} ${w.reference || ''}`.toLowerCase().includes(String(a.model).toLowerCase().split(' ')[0]))
  && (!a.max_price || n(w.web_price ?? w.estimated_value) <= n(a.max_price) * 1.1));
// Marketing
const POST_STATUS = [['idea', 'Idee'], ['prep', 'In voorbereiding'], ['planned', 'Ingepland'], ['posted', 'Gepost']];
const CHANNELS = ['Instagram', 'TikTok', 'Facebook', 'Vinted', 'Marktplaats', 'Chrono24', 'Website', 'Overig'];
const postLabel = s => (POST_STATUS.find(x => x[0] === s) || [s, s])[1];
function postForm(id, preset = {}) {
  const p = id ? itemById(id) : { status: 'idea', channel: 'Instagram', owner: store.user.name, ...preset };
  openForm({
    eyebrow: id ? 'Post' : 'Nieuwe post', title: id ? p.title : 'Post plannen',
    fields: [
      { name: 'title', label: 'Onderwerp', required: true, wide: true, value: p.title, placeholder: 'bv. Wrist shot Omega Seamaster' },
      { name: 'channel', label: 'Kanaal', type: 'select', options: CHANNELS, value: p.channel },
      { name: 'status', label: 'Status', type: 'select', options: POST_STATUS, value: p.status },
      { name: 'date', label: 'Datum', type: 'date', value: p.date },
      { name: 'time', label: 'Tijd', type: 'time', value: p.time },
      { name: 'owner', label: 'Wie', type: 'select', options: [...partners(), 'Samen'], value: p.owner },
      { name: 'watch_id', label: 'Horloge', type: 'select', options: watchOptions(p.watch_id), value: p.watch_id },
      { name: 'caption', label: 'Tekst / caption', type: 'textarea', wide: true, value: p.caption },
      { name: 'media', label: "Foto's / video", type: 'file', multiple: true, wide: true, accept: 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime',
        hint: (p.media?.length ? `Nu ${p.media.length} ${p.media.length === 1 ? 'bestand' : 'bestanden'}. Kies nieuwe om ze te vervangen. ` : '') + "Tot 10 foto's (carrousel) of 1 video, max. 50 MB per bestand." },
      { name: 'publish_ig', label: 'Nu plaatsen op Instagram', type: 'checkbox', wide: true, value: preset.publish_ig, show: d => d.channel === 'Instagram' && integ?.instagram?.connected && !p.ig_id },
      { name: 'send_tt', label: 'Als concept naar TikTok sturen (daarna afmaken en plaatsen in de TikTok-app)', type: 'checkbox', wide: true, value: preset.send_tt, show: d => d.channel === 'TikTok' && integ?.tiktok?.connected },
      { type: 'html', name: 'linked', wide: true, html: p.ig_id || p.tt_id ? `<div class="banner">${p.ig_id ? 'Geplaatst op Instagram' : 'Gekoppeld aan TikTok'}${p.url ? ` · <a class="link" href="${esc(p.url)}" target="_blank" rel="noopener">bekijk post ↗</a>` : ''}. Cijfers worden automatisch bijgewerkt onder Statistieken.</div>` : '' },
      { type: 'section', label: 'Resultaat (na plaatsen)', name: 'stats-head', show: d => d.status === 'posted' },
      { name: 'url', label: 'Link naar de post', type: 'url', wide: true, value: p.url, placeholder: 'https://', show: d => d.status === 'posted' },
      { name: 'views', label: 'Weergaven', type: 'number', value: p.views, show: d => d.status === 'posted' },
      { name: 'likes', label: 'Likes', type: 'number', value: p.likes, show: d => d.status === 'posted' },
      { name: 'comments', label: 'Reacties', type: 'number', value: p.comments, show: d => d.status === 'posted' },
      { name: 'saves', label: 'Bewaard / gedeeld', type: 'number', value: p.saves, show: d => d.status === 'posted' },
    ],
    onSubmit: async d => {
      const data = { ...d }; delete data.media; delete data.publish_ig; delete data.send_tt;
      const files = d.media || [];
      if (files.length) {
        const vids = files.filter(f => f.type.startsWith('video/'));
        if (files.length > 10) { toast("Maximaal 10 bestanden", 'bad'); return false; }
        if (vids.length && files.length > 1 && d.channel === 'TikTok') { toast('Voor TikTok: kies één video', 'bad'); return false; }
        if (files.some(f => f.size > 50 * 1024 * 1024)) { toast('Een bestand is groter dan 50 MB', 'bad'); return false; }
        toast('Bestanden uploaden…');
        data.media = [];
        for (const f of files) data.media.push(f.type.startsWith('image/') ? await store.upload(await compressImage(f, 1440), 'posts') : await store.upload(f, 'posts'));
      }
      const media = data.media || p.media || [];
      const row = await saveItem('post', id, data); const pid = id || row.id;
      if (d.publish_ig) {
        if (!media.length) { toast('Post opgeslagen, maar zonder foto of video kan hij niet op Instagram', 'bad'); return; }
        toast('Plaatsen op Instagram… (bij video kan dit een minuut duren)');
        let r = await store.invoke('lumar-social', { action: 'ig-publish', paths: media, caption: d.caption || '' });
        for (let i = 0; r.pending && r.creation_id && i < 6; i++) { await new Promise(res => setTimeout(res, 10000)); r = await store.invoke('lumar-social', { action: 'ig-finish', creation_id: r.creation_id }); }
        if (r.pending) { toast('Instagram is de video nog aan het verwerken. Probeer het zo nog een keer.', 'bad'); return; }
        await saveItem('post', pid, { ig_id: r.id, url: r.permalink || data.url || '', status: 'posted', date: d.date || today() });
        toast('Geplaatst op Instagram');
      } else if (d.send_tt) {
        const vid = media.find(m => /\.(mp4|mov|m4v)$/i.test(m));
        if (!vid) { toast('Post opgeslagen, maar voor TikTok is een video nodig', 'bad'); return; }
        toast('Video naar TikTok sturen…');
        const r = await store.invoke('lumar-social', { action: 'tt-draft', path: vid });
        await saveItem('post', pid, { tt_publish_id: r.publish_id, status: d.status === 'posted' ? 'posted' : 'planned' });
        toast('Staat klaar in TikTok: open de app, kijk bij je meldingen/inbox en plaats hem daar');
      } else toast('Post opgeslagen');
    },
    onDelete: id ? () => deleteItem(id, 'Post') : null,
  });
}

// Branding
const BRAND_KINDS = { color: 'Kleur', font: 'Lettertype', asset: 'Bestand', text: 'Tekst' };
function brandForm(kind, id) {
  const b = id ? itemById(id) : { kind, hex: '#b08d4f' };
  const fields = {
    color: [{ name: 'name', label: 'Naam', required: true, value: b.name, placeholder: 'bv. LUMAR goud' }, { name: 'hex', label: 'Kleur', type: 'color', value: b.hex }, { name: 'usage', label: 'Gebruik', wide: true, value: b.usage, placeholder: 'bv. accenten, knoppen' }],
    font: [{ name: 'name', label: 'Lettertype', required: true, value: b.name }, { name: 'usage', label: 'Gebruik', value: b.usage, placeholder: 'bv. koppen' }, { name: 'link', label: 'Link', type: 'url', wide: true, value: b.link }, { name: 'notes', label: 'Notities', type: 'textarea', wide: true, value: b.notes }],
    asset: [{ name: 'name', label: 'Naam', required: true, value: b.name, placeholder: 'bv. Logo zwart' }, { name: 'file', label: id ? 'Nieuw bestand (optioneel)' : 'Bestand', type: 'file', accept: 'image/*,application/pdf' }, { name: 'notes', label: 'Notities', type: 'textarea', wide: true, value: b.notes }],
    text: [{ name: 'name', label: 'Titel', required: true, value: b.name, placeholder: 'bv. Instagram-bio' }, { name: 'text', label: 'Tekst', type: 'textarea', wide: true, required: true, value: b.text }],
  }[kind];
  openForm({
    eyebrow: 'Merkkit', title: id ? b.name : `${BRAND_KINDS[kind]} toevoegen`, fields,
    onSubmit: async d => {
      const data = { ...d, kind }; delete data.file;
      if (kind === 'asset') {
        if (!d.file && !id) { toast('Kies een bestand', 'bad'); return false; }
        if (d.file) { data.path = await store.upload(d.file, 'brand'); data.mime = d.file.type; data.filename = d.file.name; }
      }
      await saveItem('brand', id, data); toast('Opgeslagen');
    },
    onDelete: id ? () => deleteItem(id, BRAND_KINDS[kind]) : null,
  });
}

const tabsHtml = (key, opts) => `<div class="tabs">${opts.map(([v, l, c]) => `<button class="${ui[key] === v ? 'on' : ''}" data-action="set-ui" data-key="${key}" data-value="${v}">${l}${c !== undefined ? ` <small>${c}</small>` : ''}</button>`).join('')}</div>`;

function launcher() {
  const st = S(), y = periodRange('year'), c = calc(st, y), all = calc(st), me = store.user.name;
  const tasks = items('task'), open = tasks.filter(t => t.status !== 'done');
  const mine = open.filter(t => t.owner === me || t.owner === 'Samen').sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || prioRank(b) - prioRank(a));
  const late = open.filter(t => t.due && t.due < today()).length;
  const week = addDays(today(), 7);
  const upcoming = items('post').filter(p => p.status !== 'posted' && p.date && p.date >= today() && p.date <= week).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  const ideas = items('idea').filter(i => ['new', 'working'].includes(i.status)), wishes = items('wish').filter(w => w.status === 'searching');
  const brand = items('brand'), acts = actionItems(st);
  const stat = {
    voorraad: `${all.stockCount} actief · ${st.watches.filter(w => w.status === 'incoming').length} onderweg`,
    financien: `Resultaat ${y.label}: ${euro(c.result)}`,
    marketing: `${upcoming.length} ${upcoming.length === 1 ? 'post' : 'posts'} deze week`,
    ideeen: `${ideas.length} ideeën · ${wishes.length} op wishlist`,
    taken: `${open.length} open · ${mine.length} voor jou`,
    branding: (c => `${brand.filter(b => b.kind === 'color').length} kleuren · ${c} ${c === 1 ? 'bestand' : 'bestanden'}`)(brand.filter(b => b.kind === 'asset').length),
    documenten: `${items('doc').length} ${items('doc').length === 1 ? 'document' : 'documenten'} · ${missingReceipts(st).length} ${missingReceipts(st).length === 1 ? 'bon ontbreekt' : 'bonnen ontbreken'}`,
    website: `${S().watches.filter(w => w.web_published && w.status !== 'sold').length} online · ${(S().web_bids || []).filter(b => b.status === 'received').length} nieuwe biedingen · ${webOpen().length} ${webOpen().length === 1 ? 'aanbieding' : 'aanbiedingen'} open`,
    instellingen: `Ingelogd als ${me}`,
  };
  const rc = fullCheck(st);
  const badge = { financien: rc.ok ? pendingPayments(st).length : '!', taken: late, documenten: missingReceipts(st).length, website: (st.web_submissions || []).filter(x => ['received', 'accepted'].includes(x.status)).length + (st.web_bids || []).filter(x => x.status === 'received').length };
  const h = new Date().getHours(), greet = h < 6 ? 'Goedenacht' : h < 12 ? 'Goedemorgen' : h < 18 ? 'Goedemiddag' : 'Goedenavond';
  return `<div class="launch">
    <div class="launch-hello"><h1>${greet}, ${esc(me)}</h1><p class="muted">${longDate()}</p></div>
    <div class="kpis">
      ${kpi('voorraad', 'Voorraad', all.stockCount, `${euro(all.stock)} ingekocht`, () => sList(st.watches.filter(w => ACTIVE.includes(w.status)).sort((a, b) => n(b.total_cost) - n(a.total_cost)).map(w => sWatch(w, euro(w.total_cost), STATUS[w.status] || w.status)), 'Geen horloges op voorraad.'))}
      ${kpi('financien', `Resultaat ${y.label}`, `<span class="${c.result < 0 ? 'bad' : ''}">${euro(c.result)}</span>`, `${c.soldCount} verkocht`, () => resultLines(c, st.settings))}
      ${kpi('financien/bank', 'Bank', euro(bankBalance(st)), `${pendingPayments(st).length} openstaand`, () => { const pend = pendingPayments(st), recv = pend.filter(p => p.direction === 'in').reduce((a, p) => a + p.amount, 0), pay = pend.filter(p => p.direction === 'out').reduce((a, p) => a + p.amount, 0); return bankInfo(st, bankBalance(st), recv, pay) + sHead('Openstaand') + pendInfo(pend); })}
      ${kpi('taken', 'Taken', mine.length, late ? `<span class="bad">${late} te laat</span>` : 'voor jou', () => sList(mine.map(t => sItem(esc(t.title), `${esc(t.area || '')}${t.due ? ` · ${fdate(t.due)}` : ''}`, dueChip(t), `data-action="edit-task" data-id="${t.id}"`)), 'Geen open taken voor jou.'))}
    </div>
    ${itemsBanner()}
    <div class="tiles">${Object.entries(MODULES).map(([k, m]) => `<a class="tile" data-go="${k}" style="--c:${m.color}">
      <span class="tile-ico">${icon(k)}</span>${badge[k] ? `<span class="tile-badge ${k === 'taken' || badge[k] === '!' ? 'bad' : ''}">${badge[k]}</span>` : ''}
      <h2>${m.name}</h2><p>${m.desc}</p><small>${stat[k]}</small></a>`).join('')}</div>
    <section class="cols">
      <div class="card"><div class="card-head"><h2>Jouw taken</h2><a data-go="taken">Takenbord ›</a></div>
        ${mine.length ? `<ul class="list">${mine.slice(0, 6).map(t => `<li data-action="edit-task" data-id="${t.id}"><div><b>${esc(t.title)}</b><small>${esc(t.area || '')}${t.owner === 'Samen' ? ' · samen' : ''}</small></div>${dueChip(t)}</li>`).join('')}</ul>` : empty('Geen open taken voor jou.', '<button class="btn small" data-action="task">＋ Taak</button>')}</div>
      <div class="card"><div class="card-head"><h2>Posts deze week</h2><a data-go="marketing/calendar">Kalender ›</a></div>
        ${upcoming.length ? `<ul class="list">${upcoming.slice(0, 6).map(p => `<li data-action="edit-post" data-id="${p.id}"><div><b>${esc(p.title)}</b><small>${esc(p.channel)} · ${fdate(p.date)}${p.time ? ' ' + p.time : ''}</small></div><span class="chip ps-${p.status}">${postLabel(p.status)}</span></li>`).join('')}</ul>` : empty('Niets gepland deze week.', '<button class="btn small" data-action="post">＋ Post</button>')}</div>
      <div class="card"><div class="card-head"><h2>Actie nodig</h2><a data-go="financien/bank">Bank ›</a></div>
        ${acts.length ? `<ul class="list">${acts.slice(0, 6).map(a => `<li ${a.watchId ? `data-action="watch" data-id="${a.watchId}"` : a.kind === 'receipt' ? `data-action="receipt-add" data-table="${a.table}" data-id="${a.recordId}"` : a.kind === 'vat' ? 'data-go="financien/vat"' : 'data-go="financien/bank"'}><div><b>${esc(a.description)}</b><small>${a.reason}</small></div>${a.amount !== undefined ? `<span class="${a.direction === 'in' ? 'good' : 'bad'}">${a.direction === 'in' ? '+' : '−'}${euro(a.amount)}</span>` : '<span class="chev">›</span>'}</li>`).join('')}</ul>` : empty('Alles is bijgewerkt.')}</div>
    </section></div>`;
}

Object.assign(pages, {
  tasks() {
    const me = store.user.name, f = ui.taskOwner;
    let list = items('task');
    if (f === 'me') list = list.filter(t => t.owner === me || t.owner === 'Samen');
    else if (f !== 'all') list = list.filter(t => t.owner === f);
    const col = s => list.filter(t => t.status === s).sort((a, b) => s === 'done' ? String(b.done_at).localeCompare(String(a.done_at)) : prioRank(b) - prioRank(a) || String(a.due || '9999').localeCompare(String(b.due || '9999')));
    const card = t => `<article class="task prio-${t.priority || 'normal'}" data-action="edit-task" data-id="${t.id}">
      <div class="task-top"><span class="chip">${esc(t.area || 'Algemeen')}</span>${dueChip(t)}</div>
      <b>${esc(t.title)}</b>${t.notes ? `<p>${esc(t.notes)}</p>` : ''}
      ${t.watch_id && watchById(t.watch_id) ? `<small class="muted">⌚ ${esc(wname(watchById(t.watch_id)))}</small>` : ''}
      <div class="task-foot">${avatar(t.owner)}<small>${esc(t.owner || '')}</small><span class="move">${t.status !== 'todo' ? `<button class="x" data-action="task-move" data-id="${t.id}" data-dir="-1" title="Terug">‹</button>` : ''}${t.status !== 'done' ? `<button class="x" data-action="task-move" data-id="${t.id}" data-dir="1" title="Volgende stap">›</button>` : ''}</span></div></article>`;
    return head('Takenbord', 'Klik op een taak om hem te bewerken, gebruik ‹ › om hem te verplaatsen.', '<button class="btn primary" data-action="task">＋ Taak</button>') + itemsBanner() + `
      <div class="toolbar">${tabsHtml('taskOwner', [['all', 'Iedereen'], ['me', 'Mijn taken'], ...partners().map(p => [p, p]), ['Samen', 'Samen']])}</div>
      <div class="board">${TASK_STATUS.map(([s, l]) => { const c = col(s); return `<section class="lane"><header><h2>${l}</h2><span class="badge">${c.length}</span></header>${c.slice(0, s === 'done' ? 15 : 200).map(card).join('') || '<p class="muted lane-empty">Leeg</p>'}${s === 'todo' ? '<button class="lane-add" data-action="task">＋ Taak toevoegen</button>' : ''}</section>`; }).join('')}</div>`;
  },

  ideas() {
    const f = ui.ideaFilter, all = items('idea');
    const sets = { open: ['new', 'working'], done: ['done'], rejected: ['rejected'], all: IDEA_STATUS.map(x => x[0]) };
    const list = all.filter(i => sets[f].includes(i.status)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const cnt = k => all.filter(i => sets[k].includes(i.status)).length;
    return head('Ideeënbord', 'Alles wat jullie te binnen schiet: producten, marketing, branding, processen.', '<button class="btn primary" data-action="idea">＋ Idee</button>') + itemsBanner() + `
      <div class="toolbar">${tabsHtml('ideaFilter', [['open', 'Open', cnt('open')], ['done', 'Gedaan', cnt('done')], ['rejected', 'Afgewezen', cnt('rejected')], ['all', 'Alles', cnt('all')]])}</div>
      ${list.length ? `<div class="note-grid">${list.map(i => `<article class="note" data-action="edit-idea" data-id="${i.id}">
        <div class="task-top"><span class="chip">${esc(i.category)}</span><span class="chip is-${i.status}">${(IDEA_STATUS.find(x => x[0] === i.status) || [])[1] || ''}</span></div>
        <h3>${esc(i.title)}</h3>${i.description ? `<p>${esc(i.description)}</p>` : ''}
        <div class="task-foot">${avatar(i.created_by_name)}<small>${esc(i.created_by_name || '')} · ${fdate(String(i.created_at).slice(0, 10))}</small><span class="move"><button class="btn small" data-action="idea-task" data-id="${i.id}">→ Taak</button></span></div></article>`).join('')}</div>` : empty('Nog geen ideeën hier.', '<button class="btn primary" data-action="idea">＋ Eerste idee</button>')}`;
  },

  'web-shop'() {
    const st = S(), f = ui.webFilter || 'active';
    const list = st.watches.filter(w => f === 'online' ? w.web_published : f === 'sold' ? w.status === 'sold' : ['in_stock', 'incoming', 'customer_returning'].includes(w.status)).sort((a, b) => (b.web_published ? 1 : 0) - (a.web_published ? 1 : 0) || String(b.created_at).localeCompare(String(a.created_at)));
    const cnt = k => st.watches.filter(w => k === 'online' ? w.web_published : k === 'sold' ? w.status === 'sold' : ['in_stock', 'incoming', 'customer_returning'].includes(w.status)).length;
    return head('Webshop', 'Kies welke horloges op de website staan, met prijs, foto\'s en links naar Vinted en Chrono24.', `<a class="btn" href="${SITE_URL}" target="_blank" rel="noopener">Website openen ↗</a>`) + webBanner() + `
      <div class="toolbar">${tabsHtml('webFilter', [['active', 'Voorraad', cnt('active')], ['online', 'Online', cnt('online')], ['sold', 'Verkocht', cnt('sold')]])}</div>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Horloge</th><th>Status</th><th class="r">Webprijs</th><th class="r">Foto's</th><th>Links</th><th>Website</th></tr></thead><tbody>
        ${list.map(w => `<tr data-action="web-edit" data-id="${w.id}"><td><b>${esc(wname(w))}</b>${w.reference ? `<small class="muted"> · ${esc(w.reference)}</small>` : ''}</td><td>${statusChip(w.status)}${w.web_reserved ? ' <span class="chip">Gereserveerd</span>' : w.status === 'incoming' && w.web_published ? ' <span class="chip soon">Binnenkort</span>' : ''}</td>
          <td class="r">${w.web_price != null ? euro(w.web_price) : w.estimated_value ? `<span class="muted">${euro(w.estimated_value)}</span>` : '—'}</td><td class="r">${(w.web_photos || []).length || '<span class="muted">0</span>'}</td>
          <td>${w.vinted_url ? '<span class="chip">Vinted</span>' : ''}${w.chrono_url ? ' <span class="chip">Chrono24</span>' : ''}</td>
          <td><button class="btn small ${w.web_published ? 'primary' : ''}" data-action="web-toggle" data-id="${w.id}">${w.web_published ? '● Online' : 'Offline'}</button></td></tr>`).join('')}
      </tbody></table></div>` : empty('Hier staan nog geen horloges.')}`;
  },

  'web-bids'() {
    const all = S().web_bids || [], f = ui.bidFilter || 'open';
    const list = all.filter(b => f === 'all' || (f === 'interest' ? b.kind === 'interest' : f === 'open' ? ['received', 'countered'].includes(b.status) : f === 'accepted' ? b.status === 'accepted' : ['declined', 'sold', 'expired'].includes(b.status))).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return head('Biedingen', 'Biedingen via "Doe een bod" en interesse-aanvragen via "Interesse" op de website. Open er een om te reageren.') + webBanner() + `
      <div class="toolbar">${tabsHtml('bidFilter', [['open', 'Open', all.filter(b => ['received', 'countered'].includes(b.status)).length], ['interest', 'Interesse', all.filter(b => b.kind === 'interest' && b.status === 'received').length], ['accepted', 'Geaccepteerd', all.filter(b => b.status === 'accepted').length], ['closed', 'Afgesloten'], ['all', 'Alles', all.length]])}</div>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Horloge</th><th>Bieder</th><th class="r">Bod</th><th class="r">Vraagprijs</th><th class="r">%</th><th>Status</th><th>Datum</th></tr></thead><tbody>
        ${list.map(b => { const pct = b.asking_price && b.amount ? Math.round(b.amount / b.asking_price * 100) : null; return `<tr data-action="web-bid" data-id="${b.id}"><td><b>${esc(b.watch_label)}</b><br><small class="muted">${esc(b.ref)}</small></td><td>${esc(b.name)}<br><small class="muted">${esc(b.email)}</small></td>
          <td class="r">${b.kind === 'interest' ? '<span class="chip">Interesse</span>' : `<b>${euro(b.amount)}</b>`}${b.counter_amount ? `<br><small class="muted">tegenbod ${euro(b.counter_amount)}</small>` : ''}</td><td class="r">${b.asking_price ? euro(b.asking_price) : '—'}</td><td class="r">${b.kind === 'interest' ? '—' : `${pct ?? '—'}${pct ? '%' : ''}`}</td>
          <td><span class="chip ws-${b.status === 'received' ? 'received' : b.status === 'accepted' ? 'accepted' : b.status === 'countered' ? 'offer_sent' : 'declined'}">${bidStatus(b.status)}</span></td><td>${fdate(String(b.created_at).slice(0, 10))}</td></tr>`; }).join('')}
      </tbody></table></div>` : empty(f === 'open' ? 'Geen open biedingen. Nieuwe biedingen van de website verschijnen hier vanzelf.' : 'Niets in deze lijst.')}`;
  },

  'web-offers'() {
    const all = S().web_submissions || [], f = ui.offerFilter || 'open';
    const groups = { open: ['received', 'reviewing', 'offer_sent', 'accepted'], done: ['paid'], declined: ['declined'] };
    const list = all.filter(o => f === 'all' || groups[f].includes(o.status)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return head('Aanbiedingen', 'Horloges die mensen via de website aanbieden of willen inruilen. Open er een om de foto\'s te bekijken en een bod te doen.') + webBanner() + `
      <div class="toolbar">${tabsHtml('offerFilter', [['open', 'Open', all.filter(o => groups.open.includes(o.status)).length], ['done', 'Gekocht', all.filter(o => o.status === 'paid').length], ['declined', 'Afgewezen'], ['all', 'Alles', all.length]])}</div>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Horloge</th><th>Van</th><th>Soort</th><th class="r">Vraagprijs</th><th class="r">Ons bod</th><th>Status</th><th>Datum</th></tr></thead><tbody>
        ${list.map(o => `<tr data-action="web-offer" data-id="${o.id}"><td><b>${esc(o.brand)} ${esc(o.model)}</b><br><small class="muted">${esc(o.ref)} · ${(o.photo_paths || []).length} foto's</small></td><td>${esc(o.name)}<br><small class="muted">${esc(o.email)}</small></td>
          <td>${o.kind === 'tradein' ? `<span class="chip">Inruil</span><br><small class="muted">${esc(wname(watchById(o.tradein_watch_id)))}</small>` : 'Verkoop'}</td><td class="r">${o.asking_price ? euro(o.asking_price) : '—'}</td><td class="r">${o.offer_amount ? euro(o.offer_amount) : '—'}</td>
          <td><span class="chip ws-${o.status}">${webStatus(o.status)}</span></td><td>${fdate(String(o.created_at).slice(0, 10))}</td></tr>`).join('')}
      </tbody></table></div>` : empty(f === 'open' ? 'Geen open aanbiedingen. Nieuwe aanbiedingen van de website verschijnen hier vanzelf.' : 'Niets in deze lijst.')}`;
  },

  'web-alerts'() {
    const all = (S().web_alerts || []).filter(a => ui.alertAll || a.active).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const withMatch = all.filter(a => a.active && alertMatches(a).length).length;
    return head('Zoekopdrachten', 'Bezoekers die een seintje willen als jullie een bepaald horloge binnen hebben. Een groene regel betekent: er ligt een passend horloge op voorraad.', `<button class="btn" data-action="set-ui" data-key="alertAll" data-value="${ui.alertAll ? '' : '1'}">${ui.alertAll ? 'Alleen actieve' : 'Ook afgemelde tonen'}</button>`) + webBanner() + `
      ${withMatch ? `<div class="banner good">${withMatch} ${withMatch === 1 ? 'zoekopdracht heeft' : 'zoekopdrachten hebben'} een passend horloge op voorraad. Mail ze met één klik.</div>` : ''}
      ${all.length ? `<div class="card flush"><table class="table"><thead><tr><th>Zoekt</th><th>E-mail</th><th class="r">Max. prijs</th><th>Passend op voorraad</th><th>Gemeld</th><th></th></tr></thead><tbody>
        ${all.map(a => { const m = alertMatches(a); return `<tr class="${a.active && m.length ? 'match' : ''}"><td><b>${esc(a.brand)} ${esc(a.model || '')}</b>${a.note ? `<br><small class="muted">${esc(a.note)}</small>` : ''}<br><small class="muted">${fdate(String(a.created_at).slice(0, 10))} · ${a.lang === 'en' ? 'EN' : 'NL'}</small></td><td>${esc(a.email)}</td><td class="r">${a.max_price ? euro(a.max_price) : '—'}</td>
          <td>${m.length ? m.map(w => `<button type="button" class="chip" data-action="web-alert-mail" data-id="${a.id}" data-watch="${w.id}">✉ ${esc(wname(w))}</button>`).join(' ') : '<span class="muted">Nog niets</span>'}</td>
          <td>${a.notified_at ? fdate(String(a.notified_at).slice(0, 10)) : '—'}</td>
          <td class="r">${a.active ? `<button class="btn small" data-action="web-alert-off" data-id="${a.id}">Afmelden</button>` : '<span class="chip">Afgemeld</span>'}</td></tr>`; }).join('')}
      </tbody></table></div>` : empty('Nog geen zoekopdrachten. Bezoekers kunnen er een instellen op de collectiepagina van de website.')}`;
  },

  wishlist() {
    const all = items('wish'), f = ui.wishFilter;
    const list = all.filter(w => f === 'all' || w.status === f).sort((a, b) => prioRank(b) - prioRank(a) || String(b.created_at).localeCompare(String(a.created_at)));
    return head('Wishlist', 'Horloges waar jullie op jagen, met de prijs waarvoor het interessant is.', '<button class="btn primary" data-action="wish">＋ Wens</button>') + itemsBanner() + `
      <div class="toolbar">${tabsHtml('wishFilter', [['searching', 'Zoeken', all.filter(w => w.status === 'searching').length], ['bought', 'Gekocht', all.filter(w => w.status === 'bought').length], ['dropped', 'Vervallen'], ['all', 'Alles', all.length]])}</div>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Horloge</th><th>Prioriteit</th><th class="r">Max. inkoop</th><th class="r">Verwacht verkoop</th><th class="r">Potentiële winst</th><th>Link</th><th></th></tr></thead><tbody>
        ${list.map(w => { const pot = n(w.expected_sale) - n(w.max_price); return `<tr data-action="edit-wish" data-id="${w.id}"><td><div class="wish-cell"><div class="photo sm" data-photo="${esc(w.photos?.[0] || '')}"><span>${esc((w.brand || '?')[0])}</span></div><div><b>${esc(w.brand)} ${esc(w.model)}</b>${w.asking_price ? `<small class="muted"> · vraagt ${euro(w.asking_price)}</small>` : ''}${w.reference ? `<small class="muted"> · ${esc(w.reference)}</small>` : ''}${w.notes ? `<br><small class="muted">${esc(w.notes)}</small>` : ''}</div></div></td>
          <td><span class="chip pr-${w.priority}">${(PRIO.find(x => x[0] === w.priority) || [])[1] || ''}</span></td><td class="r">${w.max_price ? euro(w.max_price) : '—'}</td><td class="r">${w.expected_sale ? euro(w.expected_sale) : '—'}</td>
          <td class="r">${w.max_price && w.expected_sale ? signed(pot) : '—'}</td><td>${w.link ? `<a href="${esc(w.link)}" target="_blank" rel="noopener" class="link" onclick="event.stopPropagation()">Openen ↗</a>` : ''}</td>
          <td class="r">${w.status === 'searching' ? `<button class="btn small" data-action="wish-bought" data-id="${w.id}">Gekocht → inkoop</button>` : `<span class="chip">${(WISH_STATUS.find(x => x[0] === w.status) || [])[1]}</span>`}</td></tr>`; }).join('')}
      </tbody></table></div>` : empty('De wishlist is leeg.', '<button class="btn primary" data-action="wish">＋ Wens toevoegen</button>')}`;
  },

  'mk-overview'() {
    const st = S(), posts = items('post'), month = today().slice(0, 7);
    const postedMonth = posts.filter(p => p.status === 'posted' && String(p.date).startsWith(month)).length;
    const planned = posts.filter(p => p.status !== 'posted' && p.date && p.date >= today());
    const spend = st.expenses.filter(e => e.category === 'Marketing' && String(e.date).startsWith(month)).reduce((a, e) => a + n(e.amount), 0);
    const withPost = new Set(posts.map(p => p.watch_id).filter(Boolean));
    const noPost = st.watches.filter(w => w.status === 'in_stock' && !withPost.has(w.id));
    const next = [...planned].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 8);
    const ideasNoDate = posts.filter(p => p.status !== 'posted' && !p.date);
    return head('Marketing', 'Wat er gepland staat en welke horloges nog aandacht nodig hebben.', '<button class="btn primary" data-action="post">＋ Post</button>') + itemsBanner() + `
      <section class="stats">${stat('Gepost deze maand', postedMonth, '', '', () => sList(posts.filter(p => p.status === 'posted' && String(p.date).startsWith(month)).map(p => sItem(esc(p.title), `${esc(p.channel)} · ${fdate(p.date)}`, '›', `data-action="edit-post" data-id="${p.id}"`)), 'Deze maand nog niets gepost.'))}${stat('Gepland', planned.length, `${ideasNoDate.length} ideeën zonder datum`, '', () => sList([...planned].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).map(p => sItem(esc(p.title), `${esc(p.channel)} · ${fdate(p.date)}${p.time ? ' ' + p.time : ''}`, postLabel(p.status), `data-action="edit-post" data-id="${p.id}"`)), 'Niets gepland.') + (ideasNoDate.length ? sHead('Ideeën zonder datum') + sList(ideasNoDate.map(p => sItem(esc(p.title), esc(p.channel || ''), '›', `data-action="edit-post" data-id="${p.id}"`))) : ''))}${stat('Marketingkosten deze maand', euro(spend), 'uit Financiën → Uitgaven', 'data-go="financien/expenses"', () => sList(st.expenses.filter(e => e.category === 'Marketing' && String(e.date).startsWith(month)).map(e => sItem(esc(e.description), fdate(e.date), euro(e.amount))), 'Deze maand nog geen marketingkosten.'))}${stat('Op voorraad zonder post', noPost.length, 'kansen voor content', '', () => sList(noPost.map(w => sWatch(w, '›', `${daysBetween(arrivedDate(w) || today(), today())} dagen op voorraad`)), 'Elk horloge op voorraad heeft al een post.'))}</section>
      <section class="cols">
        <div class="card"><div class="card-head"><h2>Komende posts</h2><a data-go="marketing/calendar">Kalender ›</a></div>
          ${next.length ? `<ul class="list">${next.map(p => `<li data-action="edit-post" data-id="${p.id}"><div><b>${esc(p.title)}</b><small>${esc(p.channel)} · ${fdate(p.date)}${p.time ? ' ' + p.time : ''} · ${esc(p.owner || '')}</small></div><span class="chip ps-${p.status}">${postLabel(p.status)}</span></li>`).join('')}</ul>` : empty('Nog niets gepland.', '<button class="btn small" data-action="post">＋ Post plannen</button>')}</div>
        <div class="card"><div class="card-head"><h2>Horloges zonder post</h2><a data-go="voorraad/stock">Voorraad ›</a></div>
          ${noPost.length ? `<ul class="list">${noPost.slice(0, 8).map(w => `<li data-action="watch" data-id="${w.id}"><div class="photo sm" data-photo="${esc(w.photo_path || '')}"><span>${esc(w.brand[0])}</span></div><div><b>${esc(wname(w))}</b><small>${daysBetween(w.purchase_date || today(), today())} dagen op voorraad</small></div><button class="btn small" data-action="post" data-watch="${w.id}">＋ Post</button></li>`).join('')}</ul>` : empty('Elk horloge op voorraad heeft al een post.')}</div>
      </section>${postResultsHtml()}`;
  },

  calendar() {
    const ym = ui.calMonth || today().slice(0, 7), [y, m] = ym.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1)), startDow = (first.getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const posts = items('post').filter(p => String(p.date).startsWith(ym));
    const cells = [];
    for (let i = 0; i < startDow; i++) cells.push('<div class="cal-cell out"></div>');
    for (let d = 1; d <= days; d++) {
      const date = `${ym}-${String(d).padStart(2, '0')}`;
      const dp = posts.filter(p => p.date === date).sort((a, b) => String(a.time).localeCompare(String(b.time)));
      cells.push(`<div class="cal-cell ${date === today() ? 'today' : ''}" data-action="cal-day" data-date="${date}"><span class="cal-day">${d}</span>${dp.map(p => `<button class="cal-post ps-${p.status}" data-action="edit-post" data-id="${p.id}" title="${esc(p.title)}">${p.time ? p.time + ' ' : ''}${esc(p.title)}</button>`).join('')}</div>`);
    }
    while (cells.length % 7) cells.push('<div class="cal-cell out"></div>');
    const label = first.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return head('Contentkalender', 'Klik op een dag om een post te plannen.', `<button class="btn" data-action="cal-move" data-dir="-1">‹</button><button class="btn" data-action="cal-move" data-dir="0">Vandaag</button><button class="btn" data-action="cal-move" data-dir="1">›</button>`) + itemsBanner() + `
      <div class="card cal"><div class="card-head"><h2 class="cap">${label}</h2><div class="legend">${POST_STATUS.map(([k, l]) => `<span class="chip ps-${k}">${l}</span>`).join('')}</div></div>
      <div class="cal-grid">${['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map(d => `<div class="cal-dow">${d}</div>`).join('')}${cells.join('')}</div></div>`;
  },

  posts() {
    const all = items('post'), f = ui.postFilter;
    const list = all.filter(p => f === 'all' || (f === 'open' ? p.status !== 'posted' : p.status === f)).sort((a, b) => String(b.date || '9999').localeCompare(String(a.date || '9999')));
    return head('Alle posts', `${all.length} posts in totaal`, '<button class="btn primary" data-action="post">＋ Post</button>') + itemsBanner() + `
      <div class="toolbar">${tabsHtml('postFilter', [['open', 'Nog te doen', all.filter(p => p.status !== 'posted').length], ['posted', 'Gepost', all.filter(p => p.status === 'posted').length], ['all', 'Alles', all.length]])}</div>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Datum</th><th>Onderwerp</th><th>Kanaal</th><th>Horloge</th><th>Wie</th><th>Status</th></tr></thead><tbody>
        ${list.map(p => `<tr data-action="edit-post" data-id="${p.id}"><td>${p.date ? fdate(p.date) : '<span class="muted">geen datum</span>'}${p.time ? ' ' + p.time : ''}</td><td><b>${esc(p.title)}</b></td><td>${esc(p.channel)}</td><td>${p.watch_id && watchById(p.watch_id) ? esc(wname(watchById(p.watch_id))) : ''}</td><td>${esc(p.owner || '')}</td><td><span class="chip ps-${p.status}">${postLabel(p.status)}</span></td></tr>`).join('')}
      </tbody></table></div>` : empty('Geen posts in deze lijst.')}`;
  },

  brand() {
    const b = items('brand'), of = k => b.filter(x => x.kind === k);
    const section = (kind, title, body) => `<section class="card"><div class="card-head"><h2>${title}</h2><button class="btn small" data-action="brand-add" data-kind="${kind}">＋ ${BRAND_KINDS[kind]}</button></div>${body}</section>`;
    return head('Merkkit', 'De huisstijl van LUMAR op één plek, zodat alles er hetzelfde uitziet.') + itemsBanner() +
      section('color', 'Kleuren', of('color').length ? `<div class="swatches">${of('color').map(c => `<div class="swatch" data-action="edit-brand" data-id="${c.id}"><span style="background:${esc(c.hex)}"></span><b>${esc(c.name)}</b><small>${esc(c.hex)}${c.usage ? ' · ' + esc(c.usage) : ''}</small><button class="link" data-action="copy" data-id="${c.id}">Kopieer</button></div>`).join('')}</div>` : empty('Nog geen kleuren.')) +
      section('font', 'Lettertypes', of('font').length ? `<ul class="list">${of('font').map(f => `<li data-action="edit-brand" data-id="${f.id}"><div><b style="font-family:'${esc(f.name)}', var(--serif);font-size:18px">${esc(f.name)}</b><small>${esc(f.usage || '')}${f.notes ? ' · ' + esc(f.notes) : ''}</small></div>${f.link ? `<a class="link" href="${esc(f.link)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Link ↗</a>` : ''}</li>`).join('')}</ul>` : empty('Nog geen lettertypes.')) +
      section('asset', "Logo's en bestanden", of('asset').length ? `<div class="assets">${of('asset').map(a => `<div class="asset" data-action="edit-brand" data-id="${a.id}"><div class="photo contain" ${String(a.mime).startsWith('image/') ? `data-photo="${esc(a.path)}"` : ''}><span>${String(a.mime).includes('pdf') ? 'PDF' : '◇'}</span></div><b>${esc(a.name)}</b><button class="link" data-action="file" data-path="${esc(a.path)}">Openen ↗</button></div>`).join('')}</div>` : empty("Nog geen logo's of bestanden.")) +
      section('text', 'Vaste teksten', of('text').length ? `<div class="texts">${of('text').map(t => `<div class="text-card" data-action="edit-brand" data-id="${t.id}"><div class="card-head"><b>${esc(t.name)}</b><button class="link" data-action="copy" data-id="${t.id}">Kopieer</button></div><p>${esc(t.text)}</p></div>`).join('')}</div>` : empty('Bijvoorbeeld je Instagram-bio of een standaard advertentietekst.'));
  },
});

// Documenten
const DOC_CATS = ['KvK & bedrijf', 'Contract', 'Garantiebewijs', 'Certificaat', 'Factuur', 'Belasting', 'Overig'];
function docForm(id, preset = {}) {
  const d0 = id ? itemById(id) : { category: 'Overig', date: today(), ...preset };
  openForm({
    eyebrow: id ? 'Document' : 'Nieuw document', title: id ? d0.name : 'Document toevoegen',
    fields: [
      { name: 'name', label: 'Naam', required: true, wide: true, value: d0.name, placeholder: 'bv. KvK-uittreksel of garantiebewijs Omega' },
      { name: 'category', label: 'Soort', type: 'select', options: DOC_CATS, value: d0.category },
      { name: 'date', label: 'Datum', type: 'date', value: d0.date },
      { name: 'valid_until', label: 'Geldig tot (optioneel)', type: 'date', value: d0.valid_until },
      { name: 'watch_id', label: 'Hoort bij horloge (optioneel)', type: 'select', options: watchOptions(d0.watch_id), value: d0.watch_id },
      { name: 'file', label: id ? 'Nieuw bestand (optioneel)' : 'Bestand', type: 'file', accept: 'image/*,application/pdf,.docx,.xlsx' },
      { name: 'notes', label: 'Notities', type: 'textarea', wide: true, value: d0.notes },
    ],
    onSubmit: async d => {
      if (!d.file && !id) { toast('Kies een bestand', 'bad'); return false; }
      const data = { ...d }; delete data.file;
      if (d.file) { data.path = await store.upload(d.file, 'documents'); data.mime = d.file.type; data.filename = d.file.name; }
      await saveItem('doc', id, data); toast('Document opgeslagen');
    },
    onDelete: id ? () => deleteItem(id, 'Document') : null,
  });
}

Object.assign(pages, {
  check() {
    const st = S(), r = fullCheck(st);
    const line = (l, v, cls = '') => `<div class="statement-row ${cls}"><span>${l}</span><b>${v}</b></div>`;
    return head('Controle', 'Rekent na of alle boekingen op elkaar aansluiten. Deze controle draait automatisch bij elke wijziging.') + `
      <div class="check-banner big ${r.ok ? 'ok' : 'bad'}">${r.ok ? `✓ Alles klopt. De boekhouding sluit tot op de cent${r.knab ? ' en het saldo is gelijk aan dat bij Knab' : ''}.` : `⚠︎ ${r.issues.length} ${r.issues.length === 1 ? 'punt' : 'punten'} om na te kijken. Zie de lijst hieronder.`}</div>
      <section class="cols">
        <div class="card"><div class="card-head"><h2>Wat LUMAR heeft</h2></div><div class="statement">
          ${line('Banksaldo', euro(r.bank))}${r.knab ? line(`Echt saldo bij Knab${Math.abs(r.knab.diff) >= 0.01 ? ` <span class="bad">(${signed(r.knab.diff)})</span>` : ' ✓'}`, euro(r.knab.balance), 'muted-row') : ''}${line('Voorraad tegen kostprijs', euro(r.stock))}${line('Nog te ontvangen', euro(r.receivable))}
          ${line('Nog te betalen', `− ${euro(r.payable)}`)}${line('Btw nog af te dragen', `− ${euro(r.vat)}`)}${line('Totaal', euro(r.assets), 'total')}
        </div></div>
        <div class="card"><div class="card-head"><h2>Waar dat vandaan komt</h2></div><div class="statement">
          ${line('Stortingen vennoten', euro(r.deposits))}${line('Privé voorgeschoten door vennoten', euro(r.privatePaid))}${line('Opnames vennoten', `− ${euro(r.withdrawals)}`)}
          ${line('Resultaat tot nu toe', signed(r.result))}${line('Totaal', euro(r.equity), 'total')}
        </div></div>
      </section>
      <section class="card"><div class="card-head"><h2>Verschil</h2><b class="${r.diff ? 'bad' : 'good'}">${euro(r.diff)}</b></div>
        <p class="muted">Beide totalen moeten precies gelijk zijn. Elke euro die het bedrijf heeft, komt van een storting, iets wat een vennoot heeft voorgeschoten of van de winst. Daarnaast wordt elke inkoop, verkoop, retour en uitgave gecontroleerd op de juiste bankmutatie.</p>
        ${r.issues.length ? `<table class="table compact"><thead><tr><th>Onderdeel</th><th>Bevinding</th></tr></thead><tbody>${r.issues.map(i => `<tr><td><span class="chip late">${esc(i.area)}</span></td><td>${esc(i.text)}</td></tr>`).join('')}</tbody></table>` : ''}
      </section>`;
  },

  docs() {
    const all = items('doc'), f = ui.docFilter || 'all';
    const list = all.filter(d => f === 'all' || d.category === f).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const soon = addDays(today(), 30);
    const validity = d => !d.valid_until ? '' : d.valid_until < today() ? `<span class="chip late">Verlopen ${fdate(d.valid_until)}</span>` : d.valid_until <= soon ? `<span class="chip warn">Tot ${fdate(d.valid_until)}</span>` : `<span class="chip">Tot ${fdate(d.valid_until)}</span>`;
    return head('Documenten', 'KvK, contracten, garantiebewijzen, certificaten en andere belangrijke papieren.', '<button class="btn primary" data-action="doc">＋ Document</button>') + itemsBanner() + `
      <div class="toolbar">${tabsHtml('docFilter', [['all', 'Alles', all.length], ...DOC_CATS.filter(c => all.some(d => d.category === c)).map(c => [c, c, all.filter(d => d.category === c).length])])}</div>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Naam</th><th>Soort</th><th>Datum</th><th>Horloge</th><th>Geldigheid</th><th></th></tr></thead><tbody>
        ${list.map(d => `<tr data-action="edit-doc" data-id="${d.id}"><td><b>${esc(d.name)}</b>${d.notes ? `<br><small class="muted">${esc(d.notes)}</small>` : ''}</td><td>${esc(d.category)}</td><td>${fdate(d.date)}</td><td>${d.watch_id && watchById(d.watch_id) ? esc(wname(watchById(d.watch_id))) : ''}</td><td>${validity(d)}</td><td class="r"><button class="link" data-action="file" data-path="${esc(d.path)}">Openen ↗</button></td></tr>`).join('')}
      </tbody></table></div>` : empty('Nog geen documenten.', '<button class="btn primary" data-action="doc">＋ Eerste document</button>')}`;
  },

  receipts() {
    const all = receiptRecords(S()), f = ui.receiptFilter || 'missing';
    const missing = all.filter(r => !r.path), list = f === 'missing' ? missing : all;
    return head('Bonnen', 'Alle inkopen en uitgaven met hun bon of factuur. Bewaar deze minimaal 7 jaar voor de Belastingdienst.') + `
      <section class="stats">${stat('Boekingen', all.length, '', '', () => sLines([...new Set(all.map(r => r.kind))].map(k => [esc(k), `${all.filter(r => r.kind === k).length} · ${euro(all.filter(r => r.kind === k).reduce((a, r) => a + n(r.amount), 0))}`])))}${stat('Met bon', all.length - missing.length, '', '', () => sList(all.filter(r => r.path).map(r => sItem(esc(r.description), `${fdate(r.date)} · ${esc(r.kind)}`, euro(r.amount), `data-action="file" data-path="${esc(r.path)}"`)), 'Nog geen bonnen.'))}${stat('Bon ontbreekt', `<span class="${missing.length ? 'bad' : 'good'}">${missing.length}</span>`, '', '', () => sList(missing.map(r => sItem(esc(r.description), `${fdate(r.date)} · ${esc(r.kind)} · ${euro(r.amount)}`, '＋ Bon', `data-action="receipt-add" data-table="${r.table}" data-id="${r.id}"`)), 'Van alle boekingen is een bon aanwezig.'))}</section>
      <div class="toolbar">${tabsHtml('receiptFilter', [['missing', 'Bon ontbreekt', missing.length], ['all', 'Alles', all.length]])}</div>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Datum</th><th>Omschrijving</th><th>Soort</th><th class="r">Bedrag</th><th>Bon</th></tr></thead><tbody>
        ${list.map(r => `<tr><td>${fdate(r.date)}</td><td><b>${esc(r.description)}</b></td><td>${esc(r.kind)}</td><td class="r">${euro(r.amount)}</td><td>${r.path ? `<button class="link" data-action="file" data-path="${esc(r.path)}">📎 Bekijk</button>` : `<button class="btn small" data-action="receipt-add" data-table="${r.table}" data-id="${r.id}">＋ Bon</button>`}</td></tr>`).join('')}
      </tbody></table></div>` : empty(f === 'missing' ? 'Van alle boekingen is een bon aanwezig.' : 'Nog geen boekingen.')}`;
  },
});

// ───────────── Belastingen, uren, statistieken, koppelingen ─────────────
const curQuarter = () => ({ y: +today().slice(0, 4), q: quarterOf(today()) });
const progress = (val, max) => `<div class="bar"><span style="width:${Math.min(100, max ? val / max * 100 : 0)}%"></span></div>`;

const HOUR_ACTIVITIES = ['Inkoop & zoeken', 'Verkoop & klanten', 'Marketing & content', 'Administratie', 'Service & onderhoud', 'Overig'];
function hoursForm(id, preset = {}) {
  const h = id ? itemById(id) : { date: today(), person: store.user.name, activity: 'Inkoop & zoeken', ...preset };
  openForm({
    eyebrow: 'Urenregistratie', title: id ? 'Uren bewerken' : 'Uren schrijven',
    intro: 'Voor de zelfstandigenaftrek moet ieder van jullie minimaal 1.225 uur per jaar aan LUMAR besteden. Schrijf je uren daarom bij, ook voor zoeken, fotograferen en administratie.',
    fields: [
      { name: 'date', label: 'Datum', type: 'date', required: true, value: h.date },
      { name: 'person', label: 'Wie', type: 'select', options: partners(), value: h.person },
      { name: 'hours', label: 'Uren', type: 'number', required: true, value: h.hours, placeholder: 'bv. 2,5' },
      { name: 'activity', label: 'Soort werk', type: 'select', options: HOUR_ACTIVITIES, value: h.activity },
      { name: 'note', label: 'Omschrijving', wide: true, value: h.note, placeholder: 'bv. Vinted afgezocht naar Seiko 5' },
    ],
    onSubmit: async d => {
      const hrs = round2(String(d.hours).replace(',', '.'));
      if (hrs <= 0 || hrs > 24) { toast('Vul een aantal uren tussen 0 en 24 in', 'bad'); return false; }
      await saveItem('hours', id, { ...d, hours: hrs }); toast('Uren opgeslagen');
    },
    onDelete: id ? () => deleteItem(id, 'Urenregel') : null,
  });
}

function settingsTax() {
  const s = S().settings;
  return `<section class="card"><div class="card-head"><h2>Belastingen</h2></div>
    <div class="grid"><label class="field"><span>Reserve inkomstenbelasting (% van de belastbare winst)</span><input type="number" min="0" max="60" data-setting-num="tax_reserve_pct" value="${n(s.tax_reserve_pct ?? 35)}"><small>Hoeveel je opzij zet voor de inkomstenbelasting. Bespreek dit percentage met je boekhouder.</small></label></div>
    <p class="muted">Startersaftrek (eerste jaren, alleen met urencriterium):</p>
    <div class="row-actions">${partners().map(p => `<label class="check"><input type="checkbox" data-starter="${esc(p)}" ${s.starters?.[p] ? 'checked' : ''}> ${esc(p)} heeft recht op startersaftrek</label>`).join('')}</div>
  </section>`;
}

let team = null; // leden met e-mail en laatste login
async function loadTeam() {
  if (store.mode !== 'cloud') { team = [{ user_id: 'demo', display_name: store.user?.name, email: '', last_sign_in_at: new Date().toISOString() }]; return; }
  try { team = await store.rpc('team_overview'); } catch { team = null; }
}
const ago = iso => {
  if (!iso) return 'nog nooit ingelogd';
  const d = new Date(iso), min = Math.round((Date.now() - d) / 60000);
  if (min < 2) return 'zojuist';
  if (min < 60) return `${min} min geleden`;
  if (min < 60 * 24 && d.toDateString() === new Date().toDateString()) return `vandaag ${d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`;
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
};
function settingsTeam() {
  const s = S().settings, ps = partners();
  const rows = team || [];
  const isPartner = name => ps.includes(name);
  const body = !team ? '<p class="muted">Team laden…</p>' : rows.map(m => {
    const me = m.user_id === store.user?.id, online = me || store.online?.has(m.user_id);
    const share = isPartner(m.display_name) ? n(s.profit_shares?.[m.display_name] ?? 100 / ps.length) : null;
    // laatst actief = meest recente moment op een van zijn/haar apparaten (of de laatste keer inloggen)
    const lastActive = [m.last_sign_in_at, ...(devices || []).filter(d => d.user_id === m.user_id).map(d => d.last_seen)].filter(Boolean).sort().pop();
    return `<div class="member">
      <span class="avatar">${esc((m.display_name || '?')[0].toUpperCase())}<i class="dot ${online ? 'on' : ''}"></i></span>
      <div class="member-main"><b>${esc(m.display_name)}</b>${me ? ' <span class="badge">jij</span>' : ''}
        <div class="muted small">${esc(m.email || '')}</div></div>
      <div class="member-meta"><span class="badge ${share !== null ? '' : 'plain'}">${share !== null ? `Vennoot · ${share}%` : 'Lid'}</span>
        <div class="muted small">${online ? '<span class="online-txt">● Nu online</span>' : 'Laatst actief: ' + ago(lastActive)}</div></div>
    </div>`;
  }).join('');
  return `<section class="card"><div class="card-head"><h2>Team</h2><span class="muted small">${rows.length} ${rows.length === 1 ? 'lid' : 'leden'}</span></div>
    <div class="members">${body}</div>
    <p class="muted small-note">Iemand toevoegen? Maak een gebruiker aan in Supabase (Authentication → Users) en voeg die toe aan de tabel <code>members</code>. Vraag het gerust aan Claude.</p>
  </section>`;
}

function settingsCatalog() {
  const c = catalog(), bs = Object.keys(c);
  return `<section class="card"><div class="card-head"><h2>Merken en modellen</h2><span class="muted small">${bs.length} ${bs.length === 1 ? "merk" : "merken"}</span></div>
    <p class="muted small-note" style="margin-top:0">Hieruit kies je bij een inkoop. Nieuwe merken en modellen kun je ook direct in het inkoopformulier toevoegen; ze komen dan vanzelf hier te staan.</p>
    <div class="cat">${bs.map(b => `<div class="cat-brand">
        <div class="cat-head"><b>${esc(b)}</b><button class="x" data-action="cat-del-brand" data-brand="${esc(b)}" title="Merk verwijderen">×</button></div>
        <div class="cat-models">${c[b].map(m => `<span class="chip">${esc(m)}<button class="chip-x" data-action="cat-del-model" data-brand="${esc(b)}" data-model="${esc(m)}" title="Verwijderen">×</button></span>`).join('')}
          <span class="cat-add"><input placeholder="＋ model" data-cat-model="${esc(b)}"><button class="btn small" data-action="cat-add-model" data-brand="${esc(b)}">Toevoegen</button></span></div>
      </div>`).join('') || '<p class="muted">Nog geen merken.</p>'}</div>
    <div class="cat-new"><input placeholder="Nieuw merk, bijv. Seiko" id="catNewBrand"><button class="btn" data-action="cat-add-brand">＋ Merk</button></div>
  </section>`;
}

let devices = null; // gekoppelde apparaten
async function loadDevices() {
  if (store.mode !== 'cloud') { devices = []; return; }
  try { devices = await store.rpc('device_overview'); } catch { devices = null; }
}
// ───────────── Versie van de app ─────────────
// Wordt bij elke update samen met CACHE in sw.js opgehoogd
const APP_VERSION = 72;
const APP_BUILD = '2026-12-30';
let latestVersion = null, versionChecked = false;
// Laatste updates (nieuwste bovenaan)
const CHANGELOG = [
  [72, '2026-12-30', 'Inkoop: trackingnummer meteen invullen bij een inkoop die nog onderweg is; "Weet ik nog niet" staat nu als klein vinkje onder serienummer en bouwjaar; een half ingevulde inkoop wordt bewaard als concept (ook als je het venster sluit) en je gaat later verder met "Verder met concept". Foto kiezen uit OneDrive toont nu voorbeeldfoto\'s in plaats van alleen bestandsnamen.'],
  [71, '2026-12-30', 'Track & trace: de scans van de vervoerder worden nu in het Nederlands getoond (ook Franse of Spaanse meldingen). Overal bij verzendingen kun je doorklikken naar de volgpagina van de vervoerder: bij het horloge, op de pagina Verzendingen en op de voorraadkaart.'],
  [70, '2026-12-29', 'Geldstroom-balk en Balans: "Onderweg naar ons" heet nu "Nog te ontvangen voorraad" (betaalde horloges die nog onderweg zijn), en "In horloges" heet "Voorraad (binnen)".'],
  [69, '2026-12-28', 'iPhone: geen zwarte strook meer onderin na het typen. De app onthoudt de echte schermhoogte, ook als iOS na het toetsenbord een te kleine hoogte doorgeeft.'],
  [68, '2026-12-26', 'Weergaveknop in het menu: alleen Licht en Donker, netjes over de volle breedte (Auto staat bij Gegevens & app). Track & trace: Mondial Relay toegevoegd met postcodeveld, een link naar de site van de vervoerder als Ship24 nog niets heeft, en de Ship24-teller telt nu ook zendingen die vóór de teller zijn toegevoegd.'],
  [67, '2026-12-26', 'Nieuw: Balans (Financiën → Balans) met activa, passiva en kapitaal per vennoot; een geldstroom-balk op het Financieel overzicht; donkere modus (Licht/Donker/Auto, onder in het menu of bij Gegevens & app); en een commandobalk: druk Ctrl/⌘ K of tik op het vergrootglas om horloges, acties, pagina\'s en mails te zoeken. Track & trace: nieuwe pagina Voorraad → Verzendingen, meer soorten zendingen (retour naar verkoper, retour van klant, terugsturen naar klant, service) en een teller van de gratis Ship24-zendingen bij Koppelingen.'],
  [66, '2026-12-26', 'Track & trace: kies bij een horloge de vervoerder en plak het trackingnummer; de app leest status, verwachte bezorging en scans uit via Ship24 en ververst ze vanzelf. Op de voorraadkaart zie je waar het pakket is, en bij bezorgd kun je het direct als binnengekomen zetten.'],
  [65, '2026-12-26', 'Computer: het menu staat weer zoals eerst aan de linkerkant.'],
  [64, '2026-12-26', 'Computer: het glazen menu staat nu verticaal aan de linkerkant: een balk met alle apps en daarnaast de pagina\'s van de open app.'],
  [63, '2026-12-26', 'Computer: het menu staat nu onderin als zwevend glas (apps en de pagina\'s van de open app) in plaats van links. Bovenin alleen nog een smalle balk.'],
  [62, '2026-12-26', 'Onderbalk op de telefoon: lichter glas dat de pagina wazig laat doorschemeren, en hij springt niet meer opzij als je op een app tikt.'],
  [61, '2026-12-26', 'Telefoon: vegen tussen pagina\'s volgt nu je vinger en loopt vloeiend door, zonder zwarte balk aan de zijkant. De onderbalk is zwevend glas met alle apps; veeg erover om ze allemaal te zien.'],
  [60, '2026-12-26', 'Bij inkopen kun je "Bouwjaar weet ik nog niet" aanvinken. Bij Mail koppelen zie je per inkoop of uitgave of er al een mail aan hangt, los van of er al een bon is; met een waarschuwing als je een tweede mail koppelt.'],
  [59, '2026-12-26', 'Controle vergelijkt nu ook met het echte saldo bij Knab: wijkt dat af, dan zegt de app niet meer dat de boekhouding sluit. Bij inkopen kun je het serienummer op "later invullen" zetten; je krijgt dan een taak die vanzelf afgaat als je het invult.'],
  [58, '2026-12-26', 'Koppelingen laten nu zien als een koppeling niet meer werkt (rood "Werkt niet" met de reden en een knop Opnieuw koppelen). De app controleert OneDrive echt, niet alleen of hij ooit gekoppeld is, en meldt het ook bij Instellingen.'],
  [57, '2026-12-20', 'Nieuw cijfer: marge (verkoopprijs min inkoopprijs), bij elk verkocht horloge en op Verkopen. Alle cijferboxen bovenaan de pagina\'s zijn aan te tikken: je ziet hoe het getal is opgebouwd en welke horloges of boekingen erin zitten.'],
  [56, '2026-12-13', 'Geschiedenis van een horloge is rustiger (herhalingen samengevoegd). Datum van binnenkomst kiezen en achteraf aanpassen; dagen in bezit tellen pas vanaf binnenkomst.'],
  [55, '2026-12-12', 'Websitefoto\'s: volgorde aanpassen (slepen of pijltjes), per foto een naam (staat op de productpagina, ook in het Engels), losse foto\'s toevoegen of verwijderen.'],
  [54, '2026-12-07', 'Knab: geen onterechte melding "toestemming verlopen" meer. De app vraagt nu aan de bank of de koppeling nog geldig is en laat bij een tijdelijke storing gewoon opnieuw proberen.'],
  [53, '2026-12-04', 'Alle mails vanuit de app in de nieuwe LUMAR-huisstijl (bod, afwijzing, vervolgstappen, betaling, biedingen, zoekopdrachten), met voorbeeld voor het versturen.'],
  [52, '2026-12-04', 'Nieuw app-logo: wijzerplaat met gefacetteerde gouden wijzers die samen de L vormen.'],
  [51, '2026-12-04', 'Mailen vanuit de app vanaf info.lumarbusiness@gmail.com (aanbiedingen, biedingen, zoekopdrachten); statusbalk bij aanbiedingen loopt automatisch mee en verkopers kunnen een bod online accepteren.'],
  [50, '2026-12-04', 'Bankmutaties die aan een Knab-transactie gekoppeld zijn, kun je niet meer per ongeluk verwijderen (label "Knab ✓"); via de mutatie kun je de koppeling losmaken.'],
  [48, '2026-12-02', 'Testversie om de melding "Nieuwe versie klaar" te controleren.'],
  [47, '2026-12-02', 'Team toont wanneer iemand echt laatst actief was; melding "Nieuwe versie" verschijnt vanzelf en de app werkt zichzelf bij.'],
  [46, '2026-12-01', 'Mail koppelen aan een inkoop die al een bon heeft vervangt die bon niet meer (tenzij je dat kiest).'],
  [45, '2026-12-01', 'Pdf-bonnen worden echt getoond in de app (geen download meer); bonnen uit e-mails als nette bon met "Opslaan als pdf".'],
  [44, '2026-12-01', 'Bonnen bekijken in de app, bankmutaties openen, mail filteren op afzender en in één keer negeren, mooiere keuzelijsten, OneDrive-mappen verbergen.'],
  [43, '2026-12-01', 'Instellingen opgesplitst in overzichtelijke subpagina\'s met extra uitleg.'],
  [42, '2026-12-01', 'Wishlist: plak een link, de app haalt merk, model, vraagprijs en foto\'s op.'],
  [41, '2026-12-01', 'Bon scannen betrouwbaarder: meerdere AI-modellen en de bon blijft bewaard als het mislukt.'],
  [40, '2026-12-01', 'Website: links pas zodra het horloge binnen is, Engelse tekst automatisch vertaald.'],
  [39, '2026-12-01', 'Website: horloges die onderweg zijn tonen als "Binnenkort".'],
  [38, '2026-12-01', 'Bank: geen dubbele Knab-transacties meer, koppelen aan een inkoop.'],
  [37, '2026-12-01', 'Foto\'s en bonnen kiezen uit OneDrive; zien waaraan een bestand gekoppeld is.'],
  [36, '2026-12-01', 'Versie-blok bij Instellingen.'],
];
async function checkVersion() {
  versionChecked = true;
  try {
    const txt = await fetch(`sw.js?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.text());
    latestVersion = +(txt.match(/lumar-v(\d+)/) || [])[1] || null;
  } catch { latestVersion = null; }
  updateBanner();
  if (route.mod === 'instellingen') render();
  return latestVersion && latestVersion > APP_VERSION;
}
// Melding bovenin als er een nieuwe versie klaarstaat
function updateBanner() {
  let el = document.getElementById('updBar');
  const nieuw = latestVersion && latestVersion > APP_VERSION;
  if (!nieuw) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'updBar'; el.className = 'upd-bar'; document.body.appendChild(el); }
  el.innerHTML = `<span>✨ Nieuwe versie klaar (v${latestVersion})</span><button class="btn small primary" data-action="app-update">Vernieuwen</button>`;
}
// Opnieuw controleren: bij terugkomen in de app en elk kwartier. Was de app langer weg en is er niets open, dan direct bijwerken.
let hiddenAt = 0, lastCheck = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  store.touchDevice?.();
  if (Date.now() - lastCheck < 30e3) return;
  lastCheck = Date.now();
  const nieuw = await checkVersion();
  const busy = document.querySelector('dialog[open]') || document.activeElement?.matches?.('input, textarea, select');
  if (nieuw && hiddenAt && Date.now() - hiddenAt > 60e3 && !busy) updateApp();
});
setInterval(() => { if (!document.hidden) { lastCheck = Date.now(); checkVersion(); } }, 15 * 60e3);
setTimeout(() => { lastCheck = Date.now(); checkVersion(); }, 4000);
function settingsVersion() {
  if (!versionChecked) checkVersion();
  const nieuw = latestVersion && latestVersion > APP_VERSION;
  const mode = (matchMedia('(display-mode: standalone)').matches || navigator.standalone) ? 'app op beginscherm' : 'browser';
  return `<section class="card"><div class="card-head"><h2>Versie</h2>${nieuw ? '<button class="btn small primary" data-action="app-update">Bijwerken</button>' : ''}</div>
    <div class="version-row"><b>LUMAR v${APP_VERSION}</b><span class="muted">bijgewerkt ${fdate(APP_BUILD)} · ${mode}</span></div>
    <p class="muted small">${nieuw ? `<span class="bad">Er staat een nieuwere versie klaar (v${latestVersion}).</span> Tik op Bijwerken.` : latestVersion ? '✓ Je hebt de nieuwste versie.' : 'Controleren op updates…'}</p></section>`;
}
async function updateApp() {
  const bar = document.getElementById('updBar'); if (bar) bar.innerHTML = '<span>Bijwerken…</span>';
  try { const regs = await navigator.serviceWorker?.getRegistrations(); for (const r of regs || []) { await r.update(); r.waiting?.postMessage?.('skip'); } } catch {}
  try { for (const k of await caches.keys()) await caches.delete(k); } catch {}
  // nieuwe app-bestanden alvast zonder cache ophalen, dan herladen
  try { await Promise.all(['app.js', 'store.js', 'logic.js', 'styles.css', 'index.html'].map(f => fetch(`${f}?v=${Date.now()}`, { cache: 'reload' }))); } catch {}
  location.reload();
}

function settingsDevices() {
  if (store.mode !== 'cloud') return '';
  const list = devices || [];
  const per = name => list.filter(d => d.display_name === name).length;
  const ico = n => /iPhone|Android/.test(n) ? '📱' : /iPad/.test(n) ? '📲' : '💻';
  return `<section class="card"><div class="card-head"><h2>Apparaten</h2><span class="muted small">${partners().map(p => `${esc(p)} ${per(p)}/2`).join(' · ')}</span></div>
    <p class="muted small-note" style="margin-top:0">Alleen deze apparaten kunnen in LUMAR, ook als iemand jullie wachtwoord heeft. Maximaal 2 per persoon. Nieuwe telefoon of laptop? Verwijder hier eerst het oude apparaat. Op de iPhone telt de app op je beginscherm apart van Safari, dus log alleen via het app-icoon in.</p>
    ${!devices ? '<p class="muted">Laden…</p>' : `<div class="members">${list.map(d => `<div class="member">
      <span class="avatar dev">${ico(d.name || '')}</span>
      <div class="member-main"><b>${esc(d.name || 'Apparaat')}</b>${d.current ? ' <span class="badge">dit apparaat</span>' : ''}<div class="muted small">${esc(d.display_name || '')} · gekoppeld ${fdate(String(d.created_at).slice(0, 10))}</div></div>
      <div class="member-meta"><div class="muted small">laatst gebruikt: ${ago(d.last_seen)}</div>${d.current ? '' : `<button class="btn small ghost danger-text" data-action="device-remove" data-id="${d.id}" data-name="${esc((d.display_name || '') + ' · ' + (d.name || ''))}">Verwijderen</button>`}</div>
    </div>`).join('')}</div>`}
  </section>`;
}

let integ = null; // status van koppelingen
// Het Gmail-script meldt zich elke 15 minuten; na een uur stilte klopt er iets niet
const gmailStale = () => !!integ?.gmail?.connected && Date.now() - new Date(integ.gmail.updated_at).getTime() > 60 * 60e3;
const GMAIL_STALE_HTML = `<div class="banner warn">Het Gmail-script heeft al meer dan een uur niets van zich laten horen, dus nieuwe mails komen niet binnen. Open <b>script.google.com</b> → je LUMAR-project → links het <b>wekker-icoon (Triggers)</b>. Staat daar geen trigger voor <code>lumarSync</code>, kies dan bovenaan de functie <b>installeer</b> en klik op <b>Uitvoeren</b>. Kijk bij <b>Uitvoeringen</b> of er een foutmelding staat.</div>`;
async function loadIntegrations() {
  if (store.mode !== 'cloud') { integ = { unavailable: true }; return; }
  try { const rows = await store.rpc('integration_status'); integ = Object.fromEntries((rows || []).map(r => [r.provider, r])); }
  catch { integ = { unavailable: true }; return; }
  checkIntegrationHealth();
}
// Een koppeling kan 'gekoppeld' lijken terwijl de dienst de toegang heeft ingetrokken: echt even proberen
let healthWarned = false;
async function checkIntegrationHealth() {
  if (!integ?.onedrive?.connected) return;
  try {
    const h = await store.invoke('lumar-integrations', { action: 'health' });
    if (integ?.onedrive) integ.onedrive.error = h?.onedrive && !h.onedrive.ok ? h.onedrive.error : null;
  } catch { return; }
  const broken = integErrors();
  if (broken.length && !healthWarned) { healthWarned = true; toast(`${broken.map(b => b.name).join(' en ')} werkt niet meer. Kijk bij Instellingen → Koppelingen.`, 'bad'); }
  if (route.page === 'onedrive' || route.mod === 'instellingen') render();
}
const integErrors = () => [
  integ?.onedrive?.connected && integ.onedrive.error && { name: 'OneDrive', error: integ.onedrive.error },
  integ?.knab?.connected && bankState().error && { name: 'Knab', error: bankState().error, kind: bankState().error_kind },
].filter(Boolean);
let syncTimer = null;
function scheduleOneDriveSync() {
  if (!integ?.onedrive?.connected) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => store.invoke('lumar-integrations', { action: 'onedrive-sync' }).catch(e => console.warn('OneDrive', e)), 4000);
}

function settingsIntegrations() {
  const pending = !integ || integ.unavailable;
  const od = integ?.onedrive, gm = integ?.gmail;
  const status = (c, txt, err) => `<span class="chip ${err ? 'integ-bad' : c ? 'ps-posted' : ''}">${err ? '● Werkt niet' : c ? '● Gekoppeld' : '○ Niet gekoppeld'}</span>${txt ? ` <small class="muted">${esc(txt)}</small>` : ''}${err ? `<div class="banner warn integ-err">${esc(err)}</div>` : ''}`;
  const bs = bankState(), knabErr = integ?.knab?.connected && bs.error ? bs.error : '';
  return `<section class="card"><div class="card-head"><h2>Koppelingen</h2></div>
    ${pending ? '<div class="banner">De koppelingen zijn klaar in de app, maar moeten nog één keer worden aangezet in Supabase (database-update en serverfuncties). Dat doen we samen.</div>' : ''}
    <div class="integ">
      <div class="integ-row"><div><b>OneDrive</b><p class="muted">Bekijk al je OneDrive-bestanden in Documenten → OneDrive. Bonnen, documenten en logo's gaan daarnaast automatisch naar <code>LUMAR/Bonnen/&lt;jaar&gt;/&lt;kwartaal&gt;/</code>, <code>LUMAR/Documenten/</code> en <code>LUMAR/Branding/</code>.</p>${status(od?.connected, od?.account, od?.error)}</div>
        <div class="row-actions">${od?.connected && od?.error ? '<button class="btn primary" data-action="onedrive-connect">Opnieuw koppelen</button><button class="btn ghost danger-text" data-action="integ-disconnect" data-provider="onedrive">Ontkoppelen</button>' : od?.connected ? '<button class="btn" data-action="onedrive-sync">Nu synchroniseren</button><button class="btn ghost danger-text" data-action="integ-disconnect" data-provider="onedrive">Ontkoppelen</button>' : `<button class="btn primary" data-action="onedrive-connect" ${pending ? 'disabled' : ''}>Koppel OneDrive</button>`}</div></div>
      <div class="integ-row"><div><b>Gmail</b><p class="muted">Mails komen binnen onder Documenten → Mail, waar je ze als bon koppelt. Mails die je in de app verstuurt (biedingen, aanbiedingen, zoekopdrachten) gaan vanaf dit adres de deur uit.</p>${gm?.connected && !gmailCanSend() ? '<div class="banner warn">Om vanuit de app te kunnen mailen moet het Gmail-script één keer worden bijgewerkt: klik op <b>Nieuwe koppelcode</b> en volg de stappen.</div>' : ''}${outbox().filter(m => ['queued', 'sending'].includes(m.status)).length ? `<p class="small"><span class="chip warn">${outbox().filter(m => ['queued', 'sending'].includes(m.status)).length} in de wachtrij</span></p>` : ''}<label class="field inline"><span>Welke mails</span><select data-setting="gmail_scope">${options([['all', 'Alles uit de inbox (+ label LUMAR)'], ['nopromo', 'Inbox zonder Reclame en Sociaal'], ['receipts', 'Alleen bonnen, facturen en bestellingen']], S().settings.gmail_scope || 'all')}</select></label>${status(gm?.connected, gm?.connected ? `info.lumarbusiness@gmail.com · laatste contact ${ago(gm.updated_at)}` : '')}${gmailStale() ? GMAIL_STALE_HTML : ''}</div>
        <div class="row-actions">${gm?.connected ? '<button class="btn" data-action="gmail-setup">Nieuwe koppelcode</button><button class="btn ghost danger-text" data-action="integ-disconnect" data-provider="gmail">Ontkoppelen</button>' : `<button class="btn primary" data-action="gmail-setup" ${pending ? 'disabled' : ''}>Koppel Gmail</button>`}</div></div>
      <div class="integ-row"><div><b>Knab (bank)</b><p class="muted">Alleen meelezen via Enable Banking: de echte bij- en afschrijvingen komen binnen onder Financiën → Bank. Elke ±180 dagen opnieuw goedkeuren bij Knab.</p>${status(integ?.knab?.connected, integ?.knab?.account, knabErr)}</div>
        <div class="row-actions">${knabErr ? `<button class="btn primary" data-action="${bs.error_kind === 'expired' ? 'bank-connect' : 'bank-sync'}">${bs.error_kind === 'expired' ? 'Opnieuw koppelen' : 'Opnieuw proberen'}</button>` : ''}${integ?.knab?.connected ? '<button class="btn" data-go="financien/bank">Bekijken</button><button class="btn ghost danger-text" data-action="integ-disconnect" data-provider="knab">Ontkoppelen</button>' : `<button class="btn primary" data-action="bank-connect" ${pending ? 'disabled' : ''}>Koppel Knab</button>`}</div></div>
      ${['instagram', 'tiktok'].map(pv => { const x = integ?.[pv]; const nm = pv === 'instagram' ? 'Instagram' : 'TikTok';
        const txt = pv === 'instagram' ? 'Plaats posts (foto, carrousel of reel) rechtstreeks vanuit Marketing. Volgers, weergaven en likes komen vanzelf binnen onder Marketing → Statistieken.' : 'Stuur video\'s vanuit Marketing als concept naar TikTok; daar kies je geluid en plaats je hem. Volgers en weergaven komen vanzelf binnen onder Marketing → Statistieken.';
        return `<div class="integ-row"><div><b>${nm}</b><p class="muted">${txt}</p>${status(x?.connected, x?.account)}</div>
        <div class="row-actions">${x?.connected ? `<button class="btn" data-go="marketing/${pv}">Bekijken</button><button class="btn ghost danger-text" data-action="integ-disconnect" data-provider="${pv}">Ontkoppelen</button>` : `<button class="btn primary" data-action="social-connect" data-provider="${pv}" ${pending ? 'disabled' : ''}>Koppel ${nm}</button>`}</div></div>`; }).join('')}
    </div></section>`;
}

const GMAIL_SCRIPT = (secret) => `// LUMAR – mail uit Gmail naar de LUMAR-app (Documenten → Mail) en mails vanuit de app versturen (versie 3)
// Welke mails worden meegenomen stel je in de app in: Instellingen → Koppelingen.
const LUMAR_URL = '${config.SUPABASE_URL}/functions/v1/lumar-gmail-inbox';
const LUMAR_CODE = '${secret}';

function stuur(data) {
  return UrlFetchApp.fetch(LUMAR_URL, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify(Object.assign({ code: LUMAR_CODE }, data)) });
}

// Mails die in de app op "Versturen" zijn gezet, verzenden vanaf dit Gmail-adres (elke minuut)
function lumarOutbox() {
  const r = stuur({ outbox: true, v: 3 });
  if (r.getResponseCode() !== 200) { console.log(r.getContentText()); return; }
  const mails = JSON.parse(r.getContentText()).mails || [];
  if (!mails.length) return;
  const klaar = mails.map(m => {
    try {
      const html = m.body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/(https?:\\/\\/[^\\s]+)/g, '<a href="$1">$1</a>').replace(/\\n/g, '<br>');
      GmailApp.sendEmail(m.to, m.subject, m.body, { name: 'LUMAR Watches', htmlBody: m.html || ('<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#14130f">' + html + '</div>') });
      return { id: m.id, ok: true };
    } catch (e) { return { id: m.id, ok: false, error: String(e && e.message || e).slice(0, 300) }; }
  });
  stuur({ sent: klaar });
}

function lumarSync() {
  const props = PropertiesService.getScriptProperties();
  const cfgRes = stuur({ config: true, v: 3 });
  if (cfgRes.getResponseCode() !== 200) { console.log(cfgRes.getContentText()); return; }
  const cfg = JSON.parse(cfgRes.getContentText());
  const start = Date.now();
  const laatste = Number(props.getProperty('laatste') || 0);
  const vanaf = laatste ? Math.floor(laatste / 1000) - 900 : Math.floor(start / 1000) - cfg.days * 86400;
  let offset = 0, klaar = false;
  while (Date.now() - start < 4 * 60 * 1000) {
    const threads = GmailApp.search(cfg.query + ' after:' + vanaf, offset, 20);
    if (!threads.length) { klaar = true; break; }
    for (const t of threads) {
      const berichten = t.getMessages().filter(m => m.getDate().getTime() / 1000 >= vanaf).map(m => ({
        id: m.getId(), subject: m.getSubject(), from: m.getFrom(), date: m.getDate().toISOString(),
        body: m.getPlainBody().slice(0, 20000),
        attachments: m.getAttachments({ includeInlineImages: false }).filter(a => a.getSize() < 8000000)
          .map(a => ({ name: a.getName(), mime: a.getContentType(), base64: Utilities.base64Encode(a.getBytes()) })),
      }));
      if (!berichten.length) continue;
      const r = stuur({ messages: berichten });
      if (r.getResponseCode() !== 200) { console.log(r.getContentText()); return; }
    }
    offset += threads.length;
  }
  if (klaar) props.setProperty('laatste', String(start));
}

function installeer() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('lumarSync').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('lumarOutbox').timeBased().everyMinutes(1).create();
  PropertiesService.getScriptProperties().deleteProperty('laatste');
  lumarOutbox();
  lumarSync();
}
`;

async function gmailSetup() {
  const res = await store.invoke('lumar-integrations', { action: 'gmail-secret' });
  const code = GMAIL_SCRIPT(res.secret);
  const dlg = openDialog(`<div class="modal-body wide"><header><div><div class="eyebrow">Koppelen</div><h2>Gmail koppelen</h2></div><button class="x" data-close>×</button></header>
    <ol class="steps">
      <li>Log in op Gmail met <b>info.lumarbusiness@gmail.com</b> en ga naar <b>script.google.com</b> → <b>Nieuw project</b>.</li>
      <li>Open het bestaande project (of maak een nieuw project), selecteer alle code, verwijder die en plak de code hieronder erin (knop <b>Kopiëren</b>). Klik op 💾 opslaan.</li>
      <li>Kies bovenaan de functie <b>installeer</b> en klik op <b>Uitvoeren</b>. Geef toestemming (Geavanceerd → Ga naar project).</li>
      <li>Klaar: elke 15 minuten komen nieuwe mails binnen onder Documenten → Mail (de eerste keer van de afgelopen 30 dagen), en mails die je in de app verstuurt gaan binnen een minuut de deur uit vanaf info.lumarbusiness@gmail.com. Ze staan daarna ook in Gmail bij <b>Verzonden</b>.</li>
    </ol>
    <p class="muted">Deze code bevat een geheime sleutel en is alleen nu zichtbaar. Maak je later een nieuwe code, dan werkt de oude niet meer.</p>
    <textarea class="code" readonly rows="14">${esc(code)}</textarea>
    <footer><button class="btn primary" data-copy>Kopiëren</button><button class="btn" data-close>Sluiten</button></footer></div>`);
  $('[data-copy]', dlg).onclick = async () => { await navigator.clipboard.writeText(code); toast('Code gekopieerd'); };
  await loadIntegrations(); render();
}

// Mail-inbox: bijlagen koppelen als bon
const mailFiles = m => [...(m.attachments || []), ...(m.body_path ? [{ path: m.body_path, name: 'E-mail (tekst)', mime: 'text/plain' }] : [])];
// Mailtekst leesbaar maken: geen lange links, geen [image: …]-plaatshouders
function cleanMail(text, oneLine = false) {
  let t = String(text || '')
    .replace(/\[image:[^\]]*\]/gi, '')
    .replace(/<\s*(?:https?:\/\/|mailto:)[^>]*>/gi, '')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]+/g, ' ');
  if (oneLine) return t.replace(/\s+/g, ' ').trim();
  return t.split('\n').map(l => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const mailSender = from => { const m = String(from || '').match(/^\s*"?([^"<]+?)"?\s*</); return (m ? m[1] : String(from || '')).trim(); };

// Waar is een mail aan gekoppeld? (null = gekoppeld item bestaat niet meer)
function mailTarget(m) {
  if (!m.linked) return undefined;
  const [table, rid] = String(m.linked).split(':');
  const rec = receiptRecords(S()).find(r => r.table === table && r.id === rid);
  if (rec) return { ...rec, label: `${rec.kind}: ${rec.description} · ${euro(rec.amount)} · ${fdate(rec.date)}` };
  const w = table === 'watches' && watchById(rid);
  if (w) return { table, id: rid, label: `Horloge: ${wname(w)}` };
  return null;
}
async function unlinkMail(id, quiet = false) {
  const m = itemById(id); if (!m) return;
  const t = m.linked ? String(m.linked).split(':') : null;
  if (t && mailTarget(m)) { const rec = (S()[t[0]] || []).find(x => x.id === t[1]); if (rec && rec.receipt_path && rec.receipt_path === m.linked_file) await store.update(t[0], t[1], { receipt_path: null }); }
  await saveItem('mail', id, { status: 'new', linked: null, linked_file: null });
  if (!quiet) toast('Mail ontkoppeld');
}
// Na verwijderen van een inkoop/uitgave: mails die daaraan hingen weer losmaken
async function cleanupMailLinks() {
  for (const m of items('mail')) if (m.status === 'linked' && m.linked && mailTarget(m) === null) await saveItem('mail', m.id, { status: 'new', linked: null, linked_file: null });
}

async function openMail(id) {
  const m = itemById(id);
  const files = mailFiles(m).filter(f => f.mime !== 'text/plain');
  const dlg = openDialog(`<div class="modal-body wide"><header><div><div class="eyebrow">${esc(m.from || '')}</div><h2>${esc(m.subject || '(geen onderwerp)')}</h2><small class="muted">${new Date(m.date).toLocaleString('nl-NL', { dateStyle: 'long', timeStyle: 'short' })}</small></div><button class="x" data-close>×</button></header>
    ${m.amounts?.length ? `<div class="linked">${m.amounts.map(a => `<span class="chip">${euro(a)}</span>`).join('')}</div>` : ''}
    ${files.length ? `<div class="linked" style="margin-top:8px">${files.map(a => `<button class="chip" data-action="file" data-path="${esc(a.path)}">📎 ${esc(a.name)}</button>`).join('')}</div>` : ''}
    <pre class="mail-body">${esc(cleanMail(m.snippet))}…</pre>
    ${m.status === 'linked' ? (t => `<div class="banner link-banner">${t ? `✓ Gekoppeld aan <b>${esc(t.label)}</b>` : t === null ? '⚠︎ Gekoppeld aan iets dat inmiddels verwijderd is' : '✓ Gekoppeld'}</div>`)(mailTarget(m)) : ''}
    <footer class="actions">${(m.status || 'new') === 'new' ? `<button class="btn primary" data-action="mail-scan" data-id="${id}">✨ Inkoop maken van deze bon</button><button class="btn" data-action="mail-link" data-id="${id}">Koppelen als bon</button><button class="btn" data-action="mail-expense" data-id="${id}">Nieuwe uitgave</button><button class="btn" data-action="mail-ignore" data-id="${id}">Negeren</button>`
      : m.status === 'linked' ? `${(t => t && t.table !== 'expenses' ? `<button class="btn" data-action="mail-goto" data-id="${id}">Bekijken</button>` : t ? `<button class="btn" data-action="mail-goto" data-id="${id}">Uitgave openen</button>` : '')(mailTarget(m))}<button class="btn danger-text" data-action="mail-unlink" data-id="${id}">Ontkoppelen</button>`
      : `<span class="chip">Genegeerd</span><button class="btn" data-action="mail-reset" data-id="${id}">Terugzetten</button>`}</footer></div>`, 'detail');
  if (m.body_path) {
    try { const url = await store.fileUrl(m.body_path); const txt = url.startsWith('data:') ? atob(url.split(',')[1]) : await (await fetch(url)).text(); $('.mail-body', dlg).textContent = cleanMail(txt.replace(/^Van:.*\n.*\n.*\n\n/, '')); }
    catch { /* laat het fragment staan */ }
  }
}

function linkMailForm(id) {
  const m = itemById(id), files = mailFiles(m);
  const recs = receiptRecords(S());
  // Welke inkopen/uitgaven hebben al een mail? (los van of er een bon/pdf is)
  const mailOf = new Map(items('mail').filter(x => x.id !== id && x.linked).map(x => [x.linked, x]));
  const key = r => `${r.table}:${r.id}`;
  const open = recs.filter(r => !r.path), rest = recs.filter(r => r.path).sort((a, b) => (mailOf.has(key(a)) - mailOf.has(key(b))) || String(b.date).localeCompare(String(a.date)));
  const label = r => `${fdate(r.date)} · ${r.description} · ${euro(r.amount)}`;
  const note = r => { const ml = mailOf.get(key(r)); return ml ? ` (mail al gekoppeld: ${String(ml.subject || 'zonder onderwerp').slice(0, 40)})` : r.path ? ' (bon aanwezig, nog geen mail)' : ''; };
  openForm({
    eyebrow: 'Mail koppelen', title: m.subject || '(geen onderwerp)',
    intro: `${esc(m.from || '')}${m.amounts?.length ? ` · bedragen in de mail: ${m.amounts.map(a => euro(a)).join(', ')}` : ''}`,
    fields: [
      { name: 'file', label: 'Welk bestand is de bon?', type: 'select', wide: true, options: files.map((f, i) => [i, f.mime === 'text/plain' ? `${f.name} (tekst van de mail)` : f.name]), value: String(Math.max(0, files.findIndex(f => f.mime !== 'text/plain'))) },
      { name: 'target', label: 'Koppelen aan', type: 'select', wide: true, options: [['', '— kies een inkoop of uitgave —'], ...open.map(r => [key(r), '⚠︎ ' + label(r) + (mailOf.has(key(r)) ? note(r) : ' (geen bon)')]), ...rest.map(r => [key(r), (mailOf.has(key(r)) ? '✓ ' : '') + label(r) + note(r)])] },
      { name: 'mailwarn', type: 'html', wide: true, show: d => mailOf.has(d.target), html: '<div class="banner warn">Aan deze inkoop of uitgave hangt al een andere mail. Koppel je deze ook, dan hangen er twee mails aan.</div>' },
      { name: 'keep', label: 'Deze inkoop of uitgave heeft al een bon', type: 'select', wide: true, show: d => rest.some(r => `${r.table}:${r.id}` === d.target),
        options: [['keep', 'Bestaande bon houden, mail er alleen aan koppelen'], ['replace', 'Bestaande bon vervangen door dit bestand uit de mail']] },
    ],
    submit: 'Koppelen',
    onSubmit: async d => {
      if (!d.target) { toast('Kies waar de bon bij hoort', 'bad'); return false; }
      const [table, rid] = d.target.split(':');
      const f = files[+d.file];
      const hasBon = rest.some(r => `${r.table}:${r.id}` === d.target);
      if (hasBon && d.keep !== 'replace') {
        // bestaande bon (bijv. de pdf) blijft staan; de mail wordt alleen gekoppeld
        await saveItem('mail', id, { status: 'linked', linked: d.target, linked_file: null });
        toast('Mail gekoppeld, bestaande bon blijft staan'); return;
      }
      await store.update(table, rid, { receipt_path: f.path });
      await saveItem('mail', id, { status: 'linked', linked: d.target, linked_file: f.path });
      toast('Bon gekoppeld'); scheduleOneDriveSync();
    },
  });
}

Object.assign(pages, {
  vat() {
    const st = S(), cq = curQuarter();
    // Standaard: vorig kwartaal zolang de deadline daarvan nog niet voorbij is, anders het huidige
    const prev = cq.q === 1 ? { y: cq.y - 1, q: 4 } : { y: cq.y, q: cq.q - 1 };
    const def = today() <= vatReturn(st, prev.y, prev.q).deadline ? prev : cq;
    const yy = +(ui.vatYear || def.y), q = +(ui.vatQ || def.q);
    const v = vatReturn(st, yy, q);
    const daysLeft = daysBetween(today(), v.deadline);
    const years = [...new Set([cq.y, cq.y - 1, ...st.watches.filter(w => w.sale_date).map(w => +w.sale_date.slice(0, 4))])].sort((a, b) => b - a);
    if (!vatOn(st.settings)) return head('Btw-aangifte') + `<div class="banner">${isOfficial(st.settings) ? 'De btw-berekening staat uit (bijvoorbeeld omdat jullie de kleineondernemersregeling gebruiken). Zet hem aan bij Instellingen als jullie btw moeten afdragen.' : 'Jullie zijn nog geen officieel bedrijf, dus er wordt geen btw berekend. Zodra jullie ingeschreven zijn bij de KvK, zet je dit om bij <a class="link" data-go="instellingen/set-business">Instellingen → Bedrijfsvorm</a>.'}</div>`;
    const state = v.vat <= 0 ? ['ok', 'Niets af te dragen in dit kwartaal. Doe wel aangifte (met € 0) als de Belastingdienst die heeft klaargezet.'] : v.open <= 0.005 ? ['ok', `Afgedragen: ${euro(v.paid)}. Dit kwartaal is klaar.`] : today() <= v.to ? ['', `Het kwartaal loopt nog. Tot nu toe ${euro(v.vat)} btw.`] : daysLeft < 0 ? ['bad', `De deadline (${fdate(v.deadline)}) is ${-daysLeft} dagen verstreken. Nog af te dragen: ${euro(v.open)}.`] : ['bad', `Nog ${daysLeft} dagen: aangifte en betaling uiterlijk ${fdate(v.deadline)}. Nog af te dragen: ${euro(v.open)}.`];
    return head('Btw-aangifte', 'Per kwartaal, volgens de margeregeling. Aangifte doe je in Mijn Belastingdienst Zakelijk.', `<select class="period" data-uikey="vatYear">${options(years.map(x => [x, x]), yy)}</select>`) + `
      <div class="toolbar"><div class="tabs">${[1, 2, 3, 4].map(k => `<button class="${k === q ? 'on' : ''}" data-action="set-ui" data-key="vatQ" data-value="${k}">K${k} <small>${fdate(vatReturn(st, yy, k).deadline)}</small></button>`).join('')}</div></div>
      <div class="check-banner big ${state[0]}">${state[1]}</div>
      <section class="cols">
        <div class="card"><div class="card-head"><h2>Invullen bij de aangifte</h2><span class="badge">K${q} ${yy}</span></div><div class="statement">
          <div class="statement-row"><span>Rubriek 1a · omzet (winstmarges excl. btw)</span><b>${euro(v.omzet)}</b></div>
          <div class="statement-row"><span>Rubriek 1a · btw</span><b>${euro(v.vat)}</b></div>
          <div class="statement-row"><span>Overige rubrieken</span><b>€ 0</b></div>
          <div class="statement-row total"><span>Te betalen (rubriek 5)</span><b>${euro(v.vat)}</b></div></div>
          <p class="muted small-note">In de aangifte vul je hele euro's in. Bij de margeregeling geef je in rubriek 1a de winstmarge zonder btw op en daarnaast de btw. Een negatieve marge (verlies op een horloge) mag je niet aftrekken van andere horloges${v.negatives ? ` — dit kwartaal ${v.negatives}×` : ''}. Btw die jullie zelf betalen op zakelijke kosten (voorbelasting, rubriek 5b) houdt de app nog niet bij: vraag je boekhouder hoe je die meeneemt.</p>
        </div>
        <div class="card"><div class="card-head"><h2>Betaling</h2></div><div class="statement">
          <div class="statement-row"><span>Btw dit kwartaal</span><b>${euro(v.vat)}</b></div>
          <div class="statement-row"><span>Al afgedragen</span><b>− ${euro(v.paid)}</b></div>
          <div class="statement-row total"><span>Nog te betalen</span><b class="${v.open > 0.005 ? 'bad' : 'good'}">${euro(Math.max(0, v.open))}</b></div></div>
          ${v.open > 0.005 && today() > v.to ? `<p><button class="btn primary" data-action="vat-pay" data-y="${yy}" data-q="${q}">Betaling aan Belastingdienst boeken</button></p>` : ''}
          <p class="muted small-note">Uiterste datum aangifte én betaling: <b>${fdate(v.deadline)}</b> (laatste dag van de maand na het kwartaal). Boek de betaling hier pas als het geld echt is overgemaakt.</p>
        </div>
      </section>
      <section class="card flush"><div class="card-head pad"><h2>Verkochte horloges in K${q} ${yy}</h2></div>
        ${v.rows.length ? `<table class="table"><thead><tr><th>Datum</th><th>Horloge</th><th class="r">Inkoopprijs</th><th class="r">Verkoopprijs</th><th class="r">Marge</th><th class="r">Marge excl. btw</th><th class="r">Btw</th></tr></thead><tbody>${v.rows.map(r => `<tr data-action="watch" data-id="${r.id}"><td>${fdate(r.date)}</td><td><b>${esc(r.name)}</b></td><td class="r">${euro(r.purchase)}</td><td class="r">${euro(r.sale)}</td><td class="r">${signed(r.margin)}</td><td class="r">${euro(r.marginExcl)}</td><td class="r">${euro(r.vat)}</td></tr>`).join('')}
          <tr class="sum"><td></td><td><b>Totaal</b></td><td></td><td></td><td></td><td class="r"><b>${euro(v.omzet)}</b></td><td class="r"><b>${euro(v.vat)}</b></td></tr></tbody></table>` : empty('Geen verkopen onder de margeregeling in dit kwartaal.')}
        ${v.noScheme ? `<p class="muted pad">${v.noScheme} verkocht horloge(s) staan op "Geen btw" en tellen hier niet mee.</p>` : ''}
      </section>`;
  },

  tax() {
    const st = S(), cy = +today().slice(0, 4), y = +(ui.taxYear || cy), t = taxYear(y);
    if (!isOfficial(st.settings)) return head('Belastingen') + `<div class="banner">Jullie zijn nog geen officieel bedrijf, dus de app rekent geen inkomstenbelasting of ondernemersaftrek uit. Zodra jullie ingeschreven zijn bij de KvK, zet je dit om bij <a class="link" data-go="instellingen/set-business">Instellingen → Bedrijfsvorm</a>.</div>`;
    const pot = taxPot(st, y), bal = bankBalance(st);
    const years = [...new Set([cy, cy - 1])];
    return head('Belastingen', 'Belastingpotje en een indicatie van de inkomstenbelasting per vennoot.', `<select class="period" data-uikey="taxYear">${options(years.map(x => [x, x]), y)}</select>`) + `
      <section class="stats">${stat('Belastingpotje', euro(pot.total), 'opzij zetten voor btw + inkomstenbelasting', '', () => sLines([['Btw nog af te dragen', euro(pot.vat)], ...pot.perPartner.map(p => [`Reserve inkomstenbelasting ${esc(p.partner)}`, euro(p.reserve)]), ['Belastingpotje', euro(pot.total), 'total']]))}${stat('Btw nog af te dragen', euro(pot.vat), '', 'data-go="financien/vat"', () => `<p class="muted">Btw over de marge van verkochte horloges, min wat al is betaald. Per kwartaal zie je het bij Btw.</p>`)}${stat(`Reserve inkomstenbelasting ${y}`, euro(pot.ib), `${pot.perPartner[0]?.reservePct ?? 35}% van de belastbare winst`, '', () => sLines([...pot.perPartner.map(p => [`${esc(p.partner)} · winstaandeel ${euro(p.profit)}`, euro(p.reserve)]), ['Totaal', euro(pot.ib), 'total']]) + `<p class="muted small">Dit is een indicatie, geen aanslag.</p>`)}${stat('Vrij besteedbaar', signed(bal - pot.total), 'banksaldo min belastingpotje', '', () => sLines([['Banksaldo', euro(bal)], ['− Belastingpotje', euro(pot.total)], ['Vrij besteedbaar', signed(bal - pot.total), 'total']]))}</section>
      <section class="cols">${pot.perPartner.map(p => `<div class="card"><div class="card-head"><h2>${esc(p.partner)}</h2><span class="badge">${y}</span></div><div class="statement">
        <div class="statement-row"><span>Winstaandeel</span><b>${signed(p.profit)}</b></div>
        <div class="statement-row"><span>Uren (urencriterium ${t.hours})</span><b class="${p.meetsHours ? 'good' : ''}">${Math.round(p.hours)} uur ${p.meetsHours ? '✓' : ''}</b></div>
        ${progress(p.hours, t.hours)}
        <div class="statement-row"><span>Zelfstandigenaftrek ${p.meetsHours ? '' : '(alleen met urencriterium)'}</span><b>− ${euro(p.selfEmployed)}</b></div>
        <div class="statement-row"><span>Startersaftrek</span><b>− ${euro(p.starter)}</b></div>
        <div class="statement-row"><span>Mkb-winstvrijstelling (${t.mkb}%)</span><b>− ${euro(p.mkb)}</b></div>
        <div class="statement-row sub"><span>Belastbare winst</span><b>${euro(p.taxable)}</b></div>
        <div class="statement-row total"><span>Reserve (${p.reservePct}%)</span><b>${euro(p.reserve)}</b></div></div></div>`).join('')}</section>
      <section class="card"><div class="card-head"><h2>Goed om te weten</h2></div><ul class="plain">
        <li>In een vof doet ieder van jullie <b>zelf</b> aangifte inkomstenbelasting over het eigen winstaandeel.</li>
        <li>Bedragen ${y}: zelfstandigenaftrek ${euro(t.selfEmployed)}, startersaftrek ${euro(t.starter)} (alleen met recht op zelfstandigenaftrek, maximaal 3× in de eerste 5 jaar), mkb-winstvrijstelling ${t.mkb}% (ook zonder urencriterium).</li>
        <li>Urencriterium: minimaal ${t.hours} uur per jaar per persoon. Schrijf je uren bij in <a class="link" data-go="taken/hours">Taken → Uren</a>.</li>
        <li>Dit is een <b>indicatie</b>: ander inkomen, heffingskortingen, de inkomensafhankelijke bijdrage Zvw en de werkelijke tarieven zijn niet meegerekend. Pas het reservepercentage aan bij Instellingen en laat de aangifte controleren door een boekhouder.</li>
      </ul></section>`;
  },

  hours() {
    const all = items('hours'), y = +today().slice(0, 4), f = ui.hoursPerson, t = taxYear(y);
    const totals = hoursByPerson(S().items || [], y);
    const list = all.filter(h => f === 'all' || h.person === f).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const daysIn = daysBetween(`${y}-01-01`, today()) + 1, pace = Math.round(t.hours * daysIn / 365);
    return head('Uren', `Urenregistratie ${y} voor het urencriterium (${t.hours} uur per persoon).`, '<button class="btn primary" data-action="hours-add">＋ Uren</button>') + itemsBanner() + `
      <section class="cols">${partners().map(p => `<div class="card"><div class="card-head"><h2>${esc(p)}</h2><b>${Math.round(totals[p] || 0)} / ${t.hours} uur</b></div>${progress(totals[p] || 0, t.hours)}<p class="muted small-note">${(totals[p] || 0) >= pace ? 'Op schema' : `Achter op schema: rond deze datum zou je op ±${pace} uur moeten zitten`}.</p></div>`).join('')}</section>
      <div class="toolbar">${tabsHtml('hoursPerson', [['all', 'Iedereen'], ...partners().map(p => [p, p])])}</div>
      ${list.length ? `<div class="card flush"><table class="table"><thead><tr><th>Datum</th><th>Wie</th><th>Soort werk</th><th>Omschrijving</th><th class="r">Uren</th></tr></thead><tbody>${list.slice(0, 300).map(h => `<tr data-action="edit-hours" data-id="${h.id}"><td>${fdate(h.date)}</td><td>${esc(h.person)}</td><td>${esc(h.activity)}</td><td>${esc(h.note || '')}</td><td class="r"><b>${String(h.hours).replace('.', ',')}</b></td></tr>`).join('')}</tbody></table></div>` : empty('Nog geen uren geschreven.', '<button class="btn primary" data-action="hours-add">＋ Eerste uren</button>')}`;
  },

  instagram() {
    const con = integ?.instagram?.connected;
    if (con && !social.data && !social.loading) loadSocial();
    const btns = `${con ? `<button class="btn" data-action="social-refresh" ${social.loading ? 'disabled' : ''}>${social.loading ? 'Bijwerken…' : '↻ Bijwerken'}</button>` : ''}<button class="btn primary" data-action="ig-new">＋ Nieuwe post</button>`;
    const intro = 'Jullie Instagram-account: volgers, posts en wat er nog klaarstaat. Plaatsen gaat rechtstreeks vanuit de app; de cijfers worden automatisch opgehaald.';
    if (!integ) return head('Instagram', intro, btns) + '<div class="banner">Laden…</div>';
    if (!con) return head('Instagram', intro, btns) + `<div class="banner">Instagram is nog niet gekoppeld. Dat doe je bij <a class="link" data-go="instellingen/set-integrations">Instellingen → Koppelingen</a>.</div>`;
    const ig = social.data?.instagram, prof = ig?.profile, media = ig?.media || [];
    const fmt = x => n(x).toLocaleString('nl-NL');
    const snaps = items('socialstat').filter(x => x.ig_followers != null).sort((a, b) => a.date.localeCompare(b.date));
    const base = snaps.find(x => x.date >= addDays(today(), -30)) || snaps[0];
    const growth = prof?.followers_count != null && base && base.date < today() ? `${prof.followers_count - base.ig_followers >= 0 ? '+' : ''}${fmt(prof.followers_count - base.ig_followers)} sinds ${fdate(base.date)}` : 'groei zie je na een paar dagen';
    const views = media.reduce((a, m) => a + igViews(m), 0), likes = media.reduce((a, m) => a + n(m.like_count), 0);
    const waiting = items('post').filter(p => p.channel === 'Instagram' && p.status !== 'posted').sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')));
    const postOf = id => items('post').find(p => p.ig_id === id);
    const kind = m => m.media_product_type === 'REELS' ? 'Reel' : m.media_type === 'CAROUSEL_ALBUM' ? 'Carrousel' : m.media_type === 'VIDEO' ? 'Video' : 'Foto';
    return head('Instagram', intro, btns) + itemsBanner() +
      (ig?.error ? `<div class="banner">Instagram gaf een fout: ${esc(ig.error)}</div>` : '') +
      (!ig && social.loading ? '<div class="banner">Cijfers van Instagram ophalen…</div>' : '') +
      (prof ? `<section class="stats">${stat(`Volgers · @${esc(prof.username || '')}`, fmt(prof.followers_count), growth, '', () => followHist(snaps, 'ig_followers', fmt))}${stat('Posts', fmt(prof.media_count), 'in totaal op het account', '', () => topMedia(media.map(m => ({ title: (m.caption || kind(m)).split('\n')[0], date: String(m.timestamp || '').slice(0, 10), url: m.permalink, val: `${fmt(igViews(m))} weergaven` }))))}${stat('Weergaven', fmt(views), `laatste ${media.length} posts`, '', () => topMedia([...media].sort((a, b) => igViews(b) - igViews(a)).map(m => ({ title: (m.caption || kind(m)).split('\n')[0], date: String(m.timestamp || '').slice(0, 10), url: m.permalink, val: fmt(igViews(m)) }))))}${stat('Likes', fmt(likes), `laatste ${media.length} posts`, '', () => topMedia([...media].sort((a, b) => n(b.like_count) - n(a.like_count)).map(m => ({ title: (m.caption || kind(m)).split('\n')[0], date: String(m.timestamp || '').slice(0, 10), url: m.permalink, val: `♥ ${fmt(m.like_count)}` }))))}</section>` : '') + `
      <div class="card"><div class="card-head"><h2>Klaar om te plaatsen</h2><small class="muted">${waiting.length}</small></div>
        ${waiting.length ? `<ul class="list">${waiting.map(p => `<li data-action="edit-post" data-id="${p.id}"><div><b>${esc(p.title)}</b><small>${p.date ? fdate(p.date) : 'geen datum'}${p.watch_id && watchById(p.watch_id) ? ' · ' + esc(wname(watchById(p.watch_id))) : ''}${p.media?.length ? ` · ${p.media.length} ${p.media.length === 1 ? 'bestand' : 'bestanden'}` : ' · nog geen foto of video'}</small></div><span class="chip ps-${p.status}">${postLabel(p.status)}</span></li>`).join('')}</ul>` : `<p class="muted">Niets klaargezet. Klik op <b>＋ Nieuwe post</b>, kies je foto's (tot 10, als carrousel) of een video, schrijf je tekst en vink <b>Nu plaatsen op Instagram</b> aan. Of sla hem op zonder vinkje om later te plaatsen.</p>`}
      </div>
      <div class="card flush"><div class="card-head pad"><h2>Posts op Instagram</h2><small class="muted">${social.at ? 'bijgewerkt ' + social.at.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) : ''}</small></div>
        ${media.length ? `<div class="tt-grid ig-grid">${media.map(m => { const p = postOf(m.id); const img = m.media_type === 'VIDEO' ? m.thumbnail_url : m.media_url; return `<a class="tt-card" href="${esc(m.permalink || '#')}" target="_blank" rel="noopener">
          <div class="tt-cover ig-cover">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span class="ig-kind">${kind(m)}</span>${m.views != null || m.reach != null ? `<span class="tt-views">▶ ${fmt(igViews(m))}</span>` : ''}</div>
          <div class="tt-body"><b>${esc((m.caption || kind(m)).split('\n')[0])}</b><small class="muted">${fdate(String(m.timestamp).slice(0, 10))}${p?.watch_id && watchById(p.watch_id) ? ' · ⌚ ' + esc(wname(watchById(p.watch_id))) : ''}</small>
          <small>♥ ${fmt(m.like_count)} · 💬 ${fmt(m.comments_count)}${m.saved != null ? ` · 🔖 ${fmt(m.saved)}` : ''}</small></div></a>`; }).join('')}</div>` : empty(social.loading ? 'Laden…' : 'Nog geen posts gevonden.')}
      </div>`;
  },
  tiktok() {
    const con = integ?.tiktok?.connected;
    if (con && !social.data && !social.loading) loadSocial();
    const btns = `${con ? `<button class="btn" data-action="social-refresh" ${social.loading ? 'disabled' : ''}>${social.loading ? 'Bijwerken…' : '↻ Bijwerken'}</button>` : ''}<button class="btn primary" data-action="tt-new">＋ Nieuwe TikTok</button>`;
    const intro = 'Jullie TikTok-account: volgers, video\'s en wat er nog klaarstaat. De cijfers worden automatisch opgehaald.';
    if (!integ) return head('TikTok', intro, btns) + '<div class="banner">Laden…</div>';
    if (!con) return head('TikTok', intro, btns) + `<div class="banner">TikTok is nog niet gekoppeld. Dat doe je bij <a class="link" data-go="instellingen/set-integrations">Instellingen → Koppelingen</a>.</div>`;
    const tt = social.data?.tiktok, prof = tt?.profile, vids = tt?.videos || [];
    const fmt = x => n(x).toLocaleString('nl-NL');
    const snaps = items('socialstat').filter(x => x.tt_followers != null).sort((a, b) => a.date.localeCompare(b.date));
    const base = snaps.find(x => x.date >= addDays(today(), -30)) || snaps[0];
    const growth = prof?.follower_count != null && base && base.date < today() ? `${prof.follower_count - base.tt_followers >= 0 ? '+' : ''}${fmt(prof.follower_count - base.tt_followers)} sinds ${fdate(base.date)}` : 'groei zie je na een paar dagen';
    const views = vids.reduce((a, v) => a + n(v.view_count), 0);
    const waiting = items('post').filter(p => p.channel === 'TikTok' && p.status !== 'posted').sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')));
    const postOf = id => items('post').find(p => p.tt_id === id);
    return head('TikTok', intro, btns) + itemsBanner() +
      (tt?.error ? `<div class="banner">TikTok gaf een fout: ${esc(tt.error)}</div>` : '') +
      (!tt && social.loading ? '<div class="banner">Cijfers van TikTok ophalen…</div>' : '') +
      (prof ? `<section class="stats">${stat(`Volgers · ${esc(prof.display_name || '')}`, prof.follower_count != null ? fmt(prof.follower_count) : '—', growth, '', () => followHist(snaps, 'tt_followers', fmt))}${stat('Likes in totaal', prof.likes_count != null ? fmt(prof.likes_count) : '—', 'op al jullie video\'s', '', () => topMedia([...vids].sort((a, b) => n(b.like_count) - n(a.like_count)).map(v => ttRow(v, `♥ ${fmt(v.like_count)}`))))}${stat('Weergaven', fmt(views), `laatste ${vids.length} video's`, '', () => topMedia([...vids].sort((a, b) => n(b.view_count) - n(a.view_count)).map(v => ttRow(v, fmt(v.view_count)))))}${stat('Gem. per video', vids.length ? fmt(Math.round(views / vids.length)) : '—', 'weergaven', '', () => topMedia(vids.map(v => ttRow(v, fmt(v.view_count)))))}</section>` : '') + `
      <div class="card"><div class="card-head"><h2>Klaar om te plaatsen</h2><small class="muted">${waiting.length}</small></div>
        ${waiting.length ? `<ul class="list">${waiting.map(p => `<li data-action="edit-post" data-id="${p.id}"><div><b>${esc(p.title)}</b><small>${p.date ? fdate(p.date) : 'geen datum'}${p.watch_id && watchById(p.watch_id) ? ' · ' + esc(wname(watchById(p.watch_id))) : ''}${p.tt_publish_id ? ' · staat in je TikTok-inbox' : ''}</small></div><span class="chip ps-${p.status}">${p.tt_publish_id ? 'Concept verstuurd' : postLabel(p.status)}</span></li>`).join('')}</ul>` : `<p class="muted">Niets klaargezet. Klik op <b>＋ Nieuwe TikTok</b>: kies je video, de app zet hem als concept in TikTok, en daar kies je geluid en plaats je hem.</p>`}
      </div>
      <div class="card flush"><div class="card-head pad"><h2>Video's op TikTok</h2><small class="muted">${social.at ? 'bijgewerkt ' + social.at.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) : ''}</small></div>
        ${vids.length ? `<div class="tt-grid">${vids.map(v => { const p = postOf(v.id); return `<a class="tt-card" href="${esc(v.share_url || '#')}" target="_blank" rel="noopener">
          <div class="tt-cover">${v.cover_image_url ? `<img src="${esc(v.cover_image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span class="tt-views">▶ ${fmt(v.view_count)}</span></div>
          <div class="tt-body"><b>${esc((v.title || v.video_description || 'Video').split('\n')[0])}</b><small class="muted">${fdate(new Date(v.create_time * 1000).toISOString().slice(0, 10))}${p?.watch_id && watchById(p.watch_id) ? ' · ⌚ ' + esc(wname(watchById(p.watch_id))) : ''}</small>
          <small>♥ ${fmt(v.like_count)} · 💬 ${fmt(v.comment_count)} · ↗ ${fmt(v.share_count)}</small></div></a>`; }).join('')}</div>` : empty(social.loading ? 'Laden…' : 'Nog geen video\'s gevonden.')}
      </div>`;
  },

  inbox() {
    const all = items('mail'), f = ui.mailFilter;
    const q = (ui.mailSearch || '').toLowerCase();
    const byStatus = all.filter(m => (m.status || 'new') === f || f === 'all');
    const senders = Object.entries(byStatus.reduce((o, m) => { const k = mailSender(m.from); o[k] = (o[k] || 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'nl'));
    if (ui.mailFrom && !senders.some(([k]) => k === ui.mailFrom)) ui.mailFrom = '';
    const list = byStatus.filter(m => !ui.mailFrom || mailSender(m.from) === ui.mailFrom).filter(m => !q || `${m.subject} ${m.from} ${m.snippet}`.toLowerCase().includes(q)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const sel = ui.mailSel || (ui.mailSel = new Set());
    for (const id of [...sel]) if (!list.some(m => m.id === id)) sel.delete(id);
    const shown = list.slice(0, 200), allSel = shown.length > 0 && shown.every(m => sel.has(m.id));
    if (all.some(m => m.status === 'linked' && m.linked && mailTarget(m) === null)) setTimeout(async () => { await cleanupMailLinks(); render(); }, 0);
    const cnt = s => all.filter(m => (m.status || 'new') === s).length;
    const ready = integ?.gmail?.connected;
    return head('Mail', 'Bonnen en bevestigingen uit Gmail. Koppel ze aan een inkoop of uitgave.') + itemsBanner() + `
      ${gmailStale() ? GMAIL_STALE_HTML : ''}
      ${!ready ? `<div class="banner">Gmail is nog niet gekoppeld. Dat doe je bij <a class="link" data-go="instellingen/set-integrations">Instellingen → Koppelingen</a>.</div>` : ''}
      <div class="toolbar"><input class="search" id="mailSearch" placeholder="Zoek op onderwerp, afzender of tekst…" value="${esc(ui.mailSearch || '')}">
        <select class="sel" data-uikey="mailFrom" title="Filter op afzender"><option value="">Alle afzenders (${byStatus.length})</option>${senders.map(([k, c]) => `<option value="${esc(k)}" ${ui.mailFrom === k ? 'selected' : ''}>${esc(k)} (${c})</option>`).join('')}</select>
        ${tabsHtml('mailFilter', [['new', 'Nieuw', cnt('new')], ['linked', 'Gekoppeld', cnt('linked')], ['ignored', 'Genegeerd', cnt('ignored')], ['all', 'Alles', all.length]])}</div>
      ${list.length ? `<div class="mail-bulk ${sel.size ? 'on' : ''}"><label class="check"><input type="checkbox" data-mailall ${allSel ? 'checked' : ''}> ${sel.size ? `<b>${sel.size} geselecteerd</b>` : `Alles selecteren${ui.mailFrom ? ` van ${esc(ui.mailFrom)}` : ''}`}</label>
        ${sel.size ? `<button class="btn small" data-action="mail-bulk" data-to="ignored">Negeren</button><button class="btn small ghost" data-action="mail-bulk" data-to="new">Terug naar Nieuw</button><button class="link" data-action="mail-bulk" data-to="clear">Selectie wissen</button>` : ''}</div>
        <div class="card flush mail-list">${shown.map(m => `<div class="mail-row ${(m.status || 'new') !== 'new' ? 'done' : ''} ${sel.has(m.id) ? 'sel' : ''}" data-action="mail-open" data-id="${m.id}">
          <label class="mail-check" data-noswipe><input type="checkbox" data-mailsel="${m.id}" ${sel.has(m.id) ? 'checked' : ''}></label>
          <div class="mail-from"><button class="link-plain" data-action="mail-from" data-from="${esc(mailSender(m.from))}" title="Alleen mails van deze afzender">${esc(mailSender(m.from))}</button></div>
          <div class="mail-main"><b>${esc(m.subject || '(geen onderwerp)')}</b> <span class="muted">— ${esc(cleanMail(m.snippet, true).slice(0, 160))}</span></div>
          <div class="mail-meta">${mailFiles(m).some(f => f.mime !== 'text/plain') ? '<span title="Bijlage">📎</span>' : ''}${m.amounts?.length ? `<span class="badge">${euro(m.amounts[0])}</span>` : ''}${m.status === 'linked' ? (t => t === null ? '<span class="chip warn">koppeling weg</span>' : `<span class="chip ps-posted" title="${esc(t?.label || '')}">gekoppeld${t ? ' · ' + esc(t.kind || 'item') : ''}</span>`)(mailTarget(m)) : ''}<small>${fdate(String(m.date).slice(0, 10))}</small></div>
        </div>`).join('')}</div>${list.length > 200 ? '<p class="muted">De nieuwste 200 worden getoond. Gebruik de zoekbalk om oudere mails te vinden.</p>' : ''}` : empty(ready ? 'Geen mails in deze lijst.' : 'Nog geen mails binnengekomen.')}`;
  },
});

function postResultsHtml() {
  const posts = items('post').filter(p => p.status === 'posted');
  if (!posts.length) return '';
  const eng = p => n(p.likes) + n(p.comments) + n(p.saves);
  const byCh = CHANNELS.map(c => { const l = posts.filter(p => p.channel === c); return { c, count: l.length, views: l.reduce((a, p) => a + n(p.views), 0), eng: l.reduce((a, p) => a + eng(p), 0) }; }).filter(x => x.count);
  const top = [...posts].sort((a, b) => eng(b) - eng(a) || n(b.views) - n(a.views)).slice(0, 8);
  return `<section class="cols">
      <div class="card"><div class="card-head"><h2>Resultaat per kanaal</h2></div><table class="table compact"><thead><tr><th>Kanaal</th><th class="r">Posts</th><th class="r">Weergaven</th><th class="r">Interacties</th></tr></thead><tbody>${byCh.map(x => `<tr><td>${x.c}</td><td class="r">${x.count}</td><td class="r">${x.views.toLocaleString('nl-NL')}</td><td class="r">${x.eng.toLocaleString('nl-NL')}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><div class="card-head"><h2>Beste posts</h2></div><ul class="list">${top.map(p => `<li data-action="edit-post" data-id="${p.id}"><div><b>${esc(p.title)}</b><small>${esc(p.channel)} · ${fdate(p.date)} · ${n(p.views).toLocaleString('nl-NL')} weergaven</small></div><span>${eng(p)} ♥</span></li>`).join('')}</ul></div>
    </section>`;
}

// ───────────── Instagram & TikTok ─────────────
const social = { data: null, loading: false, at: null };
const igViews = m => n(m.views ?? m.reach);
const ttRow = (v, val) => ({ title: (v.title || v.video_description || 'Video').split('\n')[0], date: v.create_time ? new Date(v.create_time * 1000).toISOString().slice(0, 10) : '', url: v.share_url, val });
const topMedia = rows => sList(rows.map(r => sItem(r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title.slice(0, 80))}</a>` : esc(r.title.slice(0, 80)), r.date ? fdate(r.date) : '', r.val)), 'Nog geen posts.');
const followHist = (snaps, key, fmt) => { const l = snaps.slice(-10).reverse(); return l.length ? sHead('Aantal volgers per dag') + sList(l.map((x, i) => { const prev = l[i + 1], d = prev ? x[key] - prev[key] : null; return sItem(fdate(x.date), '', `${fmt(x[key])}${d ? ` <small class="${d > 0 ? 'good' : 'bad'}">${d > 0 ? '+' : ''}${fmt(d)}</small>` : ''}`); })) : '<p class="muted">De groei zie je na een paar dagen, als de app het aantal volgers vaker heeft opgehaald.</p>'; };
async function loadSocial(force = false) {
  if (social.loading || (!force && social.data)) return;
  social.loading = true; if (['tiktok', 'instagram'].includes(route.page)) render();
  try {
    const d = await store.invoke('lumar-social', { action: 'stats' });
    social.data = d; social.at = new Date();
    await syncSocialPosts(d);
    if (d.instagram?.error && integ?.instagram?.connected) toast(d.instagram.error, 'bad');
    if (d.tiktok?.error && integ?.tiktok?.connected) toast(d.tiktok.error, 'bad');
  } catch (e) { toast(e.message, 'bad'); }
  finally { social.loading = false; if (['tiktok', 'instagram'].includes(route.page)) render(); }
}
// Werk cijfers van gekoppelde posts bij en bewaar één momentopname per dag (voor de groei)
async function syncSocialPosts(d) {
  const posts = items('post');
  for (const m of d.instagram?.media || []) {
    const p = posts.find(x => x.ig_id === m.id || (m.permalink && x.url === m.permalink));
    if (!p) continue;
    const patch = { ig_id: m.id, url: m.permalink || p.url, views: igViews(m), likes: n(m.like_count), comments: n(m.comments_count), saves: n(m.saved) + n(m.shares), status: 'posted' };
    if (['views', 'likes', 'comments', 'saves', 'url', 'ig_id'].some(k => String(p[k] ?? '') !== String(patch[k] ?? '')) || p.status !== 'posted') await saveItem('post', p.id, patch);
  }
  for (const v of d.tiktok?.videos || []) {
    const day = new Date(v.create_time * 1000).toISOString().slice(0, 10);
    let p = posts.find(x => x.tt_id === v.id);
    if (!p) { const cands = posts.filter(x => x.channel === 'TikTok' && !x.tt_id && x.tt_publish_id && x.date === day); if (cands.length === 1) p = cands[0]; }
    if (!p) continue;
    const patch = { tt_id: v.id, url: v.share_url || p.url, views: n(v.view_count), likes: n(v.like_count), comments: n(v.comment_count), saves: n(v.share_count), status: 'posted' };
    if (['views', 'likes', 'comments', 'saves', 'url', 'tt_id'].some(k => String(p[k] ?? '') !== String(patch[k] ?? '')) || p.status !== 'posted') await saveItem('post', p.id, patch);
  }
  const snap = { date: today(), ig_followers: d.instagram?.profile?.followers_count ?? null, ig_posts: d.instagram?.profile?.media_count ?? null, tt_followers: d.tiktok?.profile?.follower_count ?? null, tt_likes: d.tiktok?.profile?.likes_count ?? null };
  if (snap.ig_followers === null && snap.tt_followers === null) return;
  const cur = items('socialstat').find(x => x.date === snap.date);
  if (!cur || cur.ig_followers !== snap.ig_followers || cur.tt_followers !== snap.tt_followers) await saveItem('socialstat', cur?.id, snap);
}

// ───────────── Bestanden kiezen uit OneDrive (in plaats van de verkenner van je computer) ─────────────
const odFile = el => el?.dataset?.odpath ? { __path: el.dataset.odpath, name: el.dataset.odname || 'bestand', type: el.dataset.odmime || '', size: +el.dataset.odsize || 0 } : null;
function clearOdFile(el) {
  if (!el?.dataset?.odpath) return;
  for (const k of ['odpath', 'odname', 'odmime', 'odsize']) delete el.dataset[k];
  const chip = el.closest('.field')?.querySelector('.od-chosen'); if (chip) { chip.hidden = true; chip.innerHTML = ''; }
}
function odPick({ kind = 'receipts', any = false } = {}) {
  return new Promise(resolve => {
    let stack = [{ id: '', name: 'OneDrive' }], results = null, picked = null;
    const dlg = openDialog(`<div class="modal-body odp"><header><div><div class="eyebrow">OneDrive</div><h2>${kind === 'photos' ? 'Foto kiezen' : 'Bestand kiezen'}</h2></div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header>
      <input class="search" placeholder="Zoek in OneDrive… (Enter)"><div class="crumbs"></div><ul class="odp-list"></ul></div>`, 'odp-dlg');
    dlg.addEventListener('close', () => resolve(picked));
    const okType = f => f.folder || (kind === 'photos' ? /^image\//.test(f.mime || '') || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name) : any || /^image\/|pdf/.test(f.mime || '') || /\.(pdf|heic|jpe?g|png)$/i.test(f.name));
    const draw = () => {
      const cur = stack[stack.length - 1], data = results || od.cache[cur.id];
      $('.crumbs', dlg).innerHTML = results ? '<button class="link" data-odp-back>← Terug naar mappen</button>' : stack.map((c, i) => `${i ? '<span class="muted">›</span>' : ''}<button class="link" data-odp-crumb="${i}">${esc(c.name)}</button>`).join(' ');
      if (!data) { $('.odp-list', dlg).innerHTML = '<li class="muted">Laden…</li>'; return; }
      const lm = odLinkMap();
      const items = (data.children || []).filter(okType).sort((a, b) => (b.folder - a.folder) || a.name.localeCompare(b.name, 'nl'));
      // Foto's als raster met voorbeeldfoto, mappen (en andere bestanden) als lijst erboven
      const isPic = f => !f.folder && (/^image\//.test(f.mime || '') || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
      const pics = items.filter(isPic);
      if (pics.length && (kind === 'photos' || pics.some(f => f.thumb))) {
        const tile = f => { const l = lm.get(f.id); return `<div data-odp-id="${esc(f.id)}" data-odp-name="${esc(f.name)}" title="${esc(f.name)}" style="cursor:pointer;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:var(--card, #fff);position:relative;min-width:0">
          ${f.thumb ? `<img src="${esc(f.thumb)}" loading="lazy" alt="" style="width:100%;aspect-ratio:1;object-fit:cover;display:block;background:rgba(127,127,127,.12)">` : `<div style="aspect-ratio:1;display:grid;place-items:center;font-size:28px;background:rgba(127,127,127,.12)">${fileIcon(f)}</div>`}
          ${l ? `<span title="${esc(l.map(x => x.label).join(', '))}" style="position:absolute;top:6px;right:6px;background:rgba(0,0,0,.6);color:#fff;border-radius:999px;font-size:11px;padding:2px 7px">🔗</span>` : ''}
          <small class="muted" style="display:block;padding:5px 7px;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.name)}</small></div>`; };
        const rest = items.filter(f => !isPic(f));
        $('.odp-list', dlg).innerHTML = rest.map(f => `<li data-odp-id="${esc(f.id)}" data-odp-name="${esc(f.name)}" data-odp-folder="${f.folder ? 1 : ''}"><span class="ficon">${fileIcon(f)}</span><div><b>${esc(f.name)}</b><small class="muted">${f.folder ? `${f.childCount ?? ''} items` : fileSize(f.size)}</small></div>${f.folder ? '<span class="chev">›</span>' : ''}</li>`).join('')
          + `<li style="display:block;padding:10px;cursor:default;background:none;border-bottom:0"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px">${pics.map(tile).join('')}</div></li>`;
        return;
      }
      $('.odp-list', dlg).innerHTML = items.length ? items.map(f => { const l = lm.get(f.id); return `<li data-odp-id="${esc(f.id)}" data-odp-name="${esc(f.name)}" data-odp-folder="${f.folder ? 1 : ''}"><span class="ficon">${f.thumb ? `<img src="${esc(f.thumb)}" loading="lazy" alt="" style="width:36px;height:36px;object-fit:cover;border-radius:6px;display:block">` : fileIcon(f)}</span><div><b>${esc(f.name)}</b><small class="muted">${f.folder ? `${f.childCount ?? ''} items` : `${fileSize(f.size)}${f.modified ? ' · ' + new Date(f.modified).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}`}${l ? ` · <span class="od-linked">🔗 ${esc(l.map(x => x.label).join(', '))}</span>` : ''}</small></div>${f.folder ? '<span class="chev">›</span>' : ''}</li>`; }).join('') : `<li class="muted">${results ? 'Niets gevonden.' : 'Deze map heeft geen passende bestanden.'}</li>`;
    };
    const open = async id => { draw(); if (!od.cache[id]) { try { od.cache[id] = await store.invoke('lumar-integrations', { action: 'od-list', itemId: id || undefined }); } catch (e) { toast(e.message, 'bad'); } } draw(); };
    $('.search', dlg).addEventListener('keydown', async e => {
      if (e.key !== 'Enter') return; e.preventDefault();
      const q = e.target.value.trim(); if (!q) { results = null; draw(); return; }
      results = { children: [] }; $('.odp-list', dlg).innerHTML = '<li class="muted">Zoeken…</li>';
      try { results = await store.invoke('lumar-integrations', { action: 'od-search', q }); } catch (err) { toast(err.message, 'bad'); results = null; }
      draw();
    });
    dlg.addEventListener('click', async e => {
      const t = e.target;
      if (t.closest('[data-odp-back]')) { results = null; $('.search', dlg).value = ''; draw(); return; }
      const c = t.closest('[data-odp-crumb]'); if (c) { stack = stack.slice(0, +c.dataset.odpCrumb + 1); open(stack[stack.length - 1].id); return; }
      const li = t.closest('[data-odp-id]'); if (!li) return;
      if (li.dataset.odpFolder) { results = null; stack.push({ id: li.dataset.odpId, name: li.dataset.odpName }); open(li.dataset.odpId); return; }
      li.classList.add('busy'); li.style.opacity = '.6'; li.style.pointerEvents = 'none'; li.querySelector('small').textContent = 'Ophalen uit OneDrive…';
      try { picked = await store.invoke('lumar-integrations', { action: 'od-import', itemId: li.dataset.odpId, kind, any }); picked.od_id = li.dataset.odpId; picked.thumb = li.querySelector('img')?.src || null; odRows = null; dlg.close(); }
      catch (err) { toast(err.message, 'bad'); draw(); }
    });
    loadOdLinks().then(draw).catch(() => {});
    open('');
  });
}
function setOdFile(input, f) {
  Object.assign(input.dataset, { odpath: f.path, odname: f.name, odmime: f.mime, odsize: String(f.size || 0) });
  input.value = '';
  const chip = input.closest('.field')?.querySelector('.od-chosen');
  if (chip) { chip.hidden = false; chip.innerHTML = `<span style="display:inline-flex;align-items:center;gap:8px;vertical-align:middle">${f.thumb ? `<img src="${esc(f.thumb)}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:8px;border:1px solid var(--line)">` : '☁'}<span><b>${esc(f.name)}</b> uit OneDrive <button type="button" class="link" data-odclear>wissen</button></span></span>`; }
}
// klikken op "Uit OneDrive" (vóór de label-klik die anders de verkenner opent)
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-odpick], [data-odpick-row], [data-odclear]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  if (b.matches('[data-odclear]')) { clearOdFile(b.closest('.field')?.querySelector('input[type=file]')); return; }
  if (b.matches('[data-odpick-row]')) {
    const lab = b.closest('.b-photo'), inp = $('.b-photo-in', lab);
    const f = await odPick({ kind: 'photos' }); if (!f) return;
    inp.value = ''; Object.assign(inp.dataset, { odpath: f.path, odname: f.name, odmime: f.mime, odsize: String(f.size || 0) });
    lab.classList.add('has'); lab.title = `${f.name} (OneDrive)`;
    if (f.thumb) { const sp = lab.querySelector('span'); if (sp) sp.innerHTML = `<img src="${esc(f.thumb)}" alt="" style="width:24px;height:24px;object-fit:cover;border-radius:5px;display:block">`; }
    return;
  }
  const inp = b.closest('.field')?.querySelector(`input[type=file][name="${b.dataset.odpick}"]`);
  const f = await odPick({ kind: b.dataset.kind, any: !!b.dataset.any }); if (f && inp) setOdFile(inp, f);
}, true);
document.addEventListener('change', e => { if (e.target.matches?.('input[type=file]') && e.target.files?.length) clearOdFile(e.target); }, true);
// Mail: aanvinken zonder de mail te openen
document.addEventListener('click', e => { if (e.target.closest('.mail-check, .mail-bulk label')) e.stopPropagation(); }, true);
document.addEventListener('change', e => {
  const t = e.target;
  if (t.matches?.('[data-mailsel]')) { const sel = ui.mailSel || (ui.mailSel = new Set()); t.checked ? sel.add(t.dataset.mailsel) : sel.delete(t.dataset.mailsel); render(); }
  if (t.matches?.('[data-mailall]')) { const ids = [...document.querySelectorAll('[data-mailsel]')].map(x => x.dataset.mailsel); ui.mailSel = t.checked ? new Set(ids) : new Set(); render(); }
});

// Waaraan is een OneDrive-bestand gekoppeld? (via de synchronisatie-administratie: OneDrive-id → bestand in de app → inkoop/uitgave/…)
let odRows = null; // [{path, remote_id}] uit sync_log
function pathTargets() {
  const st = S(), m = new Map(), add = (p, t) => p && (m.get(p) || m.set(p, []).get(p)).push(t);
  for (const w of st.watches) { add(w.photo_path, { label: `Foto · ${wname(w)}`, action: 'watch', id: w.id }); add(w.receipt_path, { label: `Bon · ${wname(w)}`, action: 'watch', id: w.id }); }
  for (const b of st.purchase_batches) add(b.receipt_path, { label: `Bon · bestelling${b.reference ? ' ' + b.reference : b.platform ? ' ' + b.platform : ''}`, go: 'voorraad/purchases' });
  for (const e of st.expenses) add(e.receipt_path, { label: `Bon · ${e.description || 'uitgave'}`, action: 'edit-expense', id: e.id });
  for (const it of st.items || []) {
    const d = it.data || {};
    if (it.module === 'doc' && d.path) add(d.path, { label: `Document · ${d.name || ''}`, go: 'documenten/docs' });
    if (it.module === 'brand' && d.path) add(d.path, { label: `Branding · ${d.name || ''}`, go: 'branding/brand' });
  }
  return m;
}
async function loadOdLinks(force = false) {
  if (odRows && !force) return odRows;
  odRows = await store.oneDriveLinks?.().catch(() => []) || [];
  return odRows;
}
function odLinkMap() {
  const byPath = pathTargets(), m = new Map();
  for (const r of odRows || []) for (const t of byPath.get(r.path) || []) if (r.remote_id) (m.get(r.remote_id) || m.set(r.remote_id, []).get(r.remote_id)).push(t);
  return m;
}
const odLinkBadges = (f, map = odLinkMap()) => (map.get(f.id) || []).map(t => `<button class="od-link" ${t.action ? `data-action="${t.action}" data-id="${esc(t.id)}"` : `data-action="od-goto" data-to="${t.go}"`} title="Gekoppeld aan ${esc(t.label)}">🔗 ${esc(t.label)}</button>`).join('');

// ───────────── OneDrive-verkenner ─────────────
const od = { cache: {}, loading: null, error: null, search: null };
const odCur = () => (ui.odStack ||= [{ id: '', name: 'OneDrive' }])[ui.odStack.length - 1];
async function odLoad(id, force = false) {
  if (!force && od.cache[id]) return;
  od.loading = id; od.error = null;
  try { od.cache[id] = await store.invoke('lumar-integrations', { action: 'od-list', itemId: id || undefined }); }
  catch (e) { od.error = e.message; }
  finally { od.loading = null; if (route.page === 'onedrive') render(); }
}
const fileIcon = f => f.folder ? '📁' : /pdf/i.test(f.mime || f.name) ? '📕' : /^image\//.test(f.mime || '') ? '🖼️' : /sheet|excel|\.xlsx?$|\.csv$/i.test(f.mime + f.name) ? '📊' : /word|\.docx?$/i.test(f.mime + f.name) ? '📝' : /video/.test(f.mime || '') ? '🎞️' : '📄';
const fileSize = b => b == null ? '' : b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} kB` : `${(b / 1048576).toFixed(1).replace('.', ',')} MB`;
const toBase64 = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });

async function odUpload(files) {
  const cur = odCur();
  for (const f of files) {
    if (f.size > 15 * 1048576) { toast(`${f.name} is groter dan 15 MB`, 'bad'); continue; }
    toast(`Uploaden: ${f.name}…`);
    await store.invoke('lumar-integrations', { action: 'od-upload', parentId: cur.id || null, name: f.name, mime: f.type, base64: await toBase64(f) });
  }
  toast('Geüpload naar OneDrive'); await odLoad(cur.id, true);
}

Object.assign(pages, {
  onedrive() {
    const connected = integ?.onedrive?.connected;
    if (connected && !odRows) loadOdLinks().then(() => route.page === 'onedrive' && render()).catch(() => {});
    if (!connected) return head('OneDrive', 'Bekijk en beheer jullie OneDrive-bestanden vanuit de app.') + `<div class="banner">OneDrive is nog niet gekoppeld. Dat doe je bij <a class="link" data-go="instellingen/set-integrations">Instellingen → Koppelingen</a>.</div>`;
    if (integ.onedrive.error) return head('OneDrive', 'Jullie bestanden, rechtstreeks uit OneDrive.') + `<div class="banner warn">${esc(integ.onedrive.error)} <button class="btn small primary" data-action="onedrive-connect">Opnieuw koppelen</button></div>`;
    const cur = odCur();
    const searching = od.search !== null;
    const data = searching ? od.search : od.cache[cur.id];
    if (!searching && !data && od.loading !== cur.id && !od.error) setTimeout(() => odLoad(cur.id), 0);
    const hidden = odHidden(), hiddenIds = new Set(hidden.map(h => h.id));
    const allItems = (data?.children || []).slice().sort((a, b) => (b.folder - a.folder) || a.name.localeCompare(b.name, 'nl'));
    const hiddenHere = allItems.filter(f => hiddenIds.has(f.id));
    const items = ui.odShowHidden ? allItems : allItems.filter(f => !hiddenIds.has(f.id));
    return head('OneDrive', 'Jullie bestanden, rechtstreeks uit OneDrive.', `${hidden.length ? `<button class="btn" data-action="od-hidden" title="Verborgen mappen">👁 Verborgen (${hidden.length})</button>` : ''}<button class="btn" data-action="od-refresh" title="Vernieuwen">↻</button><button class="btn" data-action="od-mkdir">＋ Map</button><label class="btn primary">⤒ Uploaden<input type="file" id="odUpload" multiple hidden></label>`) + `
      <div class="toolbar"><input class="search" id="odSearch" placeholder="Zoek in OneDrive… (Enter)" value="${esc(ui.odQuery || '')}">
        <div class="crumbs">${searching ? `<button class="link" data-action="od-clear">← Terug naar mappen</button> <span class="muted">Zoekresultaten voor "${esc(ui.odQuery)}"</span>` : ui.odStack.map((c, i) => `${i ? '<span class="muted">›</span>' : ''}<button class="link ${i === ui.odStack.length - 1 ? 'here' : ''}" data-action="od-crumb" data-i="${i}">${esc(c.name)}</button>`).join(' ')}</div></div>
      ${od.error ? `<div class="banner">${esc(od.error)}</div>` : ''}
      ${!data ? empty('Laden…') : items.length ? `<div class="card flush"><table class="table files"><thead><tr><th>Naam</th><th>Gewijzigd</th><th class="r">Grootte</th><th></th></tr></thead><tbody>
        ${items.map(f => `<tr data-action="${f.folder ? 'od-open' : 'od-file'}" data-id="${esc(f.id)}" data-name="${esc(f.name)}" class="${hiddenIds.has(f.id) ? 'od-hid' : ''}"><td><span class="ficon">${fileIcon(f)}</span><b>${esc(f.name)}</b>${hiddenIds.has(f.id) ? ' <span class="chip">verborgen</span>' : ''}${f.folder ? '' : odLinkBadges(f)}${f.folder && f.childCount != null ? ` <small class="muted">${f.childCount} items</small>` : ''}${searching && f.path ? `<br><small class="muted">${esc(decodeURIComponent(String(f.path).replace(/^\/drive\/root:?/, '') || '/'))}</small>` : ''}</td><td>${f.modified ? new Date(f.modified).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</td><td class="r">${f.folder ? '' : fileSize(f.size)}</td><td class="r">${f.folder ? `<button class="link od-eye" data-action="${hiddenIds.has(f.id) ? 'od-unhide' : 'od-hide'}" data-id="${esc(f.id)}" data-name="${esc(f.name)}" title="${hiddenIds.has(f.id) ? 'Weer tonen' : 'Verbergen in de app'}">${hiddenIds.has(f.id) ? 'Tonen' : 'Verbergen'}</button><span class="chev">›</span>` : `<button class="link" data-action="od-dl" data-id="${esc(f.id)}" title="Downloaden">⤓</button>`}</td></tr>`).join('')}
      </tbody></table></div>${hiddenHere.length && !searching ? `<p class="muted small od-hidnote">${hiddenHere.length} ${hiddenHere.length === 1 ? 'map' : 'mappen'} verborgen in deze map. <button class="link" data-action="od-toggle-hidden">${ui.odShowHidden ? 'Verborgen mappen weer verbergen' : 'Toch tonen'}</button></p>` : ''}` : empty(searching ? 'Niets gevonden.' : hiddenHere.length ? `Alle mappen hier zijn verborgen. <button class="link" data-action="od-toggle-hidden">Toch tonen</button>` : 'Deze map is leeg.')}`;
  },
});

// OneDrive-mappen verbergen (alleen in de app, voor iedereen in het team; in OneDrive zelf verandert niets)
const odHidden = () => Array.isArray(S().settings.od_hidden) ? S().settings.od_hidden : [];
async function setOdHidden(list) { await store.setSetting('od_hidden', list); render(); }
function odHiddenDialog() {
  const list = odHidden();
  const dlg = openDialog(`<div class="modal-body"><header><div><div class="eyebrow">OneDrive</div><h2>Verborgen mappen</h2></div><button type="button" class="x" data-close aria-label="Sluiten">×</button></header>
    <p class="muted">Deze mappen zie je niet in de OneDrive-verkenner van de app. In OneDrive zelf staan ze er gewoon nog.</p>
    ${list.length ? `<ul class="list">${list.map(h => `<li><span>📁 ${esc(h.name)}${h.path ? `<small class="muted"> · ${esc(h.path)}</small>` : ''}</span><button class="btn small" data-odunhide="${esc(h.id)}">Weer tonen</button></li>`).join('')}</ul>` : '<p class="muted">Er zijn geen verborgen mappen.</p>'}
    <footer class="row-actions">${list.length > 1 ? '<button type="button" class="btn ghost" data-odunhide="*">Alles weer tonen</button>' : ''}<button type="button" class="btn primary" data-close>Sluiten</button></footer></div>`, 'sheet');
  dlg.addEventListener('click', async e => {
    const b = e.target.closest('[data-odunhide]'); if (!b) return;
    await setOdHidden(b.dataset.odunhide === '*' ? [] : odHidden().filter(h => h.id !== b.dataset.odunhide));
    dlg.close(); toast('Map weer zichtbaar');
  });
}

// ───────────── Klikken ─────────────
document.addEventListener('click', async e => {
  const sb = e.target.closest('[data-stat]');
  if (sb) { openStat(sb.dataset.stat); return; }
  const nav = e.target.closest('[data-page],[data-go]');
  if (nav && !e.target.closest('dialog')) { e.preventDefault(); go(nav.dataset.page || nav.dataset.go); return; }
  if (nav && e.target.closest('dialog')) { e.target.closest('dialog').close(); go(nav.dataset.page || nav.dataset.go); return; }
  const f = e.target.closest('[data-filter]');
  if (f) { ui.stockFilter = f.dataset.filter; render(); return; }
  const a = e.target.closest('[data-action]'); if (!a) return;
  const id = a.dataset.id;
  const inDetail = a.closest('dialog.detail');
  try {
    switch (a.dataset.action) {
      case 'apps-sheet': appsSheet(); break;
      case 'scan-receipt': pickReceipt(); break;
      case 'app-update': updateApp(); break;
      case 'bank-connect': { const r = await store.invoke('lumar-bank', { action: 'connect' }); location.href = r.url; break; }
      case 'bank-sync': bankSync(); break;
      case 'bank-open': bankOpen(id); break;
      case 'bank-all': ui.bankAll = true; render(); break;
      case 'tx-ignore': await setTx(id, 'ignored'); toast('Genegeerd'); render(); break;
      case 'tx-book': txBookForm(id); break;
      case 'tx-match': {
        const t = bankTxs().find(x => x.id === id), ref = a.dataset.ref;
        if (a.dataset.kind === 'entry') { await setTx(id, `bank_entries:${ref}`); toast('Gekoppeld'); render(); break; }
        const before = new Set(S().bank_entries.map(e => e.id));
        settleForm(ref, { date: t.date, after: async () => { const e = S().bank_entries.find(x => !before.has(x.id)); if (e) await setTx(id, `bank_entries:${e.id}`); } });
        break;
      }
      case 'mail-scan': $('dialog.detail')?.close(); await scanReceipt({ mailId: id }); break;
      case 'cat-add-brand': { const v = $('#catNewBrand').value.trim(); if (!v) break; await addToCatalog(v); toast(`${v} toegevoegd`); render(); break; }
      case 'cat-add-model': { const inp = document.querySelector(`[data-cat-model="${CSS.escape(a.dataset.brand)}"]`); const v = inp?.value.trim(); if (!v) break; await addToCatalog(a.dataset.brand, v); render(); break; }
      case 'cat-del-model': { const c = catalog(); c[a.dataset.brand] = (c[a.dataset.brand] || []).filter(m => m !== a.dataset.model); await saveCatalog(c); render(); break; }
      case 'cat-del-brand': { if (!confirm(`${a.dataset.brand} met alle modellen uit de lijst halen? Bestaande horloges blijven gewoon staan.`)) break; const c = catalog(); delete c[a.dataset.brand]; await saveCatalog(c); render(); break; }
      case 'device-remove': {
        if (!confirm(`Apparaat "${a.dataset.name}" verwijderen? Het wordt direct uitgelogd en de plek komt vrij.`)) break;
        await store.rpc('remove_device', { p_id: id }); await loadDevices(); render(); toast('Apparaat verwijderd'); break;
      }
      case 'purchase': purchaseForm(); break;
      case 'hours-add': hoursForm(); break;
      case 'edit-hours': hoursForm(id); break;
      case 'vat-pay': { const v = vatReturn(S(), +a.dataset.y, +a.dataset.q); bankEntryForm({ type: 'vat_payment', amount: v.open, description: `Btw-afdracht K${v.q} ${v.year}`, reference_id: vatRef(v.year, v.q) }); break; }
      case 'mail-link': $('dialog.detail')?.close(); linkMailForm(id); break;
      case 'mail-open': await openMail(id); break;
      case 'od-goto': go(a.dataset.to); break;
      case 'od-open': ui.odStack.push({ id, name: a.dataset.name }); render(); $('#main').scrollTop = 0; break;
      case 'od-crumb': ui.odStack = ui.odStack.slice(0, +a.dataset.i + 1); render(); break;
      case 'od-refresh': odRows = null; await odLoad(odCur().id, true); toast('Vernieuwd'); break;
      case 'od-clear': od.search = null; ui.odQuery = ''; render(); break;
      case 'od-file': {
        const name = a.dataset.name || 'Bestand';
        try { const r = await store.invoke('lumar-integrations', { action: 'od-download', itemId: id }); if (r.url) viewFile({ url: r.url, name, webUrl: r.webUrl }); else if (r.webUrl) window.open(r.webUrl, '_blank'); }
        catch (err) { throw err; }
        break;
      }
      case 'od-hide': { const where = ui.odStack.map(c => c.name).join(' › '); await setOdHidden([...odHidden().filter(h => h.id !== id), { id, name: a.dataset.name, path: where }]); toast(`"${a.dataset.name}" verborgen. Terughalen kan via 👁 Verborgen.`); break; }
      case 'od-unhide': await setOdHidden(odHidden().filter(h => h.id !== id)); toast('Map weer zichtbaar'); break;
      case 'od-hidden': odHiddenDialog(); break;
      case 'od-toggle-hidden': ui.odShowHidden = !ui.odShowHidden; render(); break;
      case 'od-dl': { const win = window.open('', '_blank'); try { const r = await store.invoke('lumar-integrations', { action: 'od-download', itemId: id }); const u = a.dataset.action === 'od-dl' ? r.url : (r.webUrl || r.url); if (win && u) win.location = u; else win?.close(); } catch (err) { win?.close(); throw err; } break; }
      case 'od-mkdir': openForm({ eyebrow: 'OneDrive', title: 'Nieuwe map', submit: 'Aanmaken', fields: [{ name: 'name', label: 'Naam van de map', required: true, wide: true }], onSubmit: async d => { await store.invoke('lumar-integrations', { action: 'od-mkdir', parentId: odCur().id || null, name: d.name }); await odLoad(odCur().id, true); toast('Map aangemaakt'); } }); break;
      case 'mail-expense': { $('dialog.detail')?.close(); const m = itemById(id); const f = mailFiles(m).find(x => x.mime !== 'text/plain') || mailFiles(m)[0]; expenseForm({ description: m.subject, amount: m.amounts?.[0], receipt_path: f?.path, after: e => saveItem('mail', id, { status: 'linked', linked: e?.id ? `expenses:${e.id}` : null, linked_file: f?.path }) }); break; }
      case 'mail-from': ui.mailFrom = a.dataset.from; ui.mailSel = new Set(); render(); break;
      case 'mail-bulk': {
        const ids = [...(ui.mailSel || [])], to = a.dataset.to;
        if (to === 'clear' || !ids.length) { ui.mailSel = new Set(); render(); break; }
        for (let i = 0; i < ids.length; i += 10) await Promise.all(ids.slice(i, i + 10).map(mid => saveItem('mail', mid, { status: to })));
        ui.mailSel = new Set(); toast(`${ids.length} ${ids.length === 1 ? 'mail' : 'mails'} ${to === 'ignored' ? 'genegeerd' : 'teruggezet'}`); render(); break;
      }
      case 'mail-ignore': $('dialog.detail')?.close(); await saveItem('mail', id, { status: 'ignored' }); render(); break;
      case 'mail-reset': $('dialog.detail')?.close(); await saveItem('mail', id, { status: 'new' }); render(); break;
      case 'mail-unlink': $('dialog.detail')?.close(); await unlinkMail(id); render(); break;
      case 'mail-goto': {
        const t = mailTarget(itemById(id)); $('dialog.detail')?.close(); if (!t) break;
        if (t.table === 'expenses') editExpenseForm(t.id);
        else if (t.table === 'watches') watchDetail(t.id);
        else { const w = S().watches.find(x => x.batch_id === t.id); if (w) watchDetail(w.id); }
        break;
      }
      case 'delete-batch': await deleteBatch(a.dataset.batch); break;
      case 'gmail-setup': await gmailSetup(); break;
      case 'onedrive-connect': { const r = await store.invoke('lumar-integrations', { action: 'onedrive-connect' }); location.href = r.url; break; }
      case 'onedrive-sync': { toast('Bezig met synchroniseren…'); let total = 0; for (let i = 0; i < 20; i++) { const r = await store.invoke('lumar-integrations', { action: 'onedrive-sync' }); total += r.uploaded || 0; if (!r.remaining) break; } toast(`OneDrive bijgewerkt: ${total} bestand(en)`); break; }
      case 'social-connect': { const r = await store.invoke('lumar-social', { action: 'connect', provider: a.dataset.provider }); if (r.url) { location.href = r.url; break; } toast(`Gekoppeld: ${r.account || a.dataset.provider}`); social.data = null; await loadIntegrations(); render(); break; }
      case 'social-refresh': await loadSocial(true); break;
      case 'ig-new': postForm(null, { channel: 'Instagram', status: 'prep', date: today() }); break;
      case 'tt-new': postForm(null, { channel: 'TikTok', status: 'prep', date: today(), send_tt: !!integ?.tiktok?.connected }); break;
      case 'integ-disconnect': if (await confirmDialog('Koppeling verbreken?', 'De app stopt met deze koppeling. Bestaande bestanden blijven staan.', 'Ontkoppelen')) { await store.invoke(['instagram', 'tiktok'].includes(a.dataset.provider) ? 'lumar-social' : a.dataset.provider === 'knab' ? 'lumar-bank' : 'lumar-integrations', { action: 'disconnect', provider: a.dataset.provider }); social.data = null; await loadIntegrations(); render(); } break;
      case 'task': inDetail?.close(); taskForm(null, a.dataset.watch ? { watch_id: a.dataset.watch, area: 'Verkoop' } : {}); break;
      case 'edit-task': inDetail?.close(); taskForm(id); break;
      case 'task-move': await moveTask(id, +a.dataset.dir); break;
      case 'idea': ideaForm(); break;
      case 'edit-idea': ideaForm(id); break;
      case 'idea-task': { const i = itemById(id); taskForm(null, { title: i.title, notes: i.description, area: AREAS.includes(i.category) ? i.category : 'Algemeen' }); break; }
      case 'web-edit': inDetail?.close(); webForm(id); break;
      case 'web-toggle': { e.stopPropagation(); const w = watchById(id); if (!w.web_published && !w.web_slug) { webForm(id); break; } await store.update('watches', id, { web_published: !w.web_published, history: hist(w, w.web_published ? 'Van de website gehaald' : 'Online gezet op de website') }); toast(w.web_published ? 'Offline gehaald' : 'Staat online'); render(); break; }
      case 'web-offer': offerDetail(id); break;
      case 'web-bid': bidDetail(id); break;
      case 'web-alert-mail': { const a2 = S().web_alerts.find(x => x.id === id), w2 = watchById(a.dataset.watch); if (a2) composeMail({ ...alertMail(a2, w2), title: 'Zoekopdracht mailen', after: async () => { await store.update('web_alerts', id, { notified_at: new Date().toISOString() }); } }); break; }
      case 'web-alert-off': await store.update('web_alerts', id, { active: false }); toast('Afgemeld'); render(); break;
      case 'wish': wishForm(); break;
      case 'edit-wish': wishForm(id); break;
      case 'wish-bought': { const w = itemById(id); purchaseForm({ prefill: { brand: w.brand, model: w.model, reference: w.reference, purchase_price: w.max_price, estimated_value: w.expected_sale }, after: () => saveItem('wish', id, { status: 'bought' }) }); break; }
      case 'post': inDetail?.close(); postForm(null, { watch_id: a.dataset.watch || '', date: a.dataset.date || today() }); break;
      case 'edit-post': inDetail?.close(); postForm(id); break;
      case 'cal-day': postForm(null, { date: a.dataset.date }); break;
      case 'cal-move': { const [y, m] = (ui.calMonth || today().slice(0, 7)).split('-').map(Number); const d = a.dataset.dir === '0' ? new Date() : new Date(Date.UTC(y, m - 1 + +a.dataset.dir, 1)); ui.calMonth = a.dataset.dir === '0' ? today().slice(0, 7) : d.toISOString().slice(0, 7); render(); break; }
      case 'brand-add': brandForm(a.dataset.kind); break;
      case 'edit-brand': brandForm(itemById(id).kind, id); break;
      case 'copy': { const i = itemById(id); await navigator.clipboard.writeText(i.kind === 'color' ? i.hex : i.text || ''); toast('Gekopieerd'); break; }
      case 'set-ui': ui[a.dataset.key] = a.dataset.value; render(); break;
      case 'sale': inDetail?.close(); saleForm(id); break;
      case 'expense': expenseForm(); break;
      case 'watch': watchDetail(id); break;
      case 'cmdk': openCommand(); break;
      case 'theme': try { localStorage.setItem(THEME_KEY, a.dataset.value); } catch {} applyTheme(); render(); break;
      case 'print-balans': window.print(); break;
      case 'ext': window.open(a.dataset.url, '_blank', 'noopener'); break;
      case 'track-add': inDetail?.close(); trackForm(id); break;
      case 'track-new': {
        const ws = S().watches.filter(w => w.status !== 'written_off').sort((x, y) => (ACTIVE.includes(y.status) - ACTIVE.includes(x.status)) || String(y.purchase_date).localeCompare(String(x.purchase_date)));
        if (!ws.length) { toast('Voeg eerst een horloge toe', 'bad'); break; }
        openForm({ eyebrow: 'Track & trace', title: 'Bij welk horloge hoort de zending?', fields: [{ name: 'watch', label: 'Horloge', type: 'select', options: ws.map(w => [w.id, `${wname(w)} · ${STATUS[w.status] || w.status}`]) }], submit: 'Verder', onSubmit: async d => { setTimeout(() => trackForm(d.watch), 50); } });
        break;
      }
      case 'track-refresh-all': { const act = items('shipment').filter(x => x.milestone !== 'delivered'); if (!act.length) { toast('Geen pakketten onderweg'); break; } a.disabled = true; for (const x of act) await refreshShipment(x.id, true); toast(`${act.length} zending${act.length === 1 ? '' : 'en'} ververst`); render(); break; }
      case 'track-edit': inDetail?.close(); trackForm(a.dataset.watch, id); break;
      case 'track-refresh': { const wid = itemById(id)?.watch_id; a.disabled = true; await refreshShipment(id); if (inDetail) { inDetail.close(); if (wid) watchDetail(wid); } else render(); break; }
      case 'track-delete': { const wid = itemById(id)?.watch_id; if (await deleteItem(id, 'Deze zending')) { inDetail?.close(); if (wid) watchDetail(wid); } break; }
      case 'arrive': await markArrived(id); break;
      case 'edit-watch': inDetail?.close(); editWatchForm(id); break;
      case 'customer-return': customerReturnForm(id); break;
      case 'supplier-return': supplierReturnForm(id); break;
      case 'write-off': writeOffForm(id); break;
      case 'delete-watch': await deleteWatch(id); break;
      case 'delete-expense': await deleteExpense(id); break;
      case 'receipt-expense': addReceiptForm('expenses', id); break;
      case 'receipt-add': inDetail?.close(); addReceiptForm(a.dataset.table, id); break;
      case 'edit-expense': editExpenseForm(id); break;
      case 'watch-cost': inDetail?.close(); expenseForm({ watch_id: id, capitalized: true, category: 'Reparatie & service' }); break;
      case 'doc': inDetail?.close(); docForm(null, a.dataset.watch ? { watch_id: a.dataset.watch } : {}); break;
      case 'edit-doc': inDetail?.close(); docForm(id); break;
      case 'file': await openFile(a.dataset.path, a.dataset.name || a.closest('tr')?.querySelector('b')?.textContent || ''); break;
      case 'settle': settleForm(id); break;
      case 'bank-entry': bankEntryForm(); break;
      case 'balance': balanceForm(); break;
      case 'delete-bank': if (bankTxs().some(t => t.matched === `bank_entries:${id}`)) { toast('Gekoppeld aan Knab: maak eerst de koppeling los', 'bad'); break; } if (await confirmDialog('Mutatie verwijderen?', 'Deze bankmutatie wordt verwijderd.')) { await store.remove('bank_entries', id); render(); } break;
      case 'export': exportCsv(); break;
      case 'save-shares': {
        const shares = {}; document.querySelectorAll('[data-share]').forEach(i => { shares[i.dataset.share] = n(i.value); });
        const sum = Object.values(shares).reduce((x, y) => x + y, 0);
        if (Math.abs(sum - 100) > 0.01) { toast(`De verdeling moet samen 100% zijn (nu ${sum}%)`, 'bad'); break; }
        await store.setSetting('profit_shares', shares); toast('Winstverdeling opgeslagen'); render(); break;
      }
      case 'install': window.__installPrompt?.prompt(); break;
      case 'logout': await store.signOut(); showAuth(); break;
      case 'reset-demo': if (await confirmDialog('Demogegevens wissen?', 'Alle gegevens in deze browser worden gewist.', 'Wissen')) { await store.resetDemo(); render(); } break;
    }
  } catch (err) { console.error(err); toast(err.message || 'Er ging iets mis', 'bad'); }
});

document.addEventListener('input', e => {
  const sh = e.target.closest('[data-share]');
  if (!sh || sh.value === '') return;
  const inputs = [...document.querySelectorAll('[data-share]')];
  if (inputs.length === 2) { const o = inputs.find(i => i !== sh); o.value = round2(100 - Math.max(0, Math.min(100, n(sh.value)))); }
});
document.addEventListener('change', async e => {
  const p = e.target.closest('select[data-uikey]');
  if (p) { ui[p.dataset.uikey] = p.value; if (p.dataset.uikey === 'mailFrom') ui.mailSel = new Set(); render(); return; }
  const sh = e.target.closest('[data-share]');
  if (sh) {
    const inputs = [...document.querySelectorAll('[data-share]')];
    const v = Math.max(0, Math.min(100, round2(sh.value))); sh.value = v;
    const others = inputs.filter(i => i !== sh);
    const restOld = others.reduce((a, i) => a + n(i.value), 0), rest = round2(100 - v);
    others.forEach((i, k) => { i.value = k === others.length - 1 ? round2(rest - others.slice(0, -1).reduce((a, o) => a + n(o.value), 0)) : round2(restOld ? n(i.value) / restOld * rest : rest / others.length); });
    const shares = Object.fromEntries(inputs.map(i => [i.dataset.share, n(i.value)]));
    await store.setSetting('profit_shares', shares); toast('Winstverdeling opgeslagen'); return;
  }
  const sn = e.target.closest('[data-setting-num]');
  if (sn) { await store.setSetting(sn.dataset.settingNum, n(sn.value)); toast('Opgeslagen'); render(); return; }
  const st = e.target.closest('[data-starter]');
  if (st) { await store.setSetting('starters', { ...(S().settings.starters || {}), [st.dataset.starter]: st.checked }); toast('Opgeslagen'); render(); return; }
  const s = e.target.closest('[data-setting]');
  if (s) { try { await store.setSetting(s.dataset.setting, s.type === 'checkbox' ? s.checked : s.value); toast('Opgeslagen'); render(); } catch (err) { toast(err.message, 'bad'); } }
});

// ───────────── Start ─────────────
function showAuth(msg = '') {
  $('#app').hidden = true; $('#auth').hidden = false; $('#authStatus').textContent = msg;
}
// ───────────── iPhone (beginscherm-app): scherm herstellen na het toetsenbord ─────────────
// iOS laat een app op het beginscherm soms kleiner worden nadat het toetsenbord open is geweest
// (lege strook onderin). Kort verbergen en weer tonen laat iOS het scherm opnieuw meten.
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let maxVH = window.innerHeight, lastW = window.innerWidth;
const typing = () => !!document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]');
// Echte schermhoogte als variabele: iOS rekent 100vh/100dvh in beginscherm-apps soms verkeerd uit.
// Na het toetsenbord geeft iOS soms een te kleine hoogte terug (zwarte strook onderin): zonder toetsenbord
// gebruiken we daarom altijd de grootste hoogte die we in deze stand hebben gezien.
const setAppH = () => document.documentElement.style.setProperty('--app-h', `${typing() ? window.innerHeight : Math.max(maxVH, window.innerHeight)}px`);
setAppH();
addEventListener('resize', () => {
  if (Math.abs(window.innerWidth - lastW) > 40) { maxVH = window.innerHeight; lastW = window.innerWidth; } // telefoon gedraaid
  else if (!typing()) maxVH = Math.max(maxVH, window.innerHeight);
  setAppH();
});
addEventListener('orientationchange', () => setTimeout(() => { maxVH = window.innerHeight; lastW = window.innerWidth; setAppH(); }, 300));
document.addEventListener('focusout', () => setTimeout(setAppH, 120));
function healViewport() {
  if (!standalone || maxVH - window.innerHeight <= 4) return;
  for (const el of [$('#app'), $('#auth')]) {
    if (!el || el.hidden) continue;
    const main = $('#main'), y = main?.scrollTop || 0;
    el.style.display = 'none'; void el.offsetHeight; el.style.display = '';
    setAppH();
    if (main) main.scrollTop = y;
  }
}
document.addEventListener('focusout', e => { if (e.target.matches?.('input, textarea, select')) setTimeout(healViewport, 160); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(healViewport, 200); });
document.addEventListener('close', () => setTimeout(healViewport, 160), true);

// Vegen naar links/rechts wisselt tussen de subpagina's van een app (telefoon). De pagina volgt je vinger.
(() => {
  let sx = 0, sy = 0, st = 0, ok = false, drag = false, dx = 0, lastX = 0, lastT = 0, vel = 0;
  const main = () => $('#main');
  const neighbours = () => { const list = pagesOf(route.mod).map(([k]) => k), i = list.indexOf(route.page); return { list, i }; };
  const inScroller = el => { for (let n = el; n && n.id !== 'main'; n = n.parentElement) { const cs = getComputedStyle(n); if (/(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 2) return true; } return false; };
  const setX = (x, anim, op = 1) => { const m = main(); m.style.transition = anim ? `transform ${anim}ms cubic-bezier(.22,.8,.25,1), opacity ${anim}ms ease` : 'none'; m.style.transform = x ? `translate3d(${x}px,0,0)` : ''; m.style.opacity = op === 1 ? '' : op; };
  document.addEventListener('touchstart', e => {
    const t = e.touches[0]; sx = lastX = t.clientX; sy = t.clientY; st = lastT = e.timeStamp; dx = 0; vel = 0; drag = false;
    ok = innerWidth <= 860 && route.mod !== 'home' && e.touches.length === 1 && !!e.target.closest('#main') && !document.querySelector('dialog[open]')
      && !e.target.closest('input, textarea, select, .tabs, .mtabs, .tt-grid, .ig-grid, [data-noswipe]') && sx > 16 && sx < innerWidth - 16 && !inScroller(e.target) && pagesOf(route.mod).length > 1;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!ok) return;
    const t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
    if (!drag) {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { ok = false; return; }
      if (Math.abs(mx) < 12 || Math.abs(mx) < Math.abs(my) * 1.3) return;
      drag = true; sx = t.clientX - Math.sign(mx) * 12;
    }
    const { list, i } = neighbours(); dx = t.clientX - sx;
    const edge = (dx > 0 && i === 0) || (dx < 0 && i === list.length - 1);
    vel = (t.clientX - lastX) / Math.max(1, e.timeStamp - lastT); lastX = t.clientX; lastT = e.timeStamp;
    setX(edge ? dx * 0.25 : dx);
  }, { passive: true });
  const end = () => {
    if (!ok || !drag) { ok = false; return; }
    ok = drag = false;
    const { list, i } = neighbours(), dir = dx < 0 ? 1 : -1, j = i + dir;
    const far = Math.abs(dx) > innerWidth * 0.28 || (Math.abs(vel) > 0.45 && Math.sign(vel) === Math.sign(dx));
    if (j < 0 || j >= list.length || !far) { setX(0, 260); setTimeout(() => setX(0, 0), 270); return; }
    const W = innerWidth;
    setX(-dir * W, 170, 0.4);
    setTimeout(() => {
      go(`${route.mod}/${list[j]}`);
      setX(dir * W * 0.35, 0, 0);                    // nieuwe pagina staat klaar aan de andere kant
      requestAnimationFrame(() => requestAnimationFrame(() => { setX(0, 280, 1); setTimeout(() => setX(0, 0), 300); }));
    }, 165);
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', () => { if (drag) { setX(0, 220); } ok = drag = false; }, { passive: true });
})();

function showApp() {
  $('#auth').hidden = true; $('#app').hidden = false;
  document.activeElement?.blur?.(); setTimeout(healViewport, 250);
  store.onUploaded = () => scheduleOneDriveSync();
  const qs = new URLSearchParams(location.search);
  if ((qs.get('connected') || qs.get('koppelfout')) && location.hash === '#instellingen/settings') history.replaceState(null, '', location.pathname + location.search + '#instellingen/set-integrations');
  if (qs.get('connected')) { toast(({ onedrive: 'OneDrive', instagram: 'Instagram', tiktok: 'TikTok', knab: 'Knab' }[qs.get('connected')] || 'Koppeling') + ' is gekoppeld'); if (qs.get('connected') === 'knab') { bankAutoDone = true; setTimeout(() => loadIntegrations().then(() => bankSync(true)), 800); } history.replaceState(null, '', location.pathname + location.hash); }
  if (qs.get('koppelfout')) { toast('Koppelen mislukt: ' + qs.get('koppelfout'), 'bad'); history.replaceState(null, '', location.pathname + location.hash); }
  go(location.hash.slice(1) || 'home');
  loadIntegrations().then(() => render());
  loadTeam().then(() => { if (route.mod === 'instellingen') render(); });
  loadDevices().then(() => { if (route.mod === 'instellingen') render(); });
  store.onPresence = () => { if (['settings', 'set-team'].includes(route.page) && !$('#modalRoot').children.length && !document.activeElement?.matches('input,select,textarea')) render(); };
}

$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const d = formValues(e.target), btn = $('button', e.target);
  btn.disabled = true; $('#authStatus').textContent = 'Bezig met inloggen…';
  try { await store.signIn(d.email.trim(), d.password); showApp(); }
  catch (err) { $('#authStatus').textContent = /invalid login credentials/i.test(err.message) ? 'E-mailadres of wachtwoord klopt niet.' : /^Dit apparaat/.test(err.message) ? err.message : `Inloggen mislukt: ${err.message}`; }
  finally { btn.disabled = false; }
});

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.__installPrompt = e; const b = $('#installBtn'); if (b) b.hidden = false; });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1) || 'home'; if (store?.user && h !== routeHash()) go(h); });

async function boot() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
    // Nieuwe versie actief? Dan één keer automatisch herladen
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded && !document.querySelector('dialog[open] form')) { reloaded = true; location.reload(); } });
  }
  try { store = await createStore(config, () => { if (!document.querySelector('dialog[open] form')) render(); }); }
  catch (err) { showAuth('Kan de database niet bereiken. Controleer je internetverbinding. (' + err.message + ')'); return; }
  if (store.mode === 'demo') {
    $('#authHint').innerHTML = '<b>Demomodus</b> — er is nog geen database gekoppeld. Gegevens blijven alleen in deze browser. Vul je naam in als e-mail (bv. <i>luuk@lumar.nl</i>); een wachtwoord is niet nodig.';
    $('#loginForm [name=email]').type = 'text';
  }
  window.lumar = { state: () => store.state }; // voor controles en tests
  let ok = false;
  try { ok = await store.init(); } catch (err) { showAuth(err.message); return; }
  ok ? showApp() : showAuth();
}
boot();
