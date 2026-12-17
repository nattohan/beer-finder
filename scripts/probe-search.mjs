// One-off: which free search sources and Gemini models work from GitHub Actions.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const q = encodeURIComponent('Erdinger Weissbier price Nottingham');
const tests = {
  bingRss: `https://www.bing.com/search?format=rss&q=${q}`,
  ddgHtml: `https://html.duckduckgo.com/html/?q=${q}`,
  ddgLite: `https://lite.duckduckgo.com/lite/?q=${q}`,
  mojeek: `https://www.mojeek.com/search?q=${q}`,
  brave: `https://search.brave.com/search?q=${q}`,
  gnews: `https://news.google.com/rss/search?q=${q}`,
  startpage: `https://www.startpage.com/do/search?q=${q}`,
  yahoo: `https://search.yahoo.com/search?p=${q}`,
  ecosia: `https://www.ecosia.org/search?q=${q}`,
};
for (const [k, u] of Object.entries(tests)) {
  try { const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en' }, signal: AbortSignal.timeout(20000) }); const t = await r.text();
    console.log(k, r.status, t.length, (t.match(/erdinger/gi) || []).length, 'mentions', t.replace(/\s+/g, ' ').slice(0, 0)); } catch (e) { console.log(k, 'ERR', e.message); }
}
const KEY = process.env.GEMINI_API_KEY;
const L = await (await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': KEY } })).json();
console.log('models:', (L.models || []).map(m => m.name.replace('models/', '')).filter(n => /gemini|gemma/.test(n)).join(' '), L.error?.message || '');
for (const [m, tools] of [['gemini-2.5-flash-lite', true], ['gemini-2.5-flash-lite', false], ['gemini-3.5-flash-lite', false], ['gemini-3.6-flash', false], ['gemma-3-27b-it', false]]) {
  const body = { contents: [{ role: 'user', parts: [{ text: 'Say hi in 3 words.' }] }], ...(tools ? { tools: [{ google_search: {} }] } : {}) };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body) });
  const j = await r.json(); console.log(m, tools ? '+search' : 'plain', r.status, (j.error?.message || j.candidates?.[0]?.content?.parts?.[0]?.text || '').slice(0, 200));
  await new Promise(r => setTimeout(r, 5000));
}
