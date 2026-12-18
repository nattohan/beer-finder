// Daily job: for each beer and city, gather web search results (DuckDuckGo and Bing, in English and the local
// language), then ask Gemini (free tier, no paid search tool) to summarise prices and availability for the app.
import { readFile, writeFile } from 'node:fs/promises';

const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const OUT = 'www/data/summaries.json';
const FIREBASE = { apiKey: 'AIzaSyAE_1MjOocBGdCHTUDhqvVaJedgbfZ-Gb8', projectId: 'beer-finder-8fa4f' };
const LIMIT = +(process.env.MAX_ITEMS || 90);
const DEADLINE = Date.now() + 60 * 60e3; // stop starting new items after an hour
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

// Country words, from the app's own country file.
const W = {}; new Function('window', await readFile('www/countries.js', 'utf8'))(W);
function countryOf(city) {
  const tail = norm(String(city).split(',').slice(1).join(',')) || norm(city);
  const alias = { uk: 'GB', 'united kingdom': 'GB', england: 'GB', scotland: 'GB', wales: 'GB', usa: 'US', 'united states': 'US', czech: 'CZ', turkey: 'TR' };
  for (const [k, cc] of Object.entries(alias)) if (tail.includes(k)) return cc;
  return Object.entries(W.COUNTRIES).find(([, c]) => tail.includes(norm(c.n)))?.[0] || '';
}
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const unhtml = t => String(t || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
async function ddg(q, kl) {
  const r = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}${kl ? '&kl=' + kl : ''}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.8' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('ddg ' + r.status);
  const h = await r.text(), out = [];
  for (const m of h.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g)) {
    let url = m[1]; const u = url.match(/uddg=([^&]+)/); if (u) url = decodeURIComponent(u[1]);
    if (url.startsWith('//')) url = 'https:' + url;
    if (/duckduckgo\.com\/y\.js|bing\.com\/aclick/.test(url)) continue; // ads
    out.push({ title: unhtml(m[2]), url, text: unhtml(m[3]) });
  }
  return out;
}
async function bing(q, cc) {
  const r = await fetch(`https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}${cc ? '&cc=' + cc : ''}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('bing ' + r.status);
  const x = await r.text(), out = [];
  for (const m of x.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<description>([\s\S]*?)<\/description>/g)) out.push({ title: unhtml(m[1]), url: unhtml(m[2]), text: unhtml(m[3]) });
  return out;
}
const DDG_REGION = { GB: 'uk-en', IE: 'ie-en', DE: 'de-de', AT: 'at-de', CH: 'ch-de', FR: 'fr-fr', BE: 'be-nl', NL: 'nl-nl', ES: 'es-es', PT: 'pt-pt', IT: 'it-it', GR: 'gr-el', HR: 'hr-hr', SI: 'sl-sl', CZ: 'cz-cs', SK: 'sk-sk', PL: 'pl-pl', HU: 'hu-hu', RO: 'ro-ro', BG: 'bg-bg', DK: 'dk-da', SE: 'se-sv', NO: 'no-no', FI: 'fi-fi', TR: 'tr-tr', US: 'us-en', CA: 'ca-en', MX: 'mx-es', AU: 'au-en', NZ: 'nz-en', TH: 'th-th', JP: 'jp-jp', SG: 'sg-en', ZA: 'za-en', IN: 'in-en', BR: 'br-pt', AR: 'ar-es' };
const ENGINES = [{ name: 'ddg', run: (q, kl) => ddg(q, kl), fails: 0, used: 0 }, { name: 'bing', run: (q, kl, cc) => bing(q, cc), fails: 0, used: 0 }];
async function gather(beer, city) {
  const cc = countryOf(city), c = String(city).split(',')[0].trim(), ct = W.COUNTRIES[cc], w = W.LANGW[ct?.lang || 'en'] || W.LANGW.en;
  // Two searches per beer (English + local language), spread over the engines, gently, so we don't get blocked.
  const local = ct && ct.lang !== 'en';
  const qs = [local ? [`${beer} ${w.beer} ${w.price} ${w.shop}`, 'local'] : [`${beer} beer price supermarket`, 'en'],
              local ? [`${beer} ${c} ${w.bar} ${w.price}`, 'local'] : [`"${beer}" pint price ${c} pub`, 'en']];
  const seen = new Set(), res = [];
  // Keep only results that name the beer (search engines sometimes drift off-topic).
  const key = norm(beer).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(x => x.length > 2 && !['the','beer','lager','original','premium'].includes(x));
  const about = x => { const h = norm(x.title + ' ' + x.text + ' ' + x.url); return key.slice(0, 2).some(k => h.includes(k)); };
  for (const [q, kind] of qs) {
    const order = ENGINES.filter(e => e.fails < 3).sort((x, y) => x.used - y.used);
    if (!order.length) throw Object.assign(new Error('search engines are blocking us for now'), { stop: true });
    for (const e of order) {
      e.used++;
      try { const got = await e.run(q, kind === 'local' ? DDG_REGION[cc] : (DDG_REGION[cc] || 'uk-en'), cc); e.fails = 0;
        for (const x of got) { const k = x.url.replace(/[?#].*$/, ''); if (seen.has(k) || !x.text || !about(x)) continue; seen.add(k); res.push(x); }
        await sleep(4000); break;
      } catch (err) { e.fails++; console.log(`  search ${e.name}: ${err.message}${err.cause ? ' ' + (err.cause.code || err.cause.message) : ''}`); await sleep(8000 * e.fails); }
    }
  }
  if (process.env.DEBUG) for (const r of res) console.log('   -', r.title, '|', r.url, '|', r.text.slice(0, 160));
  // Results that mention a price come first.
  const money = /[£€$¥฿]|\b(eur|gbp|usd|chf|czk|kč|zł|kr|ft|lei)\b|\d+[.,]\d{2}/i;
  res.sort((a, b) => money.test(b.text) - money.test(a.text));
  return { cc, results: res.slice(0, 35) };
}

function prompt(beer, city, cc, results) {
  const ct = W.COUNTRIES[cc];
  return `Today is ${today}. Below are web search results (some may be in ${ct ? 'the local language of ' + ct.n : 'other languages'}) about "${beer}" in or near ${city}.
Using ONLY these results, work out what people currently pay for "${beer}" in shops and in pubs/bars in or near ${city}, and where it's available.
Shop prices from national supermarket or online shop listings in ${ct ? ct.n : 'the same country'} count (chains usually price the same nationwide); say which shop.
Ignore results about other beers, other variants (e.g. alcohol-free, dark or radler versions unless that is the beer asked about) or other countries. If the results show nothing useful, say so and use null values; never guess numbers.
Reply with ONLY one JSON object, no markdown fences:
{"summary": "2-3 plain English sentences written for someone using a beer app (never mention \"search results\"; if nothing useful, say e.g. \"No recent prices found online yet.\"), translating anything in other languages: typical shop price, typical pub price, where it's commonly found, any current deals. Say clearly if evidence is thin.",
 "currency": "${ct?.cur || 'GBP'} (or the currency actually shown)",
 "shop": {"low": number|null, "high": number|null, "size": "e.g. 500 ml bottle, 4 x 330 ml"},
 "pub": {"low": number|null, "high": number|null, "size": "e.g. pint, 0.5 l"},
 "examples": [{"place": "name", "kind": "shop|bar", "price": number, "size": "text", "when": "date if shown, else 'listing'"}],
 "availability": "one short sentence on where it is usually stocked or poured",
 "confidence": "high|medium|low",
 "used": [numbers of the results you relied on]}
Up to 5 examples, only ones that appear in the results.

Search results:
${results.map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.text}`).join('\n\n')}`;
}

const MODELS = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite,gemini-flash-lite-latest,gemini-3.6-flash').split(',');
let mi = 0;
async function ask(beer, city) {
  const { cc, results } = await gather(beer, city);
  if (!results.length) throw new Error('no search results');
  const body = { contents: [{ role: 'user', parts: [{ text: prompt(beer, city, cc, results) }] }], generationConfig: { temperature: 0.2, responseMimeType: 'application/json' } };
  for (let attempt = 1; attempt <= 4; attempt++) {
    const model = MODELS[mi];
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) }).catch(e => ({ status: 599, err: e }));
    if (r.status === 429 || r.status >= 500 || r.status === 404) {
      let msg = r.err ? r.err.message : ''; try { msg ||= (await r.json()).error?.message || ''; } catch {}
      console.log(`  ${model}: ${r.status} ${msg.slice(0, 200)}`);
      // Daily quota used up or model gone: move to the next free model.
      if (r.status === 404 || /per ?day|limit: 0\b|no longer available/i.test(msg)) { if (++mi >= MODELS.length) throw Object.assign(new Error('all free models are out of quota for today'), { stop: true }); continue; }
      await sleep(20000 * attempt); continue;
    }
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
    const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('no JSON in answer');
    const data = JSON.parse(text.slice(a, b + 1));
    const used = (Array.isArray(data.used) ? data.used : []).map(n => results[n - 1]).filter(Boolean);
    delete data.used;
    return { ...data, cc, sources: used.slice(0, 8).map(x => ({ title: x.title, url: x.url })), model };
  }
  throw new Error('rate limited');
}

