// Shared price log: everyone's logged prices in one free Firebase (Firestore) database.
// Uses the plain REST API, so no SDK is bundled. Each phone signs in anonymously.
{
const LS = {get(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const cfg = () => window.SHARED_CONFIG || {};
const enabled = () => !!(cfg().apiKey && cfg().projectId);
const norm = s => String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ß/g,'ss').replace(/\s+/g,' ').trim();
const cityKey = c => norm(String(c).split(',')[0]);
const base = () => `https://firestore.googleapis.com/v1/projects/${cfg().projectId}/databases/(default)/documents`;

async function req(url, opts={}, ms=12000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, {...opts, signal: ac.signal});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error?.message || ('HTTP ' + r.status)), {status: r.status});
    return j;
  } catch (e) { throw e.name === 'AbortError' ? new Error('timed out') : e; }
  finally { clearTimeout(t); }
}

// Anonymous sign-in, kept on this device and refreshed when it expires.
async function token() {
  let a = LS.get('bf-auth', null);
  if (a && a.exp > Date.now() + 60e3) return a;
  const key = cfg().apiKey;
  if (a?.refresh) {
    try {
      const j = await req(`https://securetoken.googleapis.com/v1/token?key=${key}`, {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:'grant_type=refresh_token&refresh_token=' + encodeURIComponent(a.refresh)});
      a = {id: j.id_token, refresh: j.refresh_token, uid: j.user_id, exp: Date.now() + (+j.expires_in)*1000};
      LS.set('bf-auth', a); return a;
    } catch {}
  }
  const j = await req(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${key}`, {method:'POST', headers:{'Content-Type':'application/json'}, body:'{"returnSecureToken":true}'});
  a = {id: j.idToken, refresh: j.refreshToken, uid: j.localId, exp: Date.now() + (+j.expiresIn)*1000};
  LS.set('bf-auth', a); return a;
}
const myUid = () => LS.get('bf-auth', null)?.uid || '';

const S = v => ({stringValue: String(v)}), N = v => ({doubleValue: +v});
function fromDoc(d) {
  const f = d.fields || {}, g = k => f[k]?.stringValue ?? f[k]?.doubleValue ?? f[k]?.integerValue ?? f[k]?.timestampValue;
  return {remote: d.name, beer: g('beer'), city: g('city'), place: g('place'), kind: g('kind'), price: +g('price'), size: g('size'), currency: g('currency'), at: Date.parse(g('at')), uid: g('uid')};
}

async function add(e) {
  const a = await token();
  const fields = {beer:S(e.beer), beerKey:S(norm(e.beer)), city:S(e.city), cityKey:S(cityKey(e.city)), place:S(e.place), kind:S(e.kind), price:N(e.price), size:S(e.size), currency:S(e.currency), at:{timestampValue:new Date().toISOString()}, uid:S(a.uid)};
  const d = await req(`${base()}/prices?key=${cfg().apiKey}`, {method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer ' + a.id}, body: JSON.stringify({fields})});
  return d.name;
}

async function del(name) {
  const a = await token();
  await req(`https://firestore.googleapis.com/v1/${name}?key=${cfg().apiKey}`, {method:'DELETE', headers:{Authorization:'Bearer ' + a.id}});
}

// All shared prices for one beer in one city (newest 300), cached for a minute.
const cache = {};
async function list(beer, city) {
  const k = norm(beer) + '|' + cityKey(city);
  if (cache[k] && Date.now() - cache[k].at < 60e3) return cache[k].rows;
  const body = {structuredQuery: {from: [{collectionId: 'prices'}], where: {compositeFilter: {op: 'AND', filters: [
    {fieldFilter: {field: {fieldPath: 'beerKey'}, op: 'EQUAL', value: S(norm(beer))}},
    {fieldFilter: {field: {fieldPath: 'cityKey'}, op: 'EQUAL', value: S(cityKey(city))}}]}}, limit: 300}};
  const j = await req(`${base()}:runQuery?key=${cfg().apiKey}`, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)});
  const rows = j.filter(x => x.document).map(x => fromDoc(x.document));
  cache[k] = {at: Date.now(), rows};
  return rows;
}
const forget = (beer, city) => { delete cache[norm(beer) + '|' + cityKey(city)]; };

window.Shared = { enabled, add, del, list, forget, myUid, token };
}
