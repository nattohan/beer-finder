// Daily job: for each beer and city, ask Gemini (free tier, with Google Search grounding)
// what people pay and where it's available, and save short summaries for the app.
import { readFile, writeFile } from 'node:fs/promises';

const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const OUT = 'www/data/summaries.json';
const FIREBASE = { apiKey: 'AIzaSyAE_1MjOocBGdCHTUDhqvVaJedgbfZ-Gb8', projectId: 'beer-finder-8fa4f' };
const LIMIT = +(process.env.MAX_ITEMS || 60);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ß/g,'ss').replace(/\s+/g,' ').trim();
const cityKey = c => norm(String(c).split(',')[0]);
const today = new Date().toISOString().slice(0, 10);

if (!KEY) { console.error('GEMINI_API_KEY is not set'); process.exit(1); }

// Beers people have logged in the shared database recently, so the list follows what the group drinks.
async function fromSharedLog(n) {
  if (!n) return [];
  try {
    const body = { structuredQuery: { from: [{ collectionId: 'prices' }], orderBy: [{ field: { fieldPath: 'at' }, direction: 'DESCENDING' }], limit: 400 } };
    const r = await fetch(`https://firestore.googleapis.com/v1/projects/${FIREBASE.projectId}/databases/(default)/documents:runQuery?key=${FIREBASE.apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const j = await r.json();
    const counts = new Map();
    for (const x of j) { const f = x.document?.fields; if (!f) continue;
      const k = norm(f.beer.stringValue) + '|' + cityKey(f.city.stringValue);
      const v = counts.get(k) || { beer: f.beer.stringValue, city: f.city.stringValue, n: 0 }; v.n++; counts.set(k, v); }
    return [...counts.values()].sort((a, b) => b.n - a.n).slice(0, n);
  } catch (e) { console.log('shared log unavailable:', e.message); return []; }
}

function prompt(beer, city) {
  return `Today is ${today}. Use Google Search to find what people currently pay for "${beer}" in or near ${city}, and where it is available.
Search in English AND in the local language of ${city} (for example Slovenian in Slovenia: cena, pivo, trgovina, lokal; German in Germany: Preis, Bier), and include local-language shop listings and forums.
Look at supermarket and off-licence listings, pub menus, forums (e.g. Reddit), deal sites, reviews and news. Prefer information from the last 12 months.
Reply with ONLY one JSON object, no markdown fences:
{"summary": "2-3 plain English sentences (translate anything you found in other languages): typical shop price, typical pub price, where it's commonly found, any current deals. Say clearly if evidence is thin.",
 "currency": "GBP or EUR",
 "shop": {"low": number|null, "high": number|null, "size": "e.g. 500 ml bottle, 4 x 330 ml"},
 "pub": {"low": number|null, "high": number|null, "size": "e.g. pint, 0.5 l"},
 "examples": [{"place": "name", "kind": "shop|bar", "price": number, "size": "text", "when": "month year or 'current listing'"}],
 "availability": "one short sentence on where it is usually stocked or poured",
 "confidence": "high|medium|low"}
Use null where you found nothing. Up to 5 examples, only ones you actually found.`;
}

async function ask(beer, city) {
  const body = { contents: [{ role: 'user', parts: [{ text: prompt(beer, city) }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2 } };
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) }).catch(e => ({ status: 599, err: e }));
    if (r.status === 429 || r.status >= 500) { let msg = r.err ? r.err.message : ''; try { msg ||= (await r.json()).error?.message || ''; } catch {} console.log(`  ${r.status} ${msg.slice(0, 400)}, waiting before retry`); if (/limit: 0\b/.test(msg)) throw new Error('no free quota for this model/tool: ' + msg.slice(0, 300)); await sleep(30000 * attempt); continue; }
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
    const c = j.candidates?.[0];
    const text = (c?.content?.parts || []).map(p => p.text || '').join('');
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('no JSON in answer');
    const data = JSON.parse(text.slice(a, b + 1));
    const sources = (c?.groundingMetadata?.groundingChunks || []).map(g => g.web).filter(w => w?.uri).map(w => ({ title: w.title || w.domain || 'source', url: w.uri })).slice(0, 8);
    return { ...data, sources };
  }
  throw new Error('rate limited');
}

const cfg = JSON.parse(await readFile('scripts/watchlist.json', 'utf8'));
let prev = { items: {} }; try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
const jobs = [];
for (const [city, beers] of Object.entries(cfg.cities)) for (const beer of beers) jobs.push({ beer, city });
for (const x of await fromSharedLog(cfg.extraFromSharedLog)) if (!jobs.some(j => norm(j.beer) === norm(x.beer) && cityKey(j.city) === cityKey(x.city))) jobs.push(x);

const items = { ...prev.items };
let ok = 0, failed = 0;
for (const { beer, city } of jobs.slice(0, LIMIT)) {
  const key = norm(beer) + '|' + cityKey(city);
  try {
    const d = await ask(beer, city);
    items[key] = { beer, city, ...d, at: new Date().toISOString() };
    ok++; console.log(`ok   ${beer} / ${city}: ${String(d.summary).slice(0, 90)}`);
  } catch (e) { failed++; console.log(`fail ${beer} / ${city}: ${e.message}`); }
  await sleep(7000); // stay inside the free tier's per-minute limit
}
await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), model: MODEL, items }, null, 1));
console.log(`done: ${ok} updated, ${failed} failed, ${Object.keys(items).length} stored`);
if (!ok && jobs.length) process.exit(1);