const cfg = JSON.parse(await readFile('scripts/watchlist.json', 'utf8'));
let prev = { items: {} }; try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
const jobs = [];
const aliases = {};
for (const [city, v] of Object.entries(cfg.cities)) { const beers = Array.isArray(v) ? v : v.beers; if (v.aliases) aliases[cityKey(city)] = v.aliases.map(cityKey); for (const beer of beers) jobs.push({ beer, city }); }
for (const x of await fromSharedLog(cfg.extraFromSharedLog)) if (!jobs.some(j => norm(j.beer) === norm(x.beer) && cityKey(j.city) === cityKey(x.city))) jobs.push(x);

const items = { ...prev.items };
let ok = 0, failed = 0, noResults = 0;
// Refresh the oldest summaries first, so a long list is covered over a few days.
const age = j => Date.parse(prev.items?.[norm(j.beer) + '|' + cityKey(j.city)]?.at || 0) || 0;
jobs.sort((x, y) => age(x) - age(y));
if (process.env.ONLY) { const o = norm(process.env.ONLY); jobs.splice(0, jobs.length, ...jobs.filter(j => norm(j.beer + ' ' + j.city).includes(o))); }
for (const { beer, city } of jobs.slice(0, LIMIT)) {
  if (Date.now() > DEADLINE) { console.log('time limit reached, stopping'); break; }
  const key = norm(beer) + '|' + cityKey(city);
  try {
    const d = await ask(beer, city);
    const had = prev.items?.[key], hasPrice = x => x && [x.shop?.low, x.pub?.low].some(v => v != null);
    if (hasPrice(had) && !hasPrice(d) && Date.now() - Date.parse(had.at) < 21 * 86400e3) { console.log(`keep ${beer} / ${city}: nothing new, keeping the earlier summary`); continue; }
    items[key] = { beer, city, ...d, at: new Date().toISOString() };
    for (const al of aliases[cityKey(city)] || []) items[norm(beer) + '|' + al] = items[key];
    ok++; noResults = 0; console.log(`ok   ${beer} / ${city}: ${String(d.summary).slice(0, 90)}`);
    // Save as we go, so a timeout or cancel keeps what was done.
    await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), items }, null, 1));
  } catch (e) { failed++; console.log(`fail ${beer} / ${city}: ${e.message}`); if (e.stop) break;
    if (/no search results/.test(e.message) && ++noResults >= 3) { console.log('searches are being blocked; stopping until the next run'); break; } }
  await sleep(7000); // stay inside the free tier's per-minute limit
}
await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), model: MODEL, items }, null, 1));
console.log(`done: ${ok} updated, ${failed} failed, ${Object.keys(items).length} stored`);
if (!ok && jobs.length && !noResults) process.exit(1);
