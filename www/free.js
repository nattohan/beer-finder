// Free mode: no API key needed. Nearby places come from OpenStreetMap,
// price checks are links to shop searches, and prices you see are logged on this device.
{
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS = {get(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const SIZES = [['pint','Pint (568 ml)',568],['half','Half pint (284 ml)',284],['330','330 ml (bottle, can or 0.3 l glass)',330],['440','440 ml can',440],['500','500 ml (bottle, can or 0.5 l glass)',500],['750','750 ml bottle',750],['4x330','4 × 330 ml',1320],['4x440','4 × 440 ml',1760],['4x500','4 × 500 ml',2000],['6x330','6 × 330 ml',1980],['12x330','12 × 330 ml',3960]];
const ml = id => (SIZES.find(s => s[0] === id) || [0,0,500])[2];
const sizeLabel = id => (SIZES.find(s => s[0] === id) || [0,id])[1];
const CUR = new Proxy({}, {get: (_, cc) => (window.COUNTRIES||{})[cc]?.cur});
const CTRY = cc => (window.COUNTRIES||{})[cc] || null;
const W = cc => (window.LANGW||{})[CTRY(cc)?.lang || 'en'] || {price:'price',beer:'beer',glass:'pint',shop:'shop',bar:'bar',cheap:'cheap',forum:'forum'};
const fill = (u, beer) => u.startsWith('G:') ? G(u.slice(2).replace(/\{b\}/g, beer)) : u.replace(/\{q\}/g, encodeURIComponent(beer));
const money = (v,c) => { try { return new Intl.NumberFormat('en-GB',{style:'currency',currency:c||'GBP'}).format(v) } catch { return (+v).toFixed(2) } };
const norm = s => String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ß/g,'ss');

async function getJSON(url, opts={}, ms=25000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, {...opts, signal: ac.signal}); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

// Place name -> {lat, lon, cc, label}
async function geocode(q) {
  try {
    const j = await getData('https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(q));
    const f = j.features?.[0];
    if (f) { const p = f.properties || {}; return {lat:f.geometry.coordinates[1], lon:f.geometry.coordinates[0], cc:(p.countrycode||'').toUpperCase(), label:[p.name,p.city,p.country].filter(Boolean).join(', ')}; }
  } catch {}
  const j = await getData('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&q=' + encodeURIComponent(q));
  if (!j[0]) throw new Error(`Couldn't find “${q}” on the map.`);
  return {lat:+j[0].lat, lon:+j[0].lon, cc:(j[0].address?.country_code||'').toUpperCase(), label:j[0].display_name};
}

function km(a,b,c,d){const R=6371,r=x=>x*Math.PI/180,x=r(c-a),y=r(d-b);const h=Math.sin(x/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(y/2)**2;return 2*R*Math.asin(Math.sqrt(h))}

const MIRRORS = ['https://overpass-api.de/api/interpreter','https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
// Fetch JSON, but turn an HTML/XML error page into a readable error instead of a JSON parse failure.
async function getData(url, opts={}, ms=15000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, {...opts, signal: ac.signal});
    const txt = await r.text();
    if (!r.ok) throw new Error('HTTP ' + r.status);
    if (!/^\s*[\[{]/.test(txt)) { const m = txt.replace(/<[^>]+>/g,' ').match(/Error\s*:?\s*(.{0,120})/i); throw new Error(m ? m[1].trim() : 'not JSON'); }
    return JSON.parse(txt);
  } catch (e) { throw e.name === 'AbortError' ? new Error('timed out') : e; }
  finally { clearTimeout(t); }
}
function toPlace(t, la, lo, lat, lon) {
  return {name:t.name||t.brand||'', kind:t.amenity?'bar':'shop', type:t.amenity||t.shop||'', brand:t.brand||'', tags:t,
    addr:[[t['addr:housenumber'],t['addr:street']].filter(Boolean).join(' '),t['addr:postcode']].filter(Boolean).join(', '),
    web:t.website||t['contact:website']||'', km:la!=null?km(lat,lon,la,lo):null};
}
async function viaOverpass(lat, lon, radius) {
  const q = `[out:json][timeout:20];(nwr["amenity"~"^(pub|bar|biergarten)$"](around:${radius},${lat},${lon});nwr["shop"~"^(alcohol|beverages|wine|supermarket|convenience)$"](around:${radius},${lat},${lon}););out tags center 400;`;
  const errs = [];
  for (const m of MIRRORS) {
    try { const j = await getData(m + '?data=' + encodeURIComponent(q), {}, 15000);
      if (!Array.isArray(j.elements)) throw new Error(j.remark || 'no data');
      if (!j.elements.length && j.remark) throw new Error(j.remark);
      return j.elements.map(e => toPlace(e.tags||{}, e.lat??e.center?.lat, e.lon??e.center?.lon, lat, lon));
    } catch (e) { errs.push(new URL(m).hostname + ': ' + e.message); }
  }
  throw new Error(errs.join('; '));
}
// Backup source: Nominatim category searches inside a box around the point (max 1 request a second).
const PHRASES = [['pub','bar'],['bar','bar'],['beer garden','bar'],['supermarket','shop'],['off licence','shop'],['convenience store','shop'],['liquor store','shop']];
async function viaNominatim(lat, lon, radius, mode) {
  const d = radius/111000, dl = d/Math.cos(lat*Math.PI/180);
  const box = [lon-dl, lat+d, lon+dl, lat-d].map(v => v.toFixed(5)).join(',');
  const seen = new Set(), out = []; let ok = 0;
  for (const [ph, kind] of PHRASES.filter(([,k]) => mode === 'both' || (mode === 'bars' ? k === 'bar' : k === 'shop'))) {
    try {
      const j = await getData(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=40&bounded=1&extratags=1&addressdetails=1&viewbox=${box}&q=${encodeURIComponent(ph)}`, {}, 12000);
      ok++;
      for (const r of j) {
        const id = r.osm_type + r.osm_id; if (seen.has(id)) continue; seen.add(id);
        if (!['amenity','shop'].includes(r.category)) continue;
        const a = r.address || {};
        const t = {...(r.extratags||{}), [r.category]: r.type, name: r.name || '', 'addr:street': a.road, 'addr:housenumber': a.house_number, 'addr:postcode': a.postcode};
        out.push(toPlace(t, +r.lat, +r.lon, lat, lon));
      }
    } catch {}
    await new Promise(r => setTimeout(r, 1100));
  }
  if (!ok) throw new Error('backup map search unavailable');
  return out;
}
const PLACE_CACHE = 'bf-places';
async function nearby(lat, lon, radius, mode, onStatus) {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)},${radius}`;
  const cache = LS.get(PLACE_CACHE, {});
  if (cache[key] && Date.now() - cache[key].at < 6*3600e3) { const p = cache[key].places; p.backup = cache[key].backup; return p; }
  let places, first;
  try { places = await viaOverpass(lat, lon, radius); }
  catch (e) { first = e; onStatus?.('The main map server is busy, trying the backup…'); }
  if (!places) {
    try { places = await viaNominatim(lat, lon, radius, 'both'); }
    catch { throw new Error('The free map servers aren’t responding right now. The price links and your price log still work. Try the search again in a few minutes.'); }
  }
  places = places.filter(p => p.name && p.km != null).sort((a,b) => a.km-b.km);
  const c = LS.get(PLACE_CACHE, {}); for (const k of Object.keys(c)) if (Date.now() - c[k].at > 6*3600e3) delete c[k];
  c[key] = {at: Date.now(), places, backup: !!first}; LS.set(PLACE_CACHE, c);
  places.backup = !!first;
  return places;
}

// Does OpenStreetMap say this place serves the beer's brewery/brand?
function beerInfo(beer) { const b = norm(beer); return (window.BEERS||[]).find(x => norm(x[0]) === b) || null; }
function matches(p, beer) {
  const info = beerInfo(beer);
  const keys = [norm(beer).split(/\s+/).find(w => w.length > 3), info && norm(info[1]).replace(/\(.*\)/,'').split(/\s+/).find(w => w.length > 3)].filter(Boolean);
  if (!keys.length) return false;
  const hay = norm(['brewery','brewery:note','drink:beer','beer','brand','operator'].map(k => p.tags[k]).filter(Boolean).join(' '));
  return keys.some(k => hay.includes(k));
}

const G = q => 'https://www.google.com/search?q=' + encodeURIComponent(q);
const RETAILERS = [
  [/tesco/, 'Tesco', b => `https://www.tesco.com/shop/en-GB/search?query=${encodeURIComponent(b)}`],
  [/sainsbury/, "Sainsbury's", b => `https://www.sainsburys.co.uk/gol-ui/SearchResults/${encodeURIComponent(b)}`],
  [/asda/, 'Asda', b => `https://groceries.asda.com/search/${encodeURIComponent(b)}`],
  [/morrisons/, 'Morrisons', b => `https://groceries.morrisons.com/search?q=${encodeURIComponent(b)}`],
  [/waitrose/, 'Waitrose', b => `https://www.waitrose.com/ecom/shop/search?searchTerm=${encodeURIComponent(b)}`],
  [/co-?op|cooperative/, 'Co-op', b => G(`site:coop.co.uk ${b}`)],
  [/aldi/, 'Aldi', b => G(`site:aldi.co.uk ${b}`)],
  [/lidl/, 'Lidl', b => G(`site:lidl.co.uk ${b}`)],
  [/marks|m&s/, 'M&S', b => G(`site:marksandspencer.com ${b}`)],
  [/iceland/, 'Iceland', b => G(`site:iceland.co.uk ${b}`)],
  [/booths/, 'Booths', b => G(`site:booths.co.uk ${b}`)],
  [/majestic/, 'Majestic', b => G(`site:majestic.co.uk ${b}`)],
  [/bargain booze/, 'Bargain Booze', b => G(`site:bargainbooze.co.uk ${b}`)],
  [/mercator/, 'Mercator', b => `https://mercatoronline.si/brskaj#search=${encodeURIComponent(b)}`],
  [/hofer/, 'Hofer', b => G(`site:hofer.si ${b}`)],
  [/\btus\b|tuš/, 'Tuš', b => G(`site:tus.si ${b}`)],
];
// Chains found worldwide: link to the country's own search page if we know it, else a site search.
const CHAINS = [[/rewe/,'REWE'],[/edeka/,'EDEKA'],[/kaufland/,'Kaufland'],[/\bnetto\b/,'Netto'],[/penny/,'Penny'],[/billa/,'BILLA'],[/\bspar\b|interspar|eurospar/,'SPAR'],[/carrefour/,'Carrefour'],[/auchan|alcampo/,'Auchan'],[/leclerc/,'E.Leclerc'],[/intermarch/,'Intermarché'],[/monoprix/,'Monoprix'],[/mercadona/,'Mercadona'],[/\bdia\b/,'Dia'],[/corte ingl/,'El Corte Inglés'],[/continente/,'Continente'],[/pingo doce/,'Pingo Doce'],[/albert heijn|\bah\b/,'Albert Heijn'],[/jumbo/,'Jumbo'],[/gall ?& ?gall/,'Gall & Gall'],[/delhaize/,'Delhaize'],[/colruyt/,'Colruyt'],[/konzum/,'Konzum'],[/\bcoop\b/,'Coop'],[/denner/,'Denner'],[/migros/,'Migros'],[/esselunga/,'Esselunga'],[/conad/,'Conad'],[/rohlik/,'Rohlik'],[/albert\b/,'Albert'],[/žabka|zabka/,'Żabka'],[/biedronka/,'Biedronka'],[/systembolaget/,'Systembolaget'],[/vinmonopolet/,'Vinmonopolet'],[/\balko\b/,'Alko'],[/total wine/,'Total Wine'],[/walmart/,'Walmart'],[/target/,'Target'],[/kroger/,'Kroger'],[/whole foods/,'Whole Foods'],[/trader joe/,'Trader Joe'],[/7-?eleven/,'7-Eleven'],[/dan murphy/,"Dan Murphy's"],[/\bbws\b/,'BWS'],[/liquorland/,'Liquorland'],[/woolworths/,'Woolworths'],[/\bcoles\b/,'Coles'],[/lcbo/,'LCBO'],[/\bsaq\b/,'SAQ'],[/beer store/,'The Beer Store'],[/big ?c\b/,'Big C'],[/lotus/,"Lotus's"],[/family ?mart/,'FamilyMart'],[/lawson/,'Lawson'],[/oxxo/,'OXXO'],[/checkers/,'Checkers'],[/fairprice/,'FairPrice']];
function chainLink(who, beer, cc) {
  const ct = CTRY(cc);
  const own = (ct?.shops || []).find(([n]) => { const k = norm(n).split(/[\s(]/)[0]; return k.length > 2 && who.includes(k); });
  if (own) return [`Find it at ${own[0].replace(/\s*\(.*\)/,'')}`, fill(own[1], beer), 'buy'];
  const ch = CHAINS.find(([re]) => re.test(who));
  if (ch) return [`Find it at ${ch[1]}`, G(`${ch[1]} ${beer}${ct ? ' ' + ct.n : ''}`), 'buy'];
  if (/aldi|lidl|hofer|spar|tesco/.test(who) && ct && cc !== 'GB') { const n = who.match(/aldi|lidl|hofer|spar|tesco/)[0]; return [`Find it at ${n[0].toUpperCase()+n.slice(1)}`, G(`site:${n}.${ct.tld} ${beer}`), 'buy']; }
  return null;
}
const safe = u => /^https?:\/\//i.test(u||'') ? (u.startsWith('http://') ? 'https://' + u.slice(7) : u) : (u && /^[\w.-]+\.[a-z]{2,}/i.test(u) ? 'https://' + u : '');
function placeLinks(p, beer, city, cc) {
  const t = p.tags, out = [], who = norm([p.name, t.brand, t.operator].join(' '));
  const web = safe(p.web), menu = safe(t['website:menu'] || t['menu:url'] || t['url:menu'] || t['contact:menu']);
  if (p.kind === 'shop') {
    const SI_ONLY = /mercator|hofer|tu/;
    const r0 = (!cc || cc === 'GB' || cc === 'SI') && RETAILERS.find(([re]) => re.test(who) && (cc === 'SI') === SI_ONLY.test(re.source)), r = r0 ? [`Find it at ${r0[1]}`, r0[2](beer), 'buy'] : chainLink(who, beer, cc);
    if (r) out.push(r);
    if (web) out.push(['Shop website', web]);
    if (!r) out.push(['Search this shop for it', G(`"${p.name}" ${city.split(',')[0]} ${beer}`)]);
  } else {
    if (menu) out.push(['Menu', menu, 'buy']);
    if (web) out.push(['Website', web]);
    if (/wetherspoon/.test(who)) out.push(['Wetherspoon menu', 'https://www.jdwetherspoon.com/pubs/', 'buy']);
    out.push(['Untappd venue', `https://untappd.com/search?q=${encodeURIComponent(p.name)}&type=venues`]);
    out.push([`Search menu for ${beer.split(' ')[0]}`, G(`"${p.name}" ${city.split(',')[0]} menu ${beer}`)]);
  }
  return out;
}
// One-tap searches of forums, deal sites and price surveys (opened in the browser; nothing is read automatically).
function wider(beer, city, cc) {
  const c = String(city).split(',')[0].trim(), q = encodeURIComponent, yr = '&tbs=qdr:y', w = W(cc), ct = CTRY(cc);
  const numbeo = c.replace(/\s+/g,'-').replace(/^./, m => m.toUpperCase());
  const L = [
    ['Reddit discussions', `https://www.reddit.com/search/?q=${q(`"${beer}" ${c}`)}`],
    ['Forums and reviews (past year)', G(`"${beer}" (price OR pint OR "£" OR "€" OR "$") ${c} (forum OR reddit OR review)`) + yr],
  ];
  if (ct && ct.lang !== 'en') L.push([`Local-language forums and prices (${ct.n})`, G(`"${beer}" ${w.price} ${c} (${w.forum} OR ${w.bar} OR ${w.shop})`) + yr], [`Local offers: “${beer} ${w.cheap}”`, G(`${beer} ${w.cheap} ${w.price}`) + `&gl=${cc.toLowerCase()}` + yr]);
  L.push(['Pub and bar reviews mentioning it', G(`"${beer}" ${c} bar review ${ct && ct.lang !== 'en' ? w.price : 'pint price'}`) + yr],
    ['Tripadvisor mentions', G(`site:tripadvisor.com OR site:tripadvisor.co.uk "${beer}" ${c}`)],
    [`Typical beer prices in ${c} (Numbeo)`, `https://www.numbeo.com/cost-of-living/in/${numbeo}`],
    ['Untappd check-ins and venues', `https://untappd.com/search?q=${q(beer)}`],
    ['RateBeer', G(`site:ratebeer.com "${beer}"`)]);
  (ct?.extra || []).forEach(([n,u]) => L.splice(2, 0, [n, fill(u, beer)]));
  return L;
}
function links(beer, cc) {
  const q = encodeURIComponent(beer), ct = CTRY(cc);
  const local = (ct?.shops || []).map(([n,u]) => [n, fill(u, beer)]);
  const bars = (ct?.bars || []).map(([n,u]) => [n, fill(u, beer)]);
  const gl = cc ? `&gl=${cc.toLowerCase()}` : '';
  const any = [['Untappd (beer page and where it’s drunk)',`https://untappd.com/search?q=${q}`],[`Google Shopping${ct ? ' ('+ct.n+')' : ''}`,`https://www.google.com/search?tbm=shop&q=${q}${gl}`],['Bars near me serving it (Google Maps)',`https://www.google.com/maps/search/${encodeURIComponent(beer+' '+(W(cc).bar))}`]];
  if (!local.length) any.unshift([`Shops selling it${ct ? ' in '+ct.n : ''} (Google)`, G(`${beer} ${W(cc).price} ${W(cc).shop}`) + gl]);
  return local.concat(bars, any);
}

// ---- price log ----
const getLog = () => LS.get('bf-log', []);
const SH = () => window.Shared && window.Shared.enabled();
function addLog(e) { const x = {...e, id: Date.now()+''+Math.random().toString(36).slice(2,6), at: Date.now()}; const l = getLog(); l.push(x); LS.set('bf-log', l); return x; }
function setLog(id, patch) { LS.set('bf-log', getLog().map(e => e.id === id ? {...e, ...patch} : e)); }
function delLog(id) { LS.set('bf-log', getLog().filter(e => e.id !== id)); }
// Send any entries that haven't reached the shared database yet.
async function syncPending() {
  if (!SH()) return 0; let n = 0;
  for (const e of getLog().filter(e => !e.remote && !e.localOnly)) {
    // The shared list only takes prices up to 500, so very large-number currencies (HUF, JPY, ISK…) stay on this device.
    if (!(e.price <= 500)) { setLog(e.id, {localOnly: true}); continue; }
    try { const name = await window.Shared.add(e); setLog(e.id, {remote: name}); window.Shared.forget(e.beer, e.city); n++; }
    catch (err) { if (err.status === 400 || err.status === 403) { setLog(e.id, {localOnly: true}); continue; } break; }
  }
  return n;
}
// Everyone's prices (shared) plus any of mine still waiting to upload.
function combined(beer, city, shared) {
  const mine = window.Shared?.myUid?.() || '';
  const local = logFor(beer, city);
  if (!SH() || !shared) return local.map(e => ({...e, mine: true}));
  const rows = shared.map(r => ({...r, id: r.remote, mine: !!mine && r.uid === mine}));
  const pending = local.filter(e => !e.remote).map(e => ({...e, mine: true, pending: !e.localOnly}));
  return [...rows, ...pending].filter(e => e.price > 0).sort((x,y) => per500(x)-per500(y));
}
const ago = t => { const d = Math.floor((Date.now()-t)/86400e3); return d < 1 ? 'today' : d === 1 ? 'yesterday' : d < 60 ? d + ' days ago' : new Date(t).toLocaleDateString('en-GB'); };
const per500 = e => e.price / ml(e.size) * 500;
function logFor(beer, city) {
  const b = norm(beer), c = norm(String(city).split(',')[0]);
  return getLog().filter(e => norm(e.beer) === b && (!c || norm(e.city).includes(c))).sort((x,y) => per500(x)-per500(y));
}

// ---- daily web summaries (made once a day by a free Gemini job on GitHub; the app only downloads a file) ----
const SUM_URL = 'https://nattohan.github.io/beer-finder/data/summaries.json';
const nk = s => norm(s).replace(/\s+/g,' ').trim();
let sumData = LS.get('bf-sum', null), sumLoading = null;
function loadSummaries() {
  if (sumData && Date.now() - (sumData._got||0) < 3*3600e3) return Promise.resolve(sumData);
  return sumLoading ||= getData(SUM_URL + '?t=' + Math.floor(Date.now()/3600e3), {}, 12000).then(d => { sumData = {...d, _got: Date.now()}; LS.set('bf-sum', sumData); return sumData; })
    .catch(() => sumData).finally(() => { sumLoading = null; });
}
function summaryFor(beer, city) { return sumData?.items?.[nk(beer) + '|' + nk(String(city).split(',')[0])] || null; }
function webPanel(s) {
  const x = summaryFor(s.beer, s.city);
  if (!x) return `<details class="wider web"><summary>What the web says</summary><p class="meta">${sumData ? `No web summary for ${esc(s.beer)} in ${esc(String(s.city).split(',')[0])} yet. Summaries are made every morning for popular beers in Nottingham, Ljubljana and about 50 holiday cities, plus beers people log prices for, so check back in a day or two.` : 'Loading…'}</p></details>`;
  const c = x.currency || 'GBP', rng = r => r && (r.low != null) ? `${money(r.low,c)}${r.high != null && r.high !== r.low ? '–'+money(r.high,c) : ''}${r.size ? ' <span class="meta">('+esc(r.size)+')</span>' : ''}` : '';
  const conf = {high:'High confidence', medium:'Medium confidence', low:'Low confidence'}[x.confidence] || '';
  return `<div class="wider web open"><div class="wh"><b>What the web says</b><span class="meta">${esc(ago(Date.parse(x.at)))}${conf ? ' · '+conf : ''}</span></div>
   <p>${esc(x.summary||'')}</p>
   ${rng(x.shop)||rng(x.pub) ? `<div class="rng">${rng(x.shop) ? `<div><span class="kind">Shop</span>${rng(x.shop)}</div>` : ''}${rng(x.pub) ? `<div><span class="kind">Pub</span>${rng(x.pub)}</div>` : ''}</div>` : ''}
   ${x.examples?.length ? `<ul class="ex">${x.examples.slice(0,5).map(e => `<li>${esc(typeof e === 'string' ? e : [e.place, e.price != null ? money(e.price,c) : '', e.size, e.when].filter(Boolean).join(' · '))}</li>`).join('')}</ul>` : ''}
   ${x.availability ? `<p class="meta"><b>Where to find it:</b> ${esc(x.availability)}</p>` : ''}
   ${x.sources?.length ? `<details><summary class="meta">Sources (${x.sources.length})</summary><div class="lk">${x.sources.slice(0,8).map(u => `<a href="${esc(u.url||u)}" target="_blank" rel="noopener">${esc(u.title||u.url||u)}</a>`).join('')}</div></details>` : ''}
   <p class="meta">An automatic summary of web pages by Google Gemini, updated daily. Prices may be out of date; prices people log below are more reliable.</p></div>`;
}

let state = null;
async function loadShared(out) {
  const s = state;
  try { await syncPending(); s.shared = await window.Shared.list(s.beer, s.city); s.sharedErr = null; }
  catch (e) { s.sharedErr = 'Shared prices are unavailable right now, so this shows prices from this phone.'; }
  if (state === s) render(out);
}
async function run({beer, city, near, coords, mode, out, onAI}) {
  out.innerHTML = `<p class="status">Looking up ${esc(near||city)}…</p>`;
  let where;
  try {
    where = coords ? {...coords, cc: state?.where?.cc || '', label:'your location'} : await geocode(near ? `${near}, ${city}` : city);
  } catch (e) { where = null; out.innerHTML = `<p class="status err">${esc(e.message)}</p>`; }
  state = {beer, city, near, mode, where, places: null, err: null, onAI, shared: null, sharedErr: null};
  render(out);
  if (SH()) loadShared(out);
  loadSummaries().then(() => { if (state && state.beer === beer) render(out); });
  if (!where) return;
  try {
    const st = m => { state.statusMsg = m; render(out); };
    let pl = await nearby(where.lat, where.lon, 2000, mode, st);
    if (pl.length < 8 && !pl.backup) { try { pl = await nearby(where.lat, where.lon, 5000, mode, st); } catch {} }
    state.places = pl;
  } catch (e) { state.err = e.message; }
  render(out);
}

function render(out) {
  const s = state; if (!s) return;
  const cur = CUR[s.where?.cc] || (/(uk|united kingdom|england|scotland|wales)/i.test(s.city) ? 'GBP' : 'EUR');
  const log = combined(s.beer, s.city, s.shared);
  const shared = SH() && s.shared && !s.sharedErr;
  const shopMin = log.find(e => e.kind==='shop'), barMin = log.find(e => e.kind==='bar');
  const est = log.length ? [shopMin && `cheapest in a shop ${money(shopMin.price,cur)} (${sizeLabel(shopMin.size)}) at ${shopMin.place}`, barMin && `cheapest in a bar ${money(barMin.price,cur)} (${sizeLabel(barMin.size)}) at ${barMin.place}`].filter(Boolean).join('; ') : '';
  const want = k => s.mode === 'both' || (s.mode === 'bars' ? k === 'bar' : k === 'shop');
  const places = (s.places||[]).filter(p => want(p.kind));
  places.forEach(p => p.hit = matches(p, s.beer));
  const shown = [...places.filter(p => p.hit), ...places.filter(p => !p.hit)].slice(0, 25);
  const cityShort = esc(String(s.city).split(',')[0]);
  out.innerHTML = `
  <div class="top"><div><h2>${esc(s.beer)} in ${cityShort}</h2>
   ${(i => i ? `<p class="binfo"><b>${esc(i[1])}</b> · ${esc(i[2])} · ${esc(i[3])}% ABV · ${esc(i[4])}</p>` : '')(beerInfo(s.beer))}
   <p class="sum">${est ? `${shared ? `From ${log.length} price${log.length===1?'':'s'} logged by everyone` : 'From your log'}: ${esc(est)}.` : (SH() && !s.shared && !s.sharedErr ? 'Loading shared prices…' : 'No prices logged for this beer here yet. Check the links below, then log what you find.')}</p></div></div>
  ${s.onAI ? `<div class="ai-cta"><div><b>Automatic price search</b><br><span class="meta">Claude searches the web for places that stock it and their prices (uses your API key).</span></div><button type="button" class="go" id="aiGo">Find prices with Claude</button></div>` : ''}
  ${webPanel(s)}
  <h3>Buy or check prices</h3>
  <div class="lk">${links(s.beer, s.where?.cc).map(([n,u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a>`).join('')}</div>
  <details class="wider"><summary>Search forums and other sources for prices</summary>
   <p class="meta">These open searches of forums, deal sites, reviews and price surveys. Read what people paid, then log it below so everyone gets it.</p>
   <div class="lk">${wider(s.beer, s.city, s.where?.cc).map(([n,u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a>`).join('')}</div>
  </details>
  <h3>${shared ? 'Prices from everyone' : 'Your price log'}</h3>${s.sharedErr ? `<p class="meta">${esc(s.sharedErr)}</p>` : ''}
  ${log.length ? `<ol>${log.map((e,i) => { const v = per500(e), max = per500(log[log.length-1]) || 1; return `<li class="r${i?'':' best'}"><div><div class="nm">${esc(e.place)}</div><div class="meta"><span class="kind">${e.kind==='shop'?'Shop':'Bar'}</span>${esc(sizeLabel(e.size))} · ${esc(ago(e.at))}${e.mine ? ' · <b>you</b>' : ''}${e.pending ? ' · waiting to upload' : e.localOnly ? ' · only on this phone' : ''}</div></div><div class="pr">${esc(money(e.price,e.currency||cur))}<small>${esc(money(v,e.currency||cur))} per 500 ml</small></div><div class="bar"><i style="width:${Math.max(4, v/max*100)}%"></i></div>${e.mine ? `<div class="links"><button type="button" class="lnk" data-dellog="${esc(e.id)}">Delete</button></div>` : ''}</li>`}).join('')}</ol>` : ''}
  <form id="logf" class="logf">
   <div><label for="lgPlace">Place</label><input id="lgPlace" list="placeList" required placeholder="e.g. Tesco Express, The Malt Cross"><datalist id="placeList">${(s.places||[]).slice(0,60).map(p => `<option value="${esc(p.name)}">`).join('')}</datalist></div>
   <div><label for="lgKind">Type</label><select id="lgKind"><option value="bar">Bar / pub</option><option value="shop">Shop</option></select></div>
   <div><label for="lgPrice">Price</label><input id="lgPrice" type="number" step="0.01" min="0" required inputmode="decimal"></div>
   <div><label for="lgCur">Currency</label><select id="lgCur">${[...new Set([cur, 'GBP', 'EUR', 'USD', ...Object.values(window.COUNTRIES||{}).map(c => c.cur).sort()])].map(c => `<option${c===cur?' selected':''}>${esc(c)}</option>`).join('')}</select></div>
   <div><label for="lgSize">Size</label><select id="lgSize">${SIZES.map(z => `<option value="${z[0]}"${z[0] === (['GB','IE'].includes(s.where?.cc) || !s.where?.cc ? 'pint' : '500') ? ' selected' : ''}>${esc(z[1])}</option>`).join('')}</select></div>
   <div class="b"><button class="go" type="submit">Log price</button></div>
  </form>
  <h3>Nearby ${s.mode==='bars'?'pubs and bars':s.mode==='shops'?'shops':'pubs, bars and shops'}</h3>
  ${!s.where ? '' : s.err ? `<p class="status err">${esc(s.err)}</p>` : !s.places ? `<p class="status">${esc(s.statusMsg || 'Loading nearby places from OpenStreetMap…')}</p>` : !shown.length ? '<p class="empty">Nothing found nearby.</p>' :
   `<p class="meta">Distances from ${esc(s.near || s.where.label || s.city)}. Places marked “Listed as serving” have the brewery recorded on OpenStreetMap; for the rest, check before you go.</p>
   <ol>${shown.map(p => `<li class="r pl"><div><div class="nm">${esc(p.name)} ${p.hit ? '<span class="hit">Listed as serving</span>' : ''}</div><div class="meta"><span class="kind">${p.kind==='shop'?'Shop':'Bar'}</span>${esc(p.type.replace('_',' '))}${p.addr ? ' · '+esc(p.addr) : ''}</div></div><div class="pr" style="font-size:20px">${p.km < 1 ? Math.round(p.km*1000)+' m' : p.km.toFixed(1)+' km'}</div>
    <div class="links">${placeLinks(p, s.beer, s.city, s.where?.cc).map(([n,u,c]) => `<a class="${c||''}" href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a>`).join('')}<a href="${esc('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([p.name,p.addr,s.city].filter(Boolean).join(', ')))}" target="_blank" rel="noopener">Open in maps</a>${p.tags.phone ? `<a href="tel:${esc(p.tags.phone.replace(/[^+\d]/g,''))}">Call ${esc(p.tags.phone)}</a>` : ''}<button type="button" class="lnk" data-logplace="${esc(p.name)}" data-logkind="${p.kind}">Log a price here</button></div></li>`).join('')}</ol>
   <p class="meta">Map data © OpenStreetMap contributors.</p>`}`;
  const f = out.querySelector('#logf');
  f.addEventListener('submit', e => { e.preventDefault(); const price = parseFloat(out.querySelector('#lgPrice').value);
    if (!(price > 0)) return; const x = addLog({beer:s.beer, city:s.city, place:out.querySelector('#lgPlace').value.trim(), kind:out.querySelector('#lgKind').value, price, size:out.querySelector('#lgSize').value, currency:out.querySelector('#lgCur').value || cur});
    render(out);
    if (SH()) window.Shared.add(x).then(name => { setLog(x.id, {remote: name}); window.Shared.forget(s.beer, s.city); loadShared(out); }).catch(() => {}); });
  out.querySelector('#aiGo')?.addEventListener('click', () => s.onAI());
}
document.addEventListener('click', e => {
  const out = document.getElementById('out');
  const d = e.target.closest('[data-dellog]'); if (d) {
    const id = d.dataset.dellog;
    if (id.startsWith('projects/')) {
      d.disabled = true; d.textContent = 'Deleting…';
      window.Shared.del(id).then(() => { LS.set('bf-log', getLog().filter(x => x.remote !== id)); window.Shared.forget(state.beer, state.city); loadShared(out); })
        .catch(() => { d.disabled = false; d.textContent = 'Couldn’t delete, try again'; });
    } else { delLog(id); render(out); }
    return; }
  const l = e.target.closest('[data-logplace]'); if (l) { const p = out.querySelector('#lgPlace'); p.value = l.dataset.logplace; out.querySelector('#lgKind').value = l.dataset.logkind; p.scrollIntoView({behavior:'smooth', block:'center'}); out.querySelector('#lgPrice').focus({preventScroll:true}); }
});

// Best logged deal per favourite.
async function deals(favs, city, out) {
  let sharedBy = {};
  if (SH()) { out.innerHTML = '<p class="status">Checking prices from everyone…</p>'; await syncPending().catch(()=>{});
    await Promise.all(favs.map(async b => { try { sharedBy[b] = await window.Shared.list(b, city); } catch {} })); }
  const rows = favs.map(b => { const l = combined(b, city, sharedBy[b]); return {b, shop: l.find(e => e.kind==='shop'), bar: l.find(e => e.kind==='bar')}; });
  const cell = (e, lbl) => e ? `<div class="deal"><div><span class="kind">${lbl}</span><b>${esc(e.place)}</b> <span class="meta">${esc(sizeLabel(e.size))}</span></div><div class="pr" style="font-size:20px">${esc(money(e.price, e.currency || CUR[state?.where?.cc]||'GBP'))}</div></div>` : `<div class="meta">${lbl}: nothing logged yet</div>`;
  out.innerHTML = `<div class="top"><div><h2>Your best deals in ${esc(String(city).split(',')[0])}</h2><p class="sum">Cheapest prices ${SH() ? 'anyone has logged' : "you've logged"} for each favourite. Tap a beer to check more places.</p></div></div><ol>` +
    rows.map(r => `<li class="r" style="grid-template-columns:minmax(0,1fr)"><div class="nm"><a href="#" data-beer="${esc(r.b)}">${esc(r.b)}</a></div>${cell(r.shop,'Shop')}${cell(r.bar,'Bar')}</li>`).join('') + '</ol>';
}

window.Free = { run, deals, beerInfo };
}
