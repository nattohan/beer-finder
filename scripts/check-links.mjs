// Checks that every shop search link in www/countries.js answers (run in GitHub Actions; prints a table).
import { readFile } from 'node:fs/promises';
const src = await readFile('www/countries.js', 'utf8');
const window = {}; new Function('window', src)(window);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const rows = [];
for (const [cc, c] of Object.entries(window.COUNTRIES)) for (const [n, u] of [...(c.shops||[]), ...(c.bars||[]), ...(c.extra||[])]) {
  if (u.startsWith('G:')) continue;
  const url = u.replace(/\{q\}/g, encodeURIComponent('Heineken'));
  let st = 'ERR', fin = '', body = '';
  try { const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    st = r.status; fin = r.url; body = (await r.text()).slice(0, 200000); } catch (e) { st = 'ERR ' + (e.cause?.code || e.name); }
  const hit = /heineken/i.test(body) ? 'mentions' : 'no-mention';
  rows.push(`${cc}\t${st}\t${hit}\t${n}\t${url}${fin && fin !== url ? '\t-> ' + fin : ''}`);
}
console.log(rows.join('\n'));
